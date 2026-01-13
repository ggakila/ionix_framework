import { EventEmitter } from 'events';
import { 
  ToolSpec, 
  ToolRegistry as IToolRegistry, 
  RegisteredTool, 
  ToolQuery,
  Logger 
} from '../types/tool';
import { Transport } from '../types/transport';
import { ValidationError, ErrorCodes } from '../types/error';
import { ToolValidator } from './ToolValidator';

export class ToolRegistry extends EventEmitter implements IToolRegistry {
  tools: Map<string, RegisteredTool> = new Map();
  private validator: ToolValidator;
  private logger: Logger;

  constructor(logger: Logger) {
    super();
    this.validator = new ToolValidator();
    this.logger = logger;
  }

  async register(spec: ToolSpec, transport: Transport): Promise<void> {
    // Validate the tool spec
    this.validator.validateToolSpec(spec);

    // Check for duplicate registration
    if (this.tools.has(spec.name)) {
      throw new ValidationError(
        `Tool already registered: ${spec.name}`,
        ErrorCodes.INVALID_INPUT
      );
    }

    // Create registered tool entry
    const registeredTool: RegisteredTool = {
      spec,
      transport,
      registeredAt: new Date(),
      usageCount: 0,
      healthStatus: 'unknown',
    };

    // Check tool health
    try {
      const isHealthy = await transport.healthCheck();
      registeredTool.healthStatus = isHealthy ? 'healthy' : 'unhealthy';
    } catch (error) {
      this.logger.warn(`Health check failed for tool: ${spec.name}`, { error });
      registeredTool.healthStatus = 'unhealthy';
    }

    // Store the tool
    this.tools.set(spec.name, registeredTool);

    this.logger.info(`Tool registered: ${spec.name}`, {
      version: spec.version,
      category: spec.metadata?.category,
      healthStatus: registeredTool.healthStatus,
    });

    this.emit('tool:registered', registeredTool);
  }

  async unregister(name: string): Promise<void> {
    const tool = this.tools.get(name);
    
    if (!tool) {
      throw new ValidationError(
        `Tool not found: ${name}`,
        ErrorCodes.INVALID_INPUT
      );
    }

    // Shutdown the transport
    try {
      await tool.transport.shutdown();
    } catch (error) {
      this.logger.warn(`Error shutting down transport for tool: ${name}`, { error });
    }

    // Remove from registry
    this.tools.delete(name);

    this.logger.info(`Tool unregistered: ${name}`);
    this.emit('tool:unregistered', { name });
  }

  async get(name: string): Promise<RegisteredTool | null> {
    return this.tools.get(name) || null;
  }

  async list(): Promise<RegisteredTool[]> {
    return Array.from(this.tools.values());
  }

  async search(query: ToolQuery): Promise<RegisteredTool[]> {
    let results = Array.from(this.tools.values());

    // Filter by name (partial match)
    if (query.name) {
      const nameLower = query.name.toLowerCase();
      results = results.filter(tool => 
        tool.spec.name.toLowerCase().includes(nameLower)
      );
    }

    // Filter by version
    if (query.version) {
      results = results.filter(tool => 
        tool.spec.version === query.version
      );
    }

    // Filter by category
    if (query.category) {
      const categoryLower = query.category.toLowerCase();
      results = results.filter(tool => 
        tool.spec.metadata?.category?.toLowerCase() === categoryLower
      );
    }

    // Filter by tags (any match)
    if (query.tags && query.tags.length > 0) {
      const queryTags = query.tags.map(t => t.toLowerCase());
      results = results.filter(tool => {
        const toolTags = tool.spec.metadata?.tags?.map(t => t.toLowerCase()) || [];
        return queryTags.some(tag => toolTags.includes(tag));
      });
    }

    return results;
  }

  recordUsage(name: string): void {
    const tool = this.tools.get(name);
    if (tool) {
      tool.usageCount++;
      tool.lastUsed = new Date();
    }
  }

  async updateHealthStatus(name: string): Promise<void> {
    const tool = this.tools.get(name);
    if (!tool) {
      return;
    }

    try {
      const isHealthy = await tool.transport.healthCheck();
      tool.healthStatus = isHealthy ? 'healthy' : 'unhealthy';
    } catch (error) {
      tool.healthStatus = 'unhealthy';
      this.logger.warn(`Health check failed for tool: ${name}`, { error });
    }
  }

  getByHealthStatus(status: 'healthy' | 'unhealthy' | 'unknown'): RegisteredTool[] {
    return Array.from(this.tools.values()).filter(
      tool => tool.healthStatus === status
    );
  }

  getStatistics(): ToolRegistryStats {
    const tools = Array.from(this.tools.values());
    
    return {
      totalTools: tools.length,
      healthyTools: tools.filter(t => t.healthStatus === 'healthy').length,
      unhealthyTools: tools.filter(t => t.healthStatus === 'unhealthy').length,
      unknownTools: tools.filter(t => t.healthStatus === 'unknown').length,
      totalUsage: tools.reduce((sum, t) => sum + t.usageCount, 0),
      categoryCounts: this.getCategoryCounts(tools),
    };
  }

  private getCategoryCounts(tools: RegisteredTool[]): Record<string, number> {
    const counts: Record<string, number> = {};
    
    for (const tool of tools) {
      const category = tool.spec.metadata?.category || 'uncategorized';
      counts[category] = (counts[category] || 0) + 1;
    }
    
    return counts;
  }
}

export interface ToolRegistryStats {
  totalTools: number;
  healthyTools: number;
  unhealthyTools: number;
  unknownTools: number;
  totalUsage: number;
  categoryCounts: Record<string, number>;
}