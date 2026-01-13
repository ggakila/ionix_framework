import { z, ZodType, ZodObject, ZodRawShape } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';

/**
 * Schema validation error with detailed context
 */
export class SchemaValidationError extends Error {
  readonly field: string;
  readonly expected: string;
  readonly received: unknown;
  readonly issues: z.ZodIssue[];

  constructor(error: z.ZodError) {
    const firstIssue = error.issues[0];
    const field = firstIssue?.path.join('.') || 'root';
    const expected = firstIssue?.message || 'valid data';
    
    super(`Validation failed for '${field}': ${expected}`);
    this.name = 'SchemaValidationError';
    this.field = field;
    this.expected = expected;
    this.received = undefined;
    this.issues = error.issues;
  }
}

/**
 * Base class for all input/output schemas in the Atomic framework.
 * Provides validation, serialization, and JSON Schema generation.
 * 
 * All agent and tool schemas must extend this class to ensure
 * consistent Input → Processing → Output patterns.
 */
export abstract class BaseIOSchema {
  /**
   * The Zod schema attached via @Schema decorator
   */
  protected static _zodSchema: ZodType<any>;

  /**
   * Get the Zod schema for this class
   */
  static get zodSchema(): ZodType<any> {
    if (!this._zodSchema) {
      throw new Error(`No schema defined for ${this.name}. Use @Schema decorator.`);
    }
    return this._zodSchema;
  }

  /**
   * Create an instance from raw data with validation
   * @throws SchemaValidationError if validation fails
   */
  static parse<T extends BaseIOSchema>(
    this: new (data: any) => T,
    data: unknown
  ): T {
    const schema = (this as any)._zodSchema;
    if (!schema) {
      throw new Error(`No schema defined for ${this.name}. Use @Schema decorator.`);
    }

    const result = schema.safeParse(data);
    if (!result.success) {
      throw new SchemaValidationError(result.error);
    }

    return new this(result.data);
  }

  /**
   * Validate data without creating instance
   */
  static validate(data: unknown): boolean {
    const schema = (this as any)._zodSchema;
    if (!schema) {
      return false;
    }
    return schema.safeParse(data).success;
  }

  /**
   * Safe parse that returns result object instead of throwing
   */
  static safeParse<T extends BaseIOSchema>(
    this: new (data: any) => T,
    data: unknown
  ): { success: true; data: T } | { success: false; error: SchemaValidationError } {
    try {
      const instance = (this as any).parse(data);
      return { success: true, data: instance };
    } catch (error) {
      if (error instanceof SchemaValidationError) {
        return { success: false, error };
      }
      throw error;
    }
  }

  /**
   * Get JSON Schema representation for MCP compatibility
   */
  static toJSONSchema(): Record<string, unknown> {
    const schema = (this as any)._zodSchema;
    if (!schema) {
      throw new Error(`No schema defined for ${this.name}. Use @Schema decorator.`);
    }
    return zodToJsonSchema(schema, { target: 'jsonSchema7' });
  }

  /**
   * Get a description of the schema for documentation
   */
  static describe(): { name: string; schema: Record<string, unknown> } {
    return {
      name: this.name,
      schema: this.toJSONSchema(),
    };
  }

  /**
   * Serialize instance to JSON
   */
  toJSON(): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(this)) {
      const value = (this as any)[key];
      if (value !== undefined) {
        result[key] = value;
      }
    }
    return result;
  }

  /**
   * Serialize instance to JSON string
   */
  toString(): string {
    return JSON.stringify(this.toJSON());
  }
}

/**
 * Decorator to attach a Zod schema to a BaseIOSchema class.
 * 
 * @example
 * ```typescript
 * const MySchemaZ = z.object({
 *   message: z.string(),
 *   count: z.number().optional(),
 * });
 * 
 * @Schema(MySchemaZ)
 * export class MySchema extends BaseIOSchema {
 *   message: string;
 *   count?: number;
 *   
 *   constructor(data: z.infer<typeof MySchemaZ>) {
 *     super();
 *     this.message = data.message;
 *     this.count = data.count;
 *   }
 * }
 * ```
 */
export function Schema<T extends ZodType<any>>(schema: T) {
  return function <C extends { new (...args: any[]): BaseIOSchema }>(constructor: C): C {
    (constructor as any)._zodSchema = schema;
    return constructor;
  };
}

/**
 * Helper to create a schema class from a Zod schema
 * For simpler cases where you don't need custom methods
 */
export function createSchemaClass<T extends ZodRawShape>(
  name: string,
  zodSchema: ZodObject<T>
): { new (data: z.infer<ZodObject<T>>): BaseIOSchema & z.infer<ZodObject<T>> } & typeof BaseIOSchema {
  class DynamicSchema extends BaseIOSchema {
    constructor(data: z.infer<ZodObject<T>>) {
      super();
      Object.assign(this, data);
    }
  }

  (DynamicSchema as any)._zodSchema = zodSchema;
  Object.defineProperty(DynamicSchema, 'name', { value: name });
  return DynamicSchema as any;
}
