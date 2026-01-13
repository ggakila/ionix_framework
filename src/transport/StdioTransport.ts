import { spawn, ChildProcess } from 'child_process';
import { BaseTransport } from './BaseTransport';
import { StdioTransportConfig } from '../types/transport';
import { ToolSpec, ToolContext, ToolResult } from '../types/tool';
import { TransportError, ErrorCodes } from '../types/error';
import { v4 as uuidv4 } from 'uuid';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: string;
  method: string;
  params?: unknown;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export class StdioTransport extends BaseTransport {
  name = 'stdio';
  private process: ChildProcess | null = null;
  private stdioConfig!: StdioTransportConfig;
  private pendingRequests: Map<string, {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
    timeout: NodeJS.Timeout;
  }> = new Map();
  private buffer: string = '';

  async initialize(config: StdioTransportConfig): Promise<void> {
    await super.initialize(config);
    this.stdioConfig = config;

    // Spawn the subprocess
    await this.spawnProcess();
  }

  private async spawnProcess(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.process = spawn(
          this.stdioConfig.config.command,
          this.stdioConfig.config.args || [],
          {
            env: {
              ...process.env,
              ...this.stdioConfig.config.env,
            },
            stdio: ['pipe', 'pipe', 'pipe'],
          }
        );

        // Handle stdout
        this.process.stdout?.on('data', (data: Buffer) => {
          this.handleStdout(data.toString());
        });

        // Handle stderr
        this.process.stderr?.on('data', (data: Buffer) => {
          if (this.logger) {
            this.logger.warn(`Subprocess stderr: ${data.toString()}`);
          }
        });

        // Handle process exit
        this.process.on('exit', (code) => {
          if (this.logger) {
            this.logger.info(`Subprocess exited with code: ${code}`);
          }
          this.process = null;
        });

        // Handle process error
        this.process.on('error', (error) => {
          if (this.logger) {
            this.logger.error('Subprocess error', error);
          }
          reject(error);
        });

        // Wait for process to be ready
        setTimeout(() => resolve(), 100);

      } catch (error) {
        reject(error);
      }
    });
  }

  private handleStdout(data: string): void {
    this.buffer += data;

    // Process complete JSON-RPC messages
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() || '';

    for (const line of lines) {
      if (line.trim()) {
        try {
          const response: JsonRpcResponse = JSON.parse(line);
          this.handleResponse(response);
        } catch (error) {
          if (this.logger) {
            this.logger.warn('Failed to parse JSON-RPC response', { line, error });
          }
        }
      }
    }
  }

  private handleResponse(response: JsonRpcResponse): void {
    const pending = this.pendingRequests.get(response.id);
    if (!pending) {
      return;
    }

    clearTimeout(pending.timeout);
    this.pendingRequests.delete(response.id);

    if (response.error) {
      pending.reject(new Error(response.error.message));
    } else {
      pending.resolve(response.result);
    }
  }

  private async sendRequest(method: string, params?: unknown): Promise<unknown> {
    if (!this.process || !this.process.stdin) {
      throw new TransportError(
        'Subprocess is not running',
        ErrorCodes.CONNECTION_FAILED
      );
    }

    const id = uuidv4();
    const request: JsonRpcRequest = {
      jsonrpc: '2.0',
      id,
      method,
      params,
    };

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new TransportError(
          'Request timeout',
          ErrorCodes.REQUEST_TIMEOUT
        ));
      }, 30000);

      this.pendingRequests.set(id, { resolve, reject, timeout });

      this.process!.stdin!.write(JSON.stringify(request) + '\n');
    });
  }

  async execute(tool: string, input: unknown, context: ToolContext): Promise<ToolResult> {
    this.ensureInitialized();

    const startTime = Date.now();

    try {
      const result = await this.sendRequest('tools/call', {
        name: tool,
        arguments: input,
      });

      const toolResult: ToolResult = {
        success: true,
        data: result,
        metadata: {
          duration: Date.now() - startTime,
          transport: 'stdio',
        },
      };

      this.logExecution(tool, context, toolResult);
      return toolResult;

    } catch (error) {
      const toolResult = this.createErrorResult(
        (error as Error).message,
        {
          duration: Date.now() - startTime,
          transport: 'stdio',
          errorType: (error as Error).name,
        }
      );

      this.logExecution(tool, context, toolResult);
      return toolResult;
    }
  }

  async listTools(): Promise<ToolSpec[]> {
    this.ensureInitialized();

    try {
      const result = await this.sendRequest('tools/list') as { tools: ToolSpec[] };
      return result.tools || [];
    } catch (error) {
      if (this.logger) {
        this.logger.warn('Failed to list tools from stdio transport', { error });
      }
      return [];
    }
  }

  async healthCheck(): Promise<boolean> {
    if (!this.isInitialized || !this.process) {
      return false;
    }

    try {
      await this.sendRequest('ping');
      return true;
    } catch {
      return false;
    }
  }

  async shutdown(): Promise<void> {
    // Clear pending requests
    for (const [id, pending] of this.pendingRequests) {
      clearTimeout(pending.timeout);
      pending.reject(new Error('Transport shutdown'));
    }
    this.pendingRequests.clear();

    // Kill the subprocess
    if (this.process) {
      this.process.kill();
      this.process = null;
    }

    await super.shutdown();
  }
}