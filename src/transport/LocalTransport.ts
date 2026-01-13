import { BaseTransport } from './BaseTransport';
import { LocalTransportConfig } from '../types/transport';
import { ToolSpec, ToolContext, ToolResult, ToolExecutor } from '../types/tool';
import { TransportError, ExecutionError, ErrorCodes } from '../types/error';

export class LocalTransport extends BaseTransport {
  name = 'local';
  private executors: Map<string, ToolExecutor> = new Map();

  async initialize(config: LocalTransportConfig): Promise<void> {
    await super.initialize(config);
    
    // Load module if specified
    if (config.config.modulePath) {
      await this.loadModule(config.config.modulePath, config.config.className);
    }
  }

  private async loadModule(modulePath: string, className?: string): Promise<void> {
    try {
      const module = await import(modulePath);
      
      if (className) {
        // Load specific class
        const ExecutorClass = module[className];
        if (ExecutorClass) {
          const executor = new ExecutorClass();
          if (this.isToolExecutor(executor)) {
            this.executors.set(className, executor);
          }
        }
      } else {
        // Load all exported executors
        for (const [name, value] of Object.entries(module)) {
          if (typeof value === 'function') {
            try {
              const instance = new (value as any)();
              if (this.isToolExecutor(instance)) {
                this.executors.set(name, instance);
              }
            } catch {
              // Not a constructor or not a tool executor
            }
          }
        }
      }
    } catch (error) {
      if (this.logger) {
        this.logger.warn(`Failed to load module: ${modulePath}`, { error });
      }
    }
  }

  private isToolExecutor(obj: unknown): obj is ToolExecutor {
    return obj !== null && 
           typeof obj === 'object' && 
           'execute' in obj && 
           typeof (obj as any).execute === 'function';
  }

  registerExecutor(name: string, executor: ToolExecutor): void {
    this.executors.set(name, executor);
  }

  async execute(tool: string, input: unknown, context: ToolContext): Promise<ToolResult> {
    this.ensureInitialized();

    const executor = this.executors.get(tool);
    if (!executor) {
      return this.createErrorResult(`Tool executor not found: ${tool}`);
    }

    const startTime = Date.now();

    try {
      const result = await executor.execute(input, context);
      
      const toolResult: ToolResult = {
        success: true,
        data: result,
        metadata: {
          duration: Date.now() - startTime,
          transport: 'local',
        },
      };

      this.logExecution(tool, context, toolResult);
      return toolResult;

    } catch (error) {
      const toolResult = this.createErrorResult(
        (error as Error).message,
        {
          duration: Date.now() - startTime,
          transport: 'local',
          errorType: (error as Error).name,
        }
      );

      this.logExecution(tool, context, toolResult);
      return toolResult;
    }
  }

  async healthCheck(): Promise<boolean> {
    return this.isInitialized;
  }

  async shutdown(): Promise<void> {
    this.executors.clear();
    await super.shutdown();
  }
}