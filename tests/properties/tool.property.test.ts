/**
 * Property-based tests for the Atomic Tool System
 * 
 * Feature: atomic-architecture
 * Tests AtomicTool execution, validation, and MCP compatibility
 */

import * as fc from 'fast-check';
import { z } from 'zod';
import {
  AtomicTool,
  FunctionTool,
  createTool,
  AtomicToolRegistry,
  ToolExecutionError,
  ToolConfig,
} from '../../src/atomic/tool';
import {
  BaseIOSchema,
  Schema,
  SchemaValidationError,
} from '../../src/atomic/schema';

// Test schemas
const TestInputSchemaZ = z.object({
  value: z.string().min(1),
  multiplier: z.number().int().positive().optional().default(1),
});

@Schema(TestInputSchemaZ)
class TestInputSchema extends BaseIOSchema {
  readonly value: string;
  readonly multiplier: number;

  constructor(data: z.infer<typeof TestInputSchemaZ>) {
    super();
    this.value = data.value;
    this.multiplier = data.multiplier ?? 1;
  }
}

const TestOutputSchemaZ = z.object({
  result: z.string(),
  length: z.number(),
});

@Schema(TestOutputSchemaZ)
class TestOutputSchema extends BaseIOSchema {
  readonly result: string;
  readonly length: number;

  constructor(data: z.infer<typeof TestOutputSchemaZ>) {
    super();
    this.result = data.result;
    this.length = data.length;
  }
}

// Test tool implementation
class TestTool extends AtomicTool<TestInputSchema, TestOutputSchema, ToolConfig> {
  readonly name = 'test.echo';
  readonly description = 'Echo the input value';
  readonly inputSchemaClass = TestInputSchema;
  readonly outputSchemaClass = TestOutputSchema;
  readonly tags = ['test', 'echo'];

  run(input: TestInputSchema): TestOutputSchema {
    const result = input.value.repeat(input.multiplier);
    return new TestOutputSchema({
      result,
      length: result.length,
    });
  }
}

