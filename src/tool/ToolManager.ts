/**
 * Tool Manager
 * Manages tool registration, discovery, and execution
 */

import { EventEmitter } from 'events';
import { ToolSpec, ToolResult, Logger, MetricsCollector } from '../types/tool';
import { TransportConfig } from '../types/transport';
import { ValidationError, ExecutionError } from '../types/error';
import { ToolValidator } from './ToolValidator';

export interface ToolInstance {
  spec: ToolSpec;
  transport: TransportConfig;
  execute: (input: unknown) => Promise<ToolResult>;
  isHealthy: () => Promise<boolean>;
  lastUsed?: Date;
  usageCount: number;
}

export class ToolManager extends EventEmitter {
  private tools = new Map<string, ToolInstance>();
  private toolValidator: ToolValidator;
  private logger: Logger;
  private metrics: MetricsCollector;

  constructor(logger: Logger, metrics: MetricsCollector) {
    super();
    this.logger = logger;
    this.metrics = metrics;
    this.toolValidator = new ToolValidator();
  }

  /**
   * Register a tool with its transport configuration
   */
  async registerTool(spec: ToolSpec, transport: TransportConfig): Promise<void> {
    try {
      // Validate tool specification
      this.toolValidator.validateToolSpec(spec);
      this.validateTransportConfig(transport);

      // Check if tool already exists
      if (this.tools.has(spec.name)) {
        throw new ValidationError(`Tool already registered: ${spec.name}`);
      }

      // Create tool instance
      const toolInstance = await this.createToolInstance(spec, transport);

      // Test tool health
      const isHealthy = await toolInstance.isHealthy();
      if (!isHealthy) {
        throw new ExecutionError(`Tool health check failed: ${spec.name}`);
      }

      // Store tool
      this.tools.set(spec.name, toolInstance);

      this.logger.info('Tool registered successfully', {
        toolName: spec.name,
        version: spec.version,
        transport: transport.type,
        category: spec.metadata?.category
      });

      this.metrics.increment('tools.registered', {
        tool_name: spec.name,
        transport_type: transport.type,
        category: spec.metadata?.category || 'unknown'
      });

      this.emit('tool:registered', spec);

    } catch (error) {
      this.logger.error('Failed to register tool', error as Error, {
        toolName: spec.name
      });
      this.metrics.increment('tools.registration_failures', {
        tool_name: spec.name,
        error_type: (error as Error).name
      });
      throw error;
    }
  }

  /**
   * Unregister a tool
   */
  async unregisterTool(toolName: string): Promise<boolean> {
    const tool = this.tools.get(toolName);
    if (!tool) {
      return false;
    }

    try {
      // Perform cleanup if needed
      await this.cleanupToolInstance(tool);

      this.tools.delete(toolName);

      this.logger.info('Tool unregistered', { toolName });
      this.metrics.increment('tools.unregistered', { tool_name: toolName });
      this.emit('tool:unregistered', toolName);

      return true;
    } catch (error) {
      this.logger.error('Failed to unregister tool', error as Error, { toolName });
      return false;
    }
  }

  /**
   * Execute a tool with given input
   */
  async executeTool(toolName: string, input: unknown): Promise<ToolResult> {
    const tool = this.tools.get(toolName);
    if (!tool) {
      throw new ValidationError(`Tool not found: ${toolName}`);
    }

    const startTime = Date.now();

    try {
      this.logger.debug('Executing tool', {
        toolName,
        inputType: typeof input
      });

      // Validate input against tool schema if available
      if (tool.spec.inputSchema) {
        this.toolValidator.validateToolInput(input, tool.spec);
      }

      // Execute tool
      const result = await tool.execute(input);

      // Validate output against tool schema if available
      if (tool.spec.outputSchema) {
        this.toolValidator.validateToolOutput(result.data, tool.spec);
      }

      // Update tool usage statistics
      tool.lastUsed = new Date();
      tool.usageCount++;

      const duration = Date.now() - startTime;

      this.logger.debug('Tool execution completed', {
        toolName,
        duration,
        success: result.success
      });

      this.metrics.increment('tools.executions', {
        tool_name: toolName,
        success: result.success.toString()
      });
      this.metrics.timing('tools.execution_duration', duration, {
        tool_name: toolName
      });

      this.emit('tool:executed', { toolName, result, duration });

      return result;

    } catch (error) {
      const duration = Date.now() - startTime;

      this.logger.error('Tool execution failed', error as Error, {
        toolName,
        duration
      });

      this.metrics.increment('tools.execution_failures', {
        tool_name: toolName,
        error_type: (error as Error).name
      });

      this.emit('tool:execution_failed', { toolName, error, duration });

      throw new ExecutionError(`Tool execution failed: ${(error as Error).message}`);
    }
  }

