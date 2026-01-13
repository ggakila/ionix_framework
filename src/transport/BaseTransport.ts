import { EventEmitter } from 'events';
import { Transport, TransportConfig } from '../types/transport';
import { ToolSpec, ToolContext, ToolResult, Logger } from '../types/tool';
import { TransportError, ErrorCodes } from '../types/error';

export abstract class BaseTransport extends EventEmitter implements Transport {
  abstract name: string;
  protected config!: TransportConfig;
  protected logger!: Logger;
  protected isInitialized: boolean = false;
  protected tools: Map<string, ToolSpec> = new Map();

  async initialize(config: TransportConfig): Promise<void> {
    this.config = config;
    this.isInitialized = true;
    this.emit('initialized');
  }

  setLogger(logger: Logger): void {
    this.logger = logger;
  }

  abstract execute(tool: string, input: unknown, context: ToolContext): Promise<ToolResult>;

  async listTools(): Promise<ToolSpec[]> {
    return Array.from(this.tools.values());
  }

  abstract healthCheck(): Promise<boolean>;

  async shutdown(): Promise<void> {
    this.isInitialized = false;
    this.tools.clear();
    this.emit('shutdown');
  }

  protected ensureInitialized(): void {
    if (!this.isInitialized) {
      throw new TransportError(
        'Transport is not initialized',
        ErrorCodes.CONNECTION_FAILED
      );
    }
  }

  registerTool(spec: ToolSpec): void {
    this.tools.set(spec.name, spec);
  }

  unregisterTool(name: string): void {
    this.tools.delete(name);
  }

  getTool(name: string): ToolSpec | undefined {
    return this.tools.get(name);
  }

  protected createSuccessResult(data: unknown, metadata?: Record<string, unknown>): ToolResult {
    return {
      success: true,
      data,
      metadata,
    };
  }

  protected createErrorResult(error: string, metadata?: Record<string, unknown>): ToolResult {
    return {
      success: false,
      error,
      metadata,
    };
  }

  protected logExecution(tool: string, context: ToolContext, result: ToolResult): void {
    if (this.logger) {
      this.logger.debug(`Tool execution: ${tool}`, {
        executionId: context.executionId,
        workflowId: context.workflowId,
        stepId: context.stepId,
        success: result.success,
      });
    }
  }
}