describe('Atomic Tool System - Property Tests', () => {
  /**
   * Feature: atomic-architecture, Property 8: Tool Execution Validation
   * For any AtomicTool, the run() method SHALL accept only inputs matching the InputSchema
   * and SHALL return only outputs matching the OutputSchema. Invalid inputs SHALL throw validation errors.
   * Validates: Requirements 7.2, 7.5
   */
  describe('Property 8: Tool Execution Validation', () => {
    it('Tool accepts valid input and returns valid output', async () => {
      const tool = new TestTool({});

      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1 }),
          fc.integer({ min: 1, max: 10 }),
          async (value, multiplier) => {
            const result = await tool.execute({ value, multiplier });
            
            expect(result).toBeInstanceOf(TestOutputSchema);
            expect(result.result).toBe(value.repeat(multiplier));
            expect(result.length).toBe(value.length * multiplier);
          }
        ),
        { numRuns: 50 }
      );
    });

    it('Tool rejects invalid input with ToolExecutionError', async () => {
      const tool = new TestTool({});

      // Empty string should fail
      await expect(tool.execute({ value: '' }))
        .rejects.toThrow(ToolExecutionError);

      // Missing value should fail
      await expect(tool.execute({}))
        .rejects.toThrow(ToolExecutionError);

      // Invalid multiplier should fail
      await expect(tool.execute({ value: 'test', multiplier: -1 }))
        .rejects.toThrow(ToolExecutionError);
    });

    it('Tool executeWithResult returns success/error object', async () => {
      const tool = new TestTool({});

      // Valid input
      const successResult = await tool.executeWithResult({ value: 'test' });
      expect(successResult.success).toBe(true);
      expect(successResult.data).toBeDefined();
      expect(successResult.executionTimeMs).toBeDefined();

      // Invalid input
      const errorResult = await tool.executeWithResult({ value: '' });
      expect(errorResult.success).toBe(false);
      expect(errorResult.error).toBeDefined();
    });
  });

  /**
   * Feature: atomic-architecture, Property 15: MCP Tool Description
   * For any AtomicTool, the describe() method SHALL return a valid MCP-compatible
   * ToolDescription with name, description, inputSchema (JSON Schema), and outputSchema (JSON Schema).
   * Validates: Requirements 15.1, 15.2, 15.5
   */
  describe('Property 15: MCP Tool Description', () => {
    it('Tool describe() returns valid MCP description', () => {
      const tool = new TestTool({});
      const description = tool.describe();

      expect(description.name).toBe('test.echo');
      expect(description.description).toBe('Echo the input value');
      expect(description.inputSchema).toBeDefined();
      expect(description.outputSchema).toBeDefined();
      expect(description.namespace).toBe('test');
      expect(description.tags).toEqual(['test', 'echo']);
    });

    it('Tool JSON schemas are valid', () => {
      const tool = new TestTool({});
      const description = tool.describe();

      // Input schema should have required properties
      expect(description.inputSchema).toHaveProperty('$schema');
      
      // Output schema should have required properties
      expect(description.outputSchema).toHaveProperty('$schema');
    });

    it('Tool namespace extraction works correctly', () => {
      const tool = new TestTool({});
      
      expect(tool.getNamespace()).toBe('test');
      expect(tool.getShortName()).toBe('echo');
    });
  });

  /**
   * Feature: atomic-architecture, Property 16: Tool Registry Discovery
   * For any ToolRegistry with registered tools, the describeAll() method SHALL return
   * descriptions for all registered tools, and getByNamespace() SHALL return only
   * tools matching the namespace prefix.
   * Validates: Requirements 15.3, 15.6
   */
  describe('Property 16: Tool Registry Discovery', () => {
    it('Registry registers and retrieves tools', () => {
      const registry = new AtomicToolRegistry();
      const tool = new TestTool({});

      registry.register(tool);

      expect(registry.has('test.echo')).toBe(true);
      expect(registry.get('test.echo')).toBe(tool);
      expect(registry.size).toBe(1);
    });

    it('Registry describeAll returns all tool descriptions', () => {
      const registry = new AtomicToolRegistry();
      
      const tool1 = new TestTool({});
      const tool2 = createTool(
        'math.add',
        'Add numbers',
        TestInputSchema,
        TestOutputSchema,
        (input) => new TestOutputSchema({ result: input.value, length: input.value.length })
      );

      registry.register(tool1);
      registry.register(tool2);

      const descriptions = registry.describeAll();
      
      expect(descriptions.length).toBe(2);
      expect(descriptions.map(d => d.name)).toContain('test.echo');
      expect(descriptions.map(d => d.name)).toContain('math.add');
    });

    it('Registry getByNamespace filters correctly', () => {
      const registry = new AtomicToolRegistry();
      
      registry.register(new TestTool({}));
      registry.register(createTool(
        'test.reverse',
        'Reverse string',
        TestInputSchema,
        TestOutputSchema,
        (input) => new TestOutputSchema({ result: input.value.split('').reverse().join(''), length: input.value.length })
      ));
      registry.register(createTool(
        'math.add',
        'Add numbers',
        TestInputSchema,
        TestOutputSchema,
        (input) => new TestOutputSchema({ result: input.value, length: input.value.length })
      ));

      const testTools = registry.getByNamespace('test');
      const mathTools = registry.getByNamespace('math');

      expect(testTools.length).toBe(2);
      expect(mathTools.length).toBe(1);
      expect(testTools.every(t => t.name.startsWith('test.'))).toBe(true);
      expect(mathTools.every(t => t.name.startsWith('math.'))).toBe(true);
    });

    it('Registry getNamespaces returns unique namespaces', () => {
      const registry = new AtomicToolRegistry();
      
      registry.register(new TestTool({}));
      registry.register(createTool('test.other', 'Other', TestInputSchema, TestOutputSchema, (i) => new TestOutputSchema({ result: '', length: 0 })));
      registry.register(createTool('math.add', 'Add', TestInputSchema, TestOutputSchema, (i) => new TestOutputSchema({ result: '', length: 0 })));
      registry.register(createTool('web.search', 'Search', TestInputSchema, TestOutputSchema, (i) => new TestOutputSchema({ result: '', length: 0 })));

      const namespaces = registry.getNamespaces();

      expect(namespaces).toContain('test');
      expect(namespaces).toContain('math');
      expect(namespaces).toContain('web');
      expect(namespaces.length).toBe(3);
    });
  });

  /**
   * Feature: atomic-architecture, Property 17: MCP Tool Invocation
   * For any tool registered in ToolRegistry, invoking execute(name, input) with valid
   * JSON input SHALL return valid JSON output matching the tool's OutputSchema.
   * Validates: Requirements 15.4
   */
  describe('Property 17: MCP Tool Invocation', () => {
    it('Registry execute invokes tool correctly', async () => {
      const registry = new AtomicToolRegistry();
      registry.register(new TestTool({}));

      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1 }),
          async (value) => {
            const result = await registry.execute('test.echo', { value });
            
            expect(result).toBeInstanceOf(TestOutputSchema);
            expect((result as TestOutputSchema).result).toBe(value);
          }
        ),
        { numRuns: 50 }
      );
    });

    it('Registry execute throws for unknown tool', async () => {
      const registry = new AtomicToolRegistry();

      await expect(registry.execute('unknown.tool', {}))
        .rejects.toThrow(ToolExecutionError);
    });

    it('Registry executeWithResult handles errors gracefully', async () => {
      const registry = new AtomicToolRegistry();
      registry.register(new TestTool({}));

      // Unknown tool
      const unknownResult = await registry.executeWithResult('unknown.tool', {});
      expect(unknownResult.success).toBe(false);
      expect(unknownResult.error).toContain('not found');

      // Invalid input
      const invalidResult = await registry.executeWithResult('test.echo', { value: '' });
      expect(invalidResult.success).toBe(false);
    });

    it('Registry toMCPTools returns LLM-compatible format', () => {
      const registry = new AtomicToolRegistry();
      registry.register(new TestTool({}));

      const mcpTools = registry.toMCPTools();

      expect(mcpTools.length).toBe(1);
      expect(mcpTools[0].type).toBe('function');
      expect(mcpTools[0].function.name).toBe('test.echo');
      expect(mcpTools[0].function.description).toBe('Echo the input value');
      expect(mcpTools[0].function.parameters).toBeDefined();
    });
  });

  /**
   * Additional tool tests
   */
  describe('FunctionTool and createTool', () => {
    it('createTool creates working tool', async () => {
      const tool = createTool(
        'string.upper',
        'Convert to uppercase',
        TestInputSchema,
        TestOutputSchema,
        (input) => new TestOutputSchema({
          result: input.value.toUpperCase(),
          length: input.value.length,
        })
      );

      const result = await tool.execute({ value: 'hello' });
      expect(result.result).toBe('HELLO');
    });

    it('FunctionTool supports async functions', async () => {
      const tool = new FunctionTool(
        'async.delay',
        'Async operation',
        TestInputSchema,
        TestOutputSchema,
        async (input) => {
          await new Promise(resolve => setTimeout(resolve, 10));
          return new TestOutputSchema({
            result: input.value,
            length: input.value.length,
          });
        }
      );

      const result = await tool.execute({ value: 'async' });
      expect(result.result).toBe('async');
    });
  });
});
