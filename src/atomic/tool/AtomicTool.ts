import { BaseIOSchema, SchemaValidationError } from '../schema/BaseIOSchema';
import { ToolConfig, ToolDescription, ToolExecutionError, ToolExecutionResult } from './ToolTypes';

/**
 * AtomicTool - Base class for tools with structured input/output.
 * 
 * Follows the same Input → Processing → Output pattern as AtomicAgent.
 * All tools are MCP-compatible with JSON Schema descriptions.
 * 
 * @example
 * ```typescript
 * class CalculatorTool extends AtomicTool<CalculatorInput, CalculatorOutput, CalculatorConfig> {
 *   readonly name = 'math.calculate';
 *   readonly description = 'Perform mathematical calculations';
 *   readonly inputSchemaClass = CalculatorInput;
 *   readonly outputSchemaClass = CalculatorOutput;
 *   
 *   async run(input: CalculatorInput): Promise<CalculatorOutput> {
 *     const result = eval(input.expression);
 *     return new CalculatorOutput({ result });
 *   }
 * }
 * ```
 */
export abstract class AtomicTool<
  TInput extends BaseIOSchema,
  TOutput extends BaseIOSchema,
  TConfig extends ToolConfig = ToolConfig
> {
  protected config: TConfig;

  /**
   * Tool name (should be namespaced, e.g., 'web.search')
   */
  abstract readonly name: string;

  /**
   * Human-readable description
   */
  abstract readonly description: string;

  /**
   * Input schema class
   */
  abstract readonly inputSchemaClass: new (data: any) => TInput;

  /**
   * Output schema class
   */
  abstract readonly outputSchemaClass: new (data: any) => TOutput;

  /**
   * Optional version
   */
  readonly version?: string;

  /**
   * Optional tags for categorization
   */
  readonly tags?: string[];

  constructor(config: TConfig) {
    this.config = config;
  }

  /**
   * Execute the tool with typed input
   */
  abstract run(input: TInput): TOutput | Promise<TOutput>;

  /**
   * Get MCP-compatible tool description
   */
  describe(): ToolDescription {
    return {
      name: this.name,
      description: this.description,
      inputSchema: (this.inputSchemaClass as any).toJSONSchema(),
      outputSchema: (this.outputSchemaClass as any).toJSONSchema(),
      namespace: this.getNamespace(),
      version: this.version,
      tags: this.tags,
    };
  }

  /**
   * Execute with raw input (validates and runs)
   */
  async execute(rawInput: unknown): Promise<TOutput> {
    const startTime = Date.now();

    try {
      // Validate input
      const input = (this.inputSchemaClass as any).parse(rawInput);

      // Run tool
      const output = await this.run(input);

      return output;
    } catch (error) {
      if (error instanceof SchemaValidationError) {
        throw new ToolExecutionError(
          `Input validation failed: ${error.message}`,
          this.name,
          rawInput,
          error
        );
      }
      if (error instanceof ToolExecutionError) {
        throw error;
      }
      throw new ToolExecutionError(
        `Tool execution failed: ${(error as Error).message}`,
        this.name,
        rawInput,
        error as Error
      );
    }
  }

  /**
   * Execute with result wrapper (includes metadata)
   */
  async executeWithResult(rawInput: unknown): Promise<ToolExecutionResult<TOutput>> {
    const startTime = Date.now();

    try {
      const output = await this.execute(rawInput);
      
      return {
        success: true,
        data: output,
        executionTimeMs: Date.now() - startTime,
      };
    } catch (error) {
      return {
        success: false,
        error: (error as Error).message,
        executionTimeMs: Date.now() - startTime,
      };
    }
  }

  /**
   * Get the namespace from the tool name
   */
  getNamespace(): string | undefined {
    const parts = this.name.split('.');
    if (parts.length > 1) {
      return parts.slice(0, -1).join('.');
    }
    return undefined;
  }

  /**
   * Get the short name (without namespace)
   */
  getShortName(): string {
    const parts = this.name.split('.');
    return parts[parts.length - 1];
  }

  /**
   * Get the configuration
   */
  getConfig(): TConfig {
    return { ...this.config };
  }
}

/**
 * Simple tool that wraps a function
 */
export class FunctionTool<
  TInput extends BaseIOSchema,
  TOutput extends BaseIOSchema
> extends AtomicTool<TInput, TOutput, ToolConfig> {
  readonly name: string;
  readonly description: string;
  readonly inputSchemaClass: new (data: any) => TInput;
  readonly outputSchemaClass: new (data: any) => TOutput;
  private fn: (input: TInput) => TOutput | Promise<TOutput>;

  constructor(
    name: string,
    description: string,
    inputSchemaClass: new (data: any) => TInput,
    outputSchemaClass: new (data: any) => TOutput,
    fn: (input: TInput) => TOutput | Promise<TOutput>
  ) {
    super({});
    this.name = name;
    this.description = description;
    this.inputSchemaClass = inputSchemaClass;
    this.outputSchemaClass = outputSchemaClass;
    this.fn = fn;
  }

  async run(input: TInput): Promise<TOutput> {
    return this.fn(input);
  }
}

/**
 * Create a simple function-based tool
 */
export function createTool<
  TInput extends BaseIOSchema,
  TOutput extends BaseIOSchema
>(
  name: string,
  description: string,
  inputSchemaClass: new (data: any) => TInput,
  outputSchemaClass: new (data: any) => TOutput,
  fn: (input: TInput) => TOutput | Promise<TOutput>
): FunctionTool<TInput, TOutput> {
  return new FunctionTool(name, description, inputSchemaClass, outputSchemaClass, fn);
}
