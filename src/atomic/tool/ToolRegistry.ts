import { BaseIOSchema } from '../schema/BaseIOSchema';
import { AtomicTool } from './AtomicTool';
import { ToolDescription, ToolExecutionError } from './ToolTypes';

/**
 * Registry for atomic tools with MCP-compatible discovery.
 * 
 * @example
 * ```typescript
 * const registry = new AtomicToolRegistry();
 * 
 * registry.register(new WebSearchTool({ provider: 'google' }));
 * registry.register(new CalculatorTool({}));
 * 
 * // Get all tool descriptions for LLM
 * const descriptions = registry.describeAll();
 * 
 * // Execute a tool by name
 * const result = await registry.execute('web.search', { query: 'hello' });
 * ```
 */
export class AtomicToolRegistry {
  private tools: Map<string, AtomicTool<any, any, any>> = new Map();

  /**
   * Register a tool
   */
  register(tool: AtomicTool<any, any, any>): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool already registered: ${tool.name}`);
    }
    this.tools.set(tool.name, tool);
  }

  /**
   * Register multiple tools
   */
  registerMany(tools: AtomicTool<any, any, any>[]): void {
    for (const tool of tools) {
      this.register(tool);
    }
  }

  /**
   * Unregister a tool
   */
  unregister(name: string): boolean {
    return this.tools.delete(name);
  }

  /**
   * Get a tool by name
   */
  get(name: string): AtomicTool<any, any, any> | undefined {
    return this.tools.get(name);
  }

  /**
   * Check if a tool exists
   */
  has(name: string): boolean {
    return this.tools.has(name);
  }

  /**
   * List all registered tools
   */
  list(): AtomicTool<any, any, any>[] {
    return Array.from(this.tools.values());
  }

  /**
   * Get all tool names
   */
  listNames(): string[] {
    return Array.from(this.tools.keys());
  }

  /**
   * Get MCP-compatible descriptions for all tools
   */
  describeAll(): ToolDescription[] {
    return this.list().map(tool => tool.describe());
  }

  /**
   * Get tools by namespace
   */
  getByNamespace(namespace: string): AtomicTool<any, any, any>[] {
    const prefix = namespace.endsWith('.') ? namespace : namespace + '.';
    return this.list().filter(tool => tool.name.startsWith(prefix));
  }

  /**
   * Get tool descriptions by namespace
   */
  describeByNamespace(namespace: string): ToolDescription[] {
    return this.getByNamespace(namespace).map(tool => tool.describe());
  }

  /**
   * Get all unique namespaces
   */
  getNamespaces(): string[] {
    const namespaces = new Set<string>();
    for (const tool of this.tools.values()) {
      const ns = tool.getNamespace();
      if (ns) {
        namespaces.add(ns);
      }
    }
    return Array.from(namespaces);
  }

  /**
   * Execute a tool by name
   */
  async execute(name: string, input: unknown): Promise<unknown> {
    const tool = this.get(name);
    if (!tool) {
      throw new ToolExecutionError(
        `Tool not found: ${name}`,
        name,
        input
      );
    }
    return tool.execute(input);
  }

  /**
   * Execute a tool and return result with metadata
   */
  async executeWithResult(name: string, input: unknown): Promise<{
    success: boolean;
    data?: unknown;
    error?: string;
    toolName: string;
    executionTimeMs?: number;
  }> {
    const tool = this.get(name);
    if (!tool) {
      return {
        success: false,
        error: `Tool not found: ${name}`,
        toolName: name,
      };
    }

    const result = await tool.executeWithResult(input);
    return {
      ...result,
      toolName: name,
    };
  }

  /**
   * Get the number of registered tools
   */
  get size(): number {
    return this.tools.size;
  }

  /**
   * Clear all registered tools
   */
  clear(): void {
    this.tools.clear();
  }

  /**
   * Search tools by name pattern
   */
  search(pattern: string): AtomicTool<any, any, any>[] {
    const lowerPattern = pattern.toLowerCase();
    return this.list().filter(tool => 
      tool.name.toLowerCase().includes(lowerPattern) ||
      tool.description.toLowerCase().includes(lowerPattern)
    );
  }

  /**
   * Get tools by tags
   */
  getByTags(tags: string[]): AtomicTool<any, any, any>[] {
    return this.list().filter(tool => {
      if (!tool.tags) return false;
      return tags.some(tag => tool.tags!.includes(tag));
    });
  }

  /**
   * Convert to MCP-compatible tools array for LLM
   */
  toMCPTools(): Array<{
    type: 'function';
    function: {
      name: string;
      description: string;
      parameters: Record<string, unknown>;
    };
  }> {
    return this.list().map(tool => ({
      type: 'function' as const,
      function: {
        name: tool.name,
        description: tool.description,
        parameters: (tool.inputSchemaClass as any).toJSONSchema(),
      },
    }));
  }
}

/**
 * Global tool registry instance
 */
export const globalToolRegistry = new AtomicToolRegistry();