  /**
   * Get tool specification by name
   */
  getTool(toolName: string): ToolSpec | undefined {
    const tool = this.tools.get(toolName);
    return tool?.spec;
  }

  /**
   * List all registered tools
   */
  listTools(): ToolSpec[] {
    return Array.from(this.tools.values()).map(tool => tool.spec);
  }

  /**
   * Search tools by criteria
   */
  searchTools(criteria: {
    category?: string;
    tags?: string[];
    name?: string;
  }): ToolSpec[] {
    return this.listTools().filter(spec => {
      // Filter by category
      if (criteria.category && spec.metadata?.category !== criteria.category) {
        return false;
      }

      // Filter by tags
      if (criteria.tags && criteria.tags.length > 0) {
        const toolTags = spec.metadata?.tags || [];
        const hasMatchingTag = criteria.tags.some(tag => toolTags.includes(tag));
        if (!hasMatchingTag) {
          return false;
        }
      }

      // Filter by name (partial match)
      if (criteria.name && !spec.name.toLowerCase().includes(criteria.name.toLowerCase())) {
        return false;
      }

      return true;
    });
  }

  /**
   * Get tool usage statistics
   */
  getToolStats(toolName: string): {
    usageCount: number;
    lastUsed?: Date;
    isHealthy: boolean;
  } | undefined {
    const tool = this.tools.get(toolName);
    if (!tool) {
      return undefined;
    }

    return {
      usageCount: tool.usageCount,
      lastUsed: tool.lastUsed,
      isHealthy: true, // We could cache health status here
    };
  }

  /**
   * Get all tool statistics
   */
  getAllToolStats(): Record<string, {
    usageCount: number;
    lastUsed?: Date;
    isHealthy: boolean;
  }> {
    const stats: Record<string, any> = {};
    
    for (const [toolName, tool] of this.tools) {
      stats[toolName] = {
        usageCount: tool.usageCount,
        lastUsed: tool.lastUsed,
        isHealthy: true,
      };
    }

    return stats;
  }

  /**
   * Check health of all tools
   */
  async checkAllToolsHealth(): Promise<Record<string, boolean>> {
    const healthChecks: Record<string, boolean> = {};

    const promises = Array.from(this.tools.entries()).map(async ([toolName, tool]) => {
      try {
        const isHealthy = await tool.isHealthy();
        healthChecks[toolName] = isHealthy;
        
        if (!isHealthy) {
          this.logger.warn('Tool health check failed', { toolName });
          this.metrics.increment('tools.health_check_failures', { tool_name: toolName });
        }
      } catch (error) {
        this.logger.error('Tool health check error', error as Error, { toolName });
        healthChecks[toolName] = false;
        this.metrics.increment('tools.health_check_errors', { tool_name: toolName });
      }
    });

    await Promise.all(promises);
    return healthChecks;
  }

  /**
   * Reload a tool (useful for development)
   */
  async reloadTool(toolName: string): Promise<boolean> {
    const tool = this.tools.get(toolName);
    if (!tool) {
      return false;
    }

    try {
      // Store original configuration
      const spec = tool.spec;
      const transport = tool.transport;

      // Unregister current tool
      await this.unregisterTool(toolName);

      // Re-register with same configuration
      await this.registerTool(spec, transport);

      this.logger.info('Tool reloaded successfully', { toolName });
      this.metrics.increment('tools.reloaded', { tool_name: toolName });

      return true;
    } catch (error) {
      this.logger.error('Failed to reload tool', error as Error, { toolName });
      this.metrics.increment('tools.reload_failures', { tool_name: toolName });
      return false;
    }
  }

  /**
   * Create tool instance based on transport type
   */
  private async createToolInstance(spec: ToolSpec, transport: TransportConfig): Promise<ToolInstance> {
    let executeFunction: (input: unknown) => Promise<ToolResult>;
    let healthCheckFunction: () => Promise<boolean>;

    switch (transport.type) {
      case 'local':
        ({ execute: executeFunction, isHealthy: healthCheckFunction } = 
          await this.createLocalToolInstance(spec, transport));
        break;
      case 'http':
        ({ execute: executeFunction, isHealthy: healthCheckFunction } = 
          await this.createHttpToolInstance(spec, transport));
        break;
      case 'queue':
        ({ execute: executeFunction, isHealthy: healthCheckFunction } = 
          await this.createQueueToolInstance(spec, transport));
        break;
      default:
        throw new ValidationError(`Unsupported transport type: ${transport.type}`);
    }

    return {
      spec,
      transport,
      execute: executeFunction,
      isHealthy: healthCheckFunction,
      usageCount: 0,
    };
  }

  /**
   * Create local tool instance
   */
  private async createLocalToolInstance(
    spec: ToolSpec, 
    transport: TransportConfig
  ): Promise<{ execute: (input: unknown) => Promise<ToolResult>; isHealthy: () => Promise<boolean> }> {
    const modulePath = transport.config.modulePath as string;
    
    if (!modulePath) {
      throw new ValidationError('Local transport requires modulePath in config');
    }

    // In a real implementation, we would dynamically import the module
    // For now, we'll create a mock implementation
    const execute = async (input: unknown): Promise<ToolResult> => {
      // Mock implementation
      this.logger.debug('Executing local tool', { toolName: spec.name, modulePath });
      
      return {
        success: true,
        data: { message: `Local tool ${spec.name} executed with input`, input },
        metadata: {
          executedAt: new Date().toISOString(),
          toolName: spec.name,
          transport: 'local'
        }
      };
    };

    const isHealthy = async (): Promise<boolean> => {
      // Check if module exists and is loadable
      try {
        // In real implementation: require.resolve(modulePath)
        return true;
      } catch {
        return false;
      }
    };

    return { execute, isHealthy };
  }

  /**
   * Create HTTP tool instance
   */
  private async createHttpToolInstance(
    spec: ToolSpec, 
    transport: TransportConfig
  ): Promise<{ execute: (input: unknown) => Promise<ToolResult>; isHealthy: () => Promise<boolean> }> {
    const baseUrl = transport.config.baseUrl as string;
    const endpoint = transport.config.endpoint as string;
    
    if (!baseUrl || !endpoint) {
      throw new ValidationError('HTTP transport requires baseUrl and endpoint in config');
    }

    const execute = async (input: unknown): Promise<ToolResult> => {
      // Mock HTTP implementation
      this.logger.debug('Executing HTTP tool', { toolName: spec.name, baseUrl, endpoint });
      
      return {
        success: true,
        data: { message: `HTTP tool ${spec.name} executed`, input },
        metadata: {
          executedAt: new Date().toISOString(),
          toolName: spec.name,
          transport: 'http',
          endpoint: `${baseUrl}${endpoint}`
        }
      };
    };

    const isHealthy = async (): Promise<boolean> => {
      // In real implementation: make HTTP health check request
      return true;
    };

    return { execute, isHealthy };
  }

  /**
   * Create queue tool instance
   */
  private async createQueueToolInstance(
    spec: ToolSpec, 
    transport: TransportConfig
  ): Promise<{ execute: (input: unknown) => Promise<ToolResult>; isHealthy: () => Promise<boolean> }> {
    const queueName = transport.config.queueName as string;
    
    if (!queueName) {
      throw new ValidationError('Queue transport requires queueName in config');
    }

    const execute = async (input: unknown): Promise<ToolResult> => {
      // Mock queue implementation
      this.logger.debug('Executing queue tool', { toolName: spec.name, queueName });
      
      return {
        success: true,
        data: { message: `Queue tool ${spec.name} executed`, input },
        metadata: {
          executedAt: new Date().toISOString(),
          toolName: spec.name,
          transport: 'queue',
          queueName
        }
      };
    };

    const isHealthy = async (): Promise<boolean> => {
      // In real implementation: check queue connection
      return true;
    };

    return { execute, isHealthy };
  }

  /**
   * Validate transport configuration
   */
  private validateTransportConfig(transport: TransportConfig): void {
    if (!transport.type) {
      throw new ValidationError('Transport must have a type');
    }

    const validTypes = ['local', 'http', 'queue', 'stdio'];
    if (!validTypes.includes(transport.type)) {
      throw new ValidationError(`Invalid transport type: ${transport.type}`);
    }

    if (!transport.config || typeof transport.config !== 'object') {
      throw new ValidationError('Transport must have config object');
    }

    // Type-specific validation
    switch (transport.type) {
      case 'local':
        if (!transport.config.modulePath) {
          throw new ValidationError('Local transport requires modulePath');
        }
        break;
      case 'http':
        if (!transport.config.baseUrl || !transport.config.endpoint) {
          throw new ValidationError('HTTP transport requires baseUrl and endpoint');
        }
        break;
      case 'queue':
        if (!transport.config.queueName) {
          throw new ValidationError('Queue transport requires queueName');
        }
        break;
    }
  }

  /**
   * Cleanup tool instance
   */
  private async cleanupToolInstance(tool: ToolInstance): Promise<void> {
    // Perform any necessary cleanup based on transport type
    switch (tool.transport.type) {
      case 'local':
        // No cleanup needed for local tools
        break;
      case 'http':
        // Close any persistent connections
        break;
      case 'queue':
        // Close queue connections
        break;
    }
  }
}