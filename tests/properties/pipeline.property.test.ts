/**
 * Property-based tests for the Pipeline System
 * 
 * Feature: atomic-architecture
 * Tests Pipeline schema compatibility and execution
 */

import * as fc from 'fast-check';
import { z } from 'zod';
import {
  Pipeline,
  PipelineSchemaError,
  createPipeline,
} from '../../src/atomic/orchestration/Pipeline';
import {
  BaseIOSchema,
  Schema,
} from '../../src/atomic/schema';
import {
  AtomicTool,
  ToolConfig,
} from '../../src/atomic/tool';

// Test schemas
const InputASchemaZ = z.object({
  text: z.string(),
});

@Schema(InputASchemaZ)
class InputASchema extends BaseIOSchema {
  readonly text: string;

  constructor(data: z.infer<typeof InputASchemaZ>) {
    super();
    this.text = data.text;
  }
}

const OutputASchemaZ = z.object({
  text: z.string(),
  processed: z.boolean(),
});

@Schema(OutputASchemaZ)
class OutputASchema extends BaseIOSchema {
  readonly text: string;
  readonly processed: boolean;

  constructor(data: z.infer<typeof OutputASchemaZ>) {
    super();
    this.text = data.text;
    this.processed = data.processed;
  }
}

const OutputBSchemaZ = z.object({
  text: z.string(),
  processed: z.boolean(),
  transformed: z.boolean(),
});

@Schema(OutputBSchemaZ)
class OutputBSchema extends BaseIOSchema {
  readonly text: string;
  readonly processed: boolean;
  readonly transformed: boolean;

  constructor(data: z.infer<typeof OutputBSchemaZ>) {
    super();
    this.text = data.text;
    this.processed = data.processed;
    this.transformed = data.transformed;
  }
}

// Incompatible schema (missing required field)
const IncompatibleSchemaZ = z.object({
  differentField: z.number(),
});

@Schema(IncompatibleSchemaZ)
class IncompatibleSchema extends BaseIOSchema {
  readonly differentField: number;

  constructor(data: z.infer<typeof IncompatibleSchemaZ>) {
    super();
    this.differentField = data.differentField;
  }
}

// Test tools
class ProcessTool extends AtomicTool<InputASchema, OutputASchema, ToolConfig> {
  readonly name = 'test.process';
  readonly description = 'Process input';
  readonly inputSchemaClass = InputASchema;
  readonly outputSchemaClass = OutputASchema;

  run(input: InputASchema): OutputASchema {
    return new OutputASchema({
      text: input.text.toUpperCase(),
      processed: true,
    });
  }
}

class TransformTool extends AtomicTool<OutputASchema, OutputBSchema, ToolConfig> {
  readonly name = 'test.transform';
  readonly description = 'Transform processed input';
  readonly inputSchemaClass = OutputASchema;
  readonly outputSchemaClass = OutputBSchema;

  run(input: OutputASchema): OutputBSchema {
    return new OutputBSchema({
      text: input.text.toLowerCase(),
      processed: input.processed,
      transformed: true,
    });
  }
}

class IncompatibleTool extends AtomicTool<IncompatibleSchema, OutputASchema, ToolConfig> {
  readonly name = 'test.incompatible';
  readonly description = 'Incompatible tool';
  readonly inputSchemaClass = IncompatibleSchema;
  readonly outputSchemaClass = OutputASchema;

  run(input: IncompatibleSchema): OutputASchema {
    return new OutputASchema({
      text: String(input.differentField),
      processed: true,
    });
  }
}

describe('Pipeline System - Property Tests', () => {
  /**
   * Feature: atomic-architecture, Property 9: Pipeline Schema Compatibility
   * For any Pipeline connecting an agent's OutputSchema to a tool's InputSchema,
   * the pipeline SHALL only be constructable if the schemas are compatible.
   * Incompatible schemas SHALL throw descriptive errors at construction time.
   * Validates: Requirements 8.1, 8.2, 8.4
   */
  describe('Property 9: Pipeline Schema Compatibility', () => {
    it('Pipeline accepts compatible schema chain', () => {
      const pipeline = createPipeline(InputASchema, OutputBSchema);
      
      const processTool = new ProcessTool({});
      const transformTool = new TransformTool({});

      // Should not throw - schemas are compatible
      expect(() => {
        pipeline.addStep(processTool);
        pipeline.addStep(transformTool);
      }).not.toThrow();

      expect(pipeline.length).toBe(2);
    });

    it('Pipeline rejects incompatible first step', () => {
      const pipeline = createPipeline(InputASchema, OutputASchema);
      const incompatibleTool = new IncompatibleTool({});

      // Should throw - InputASchema is not compatible with IncompatibleSchema
      expect(() => {
        pipeline.addStep(incompatibleTool);
      }).toThrow(PipelineSchemaError);
    });

    it('Pipeline rejects incompatible chained steps', () => {
      const pipeline = createPipeline(InputASchema, OutputBSchema);
      const processTool = new ProcessTool({});
      const incompatibleTool = new IncompatibleTool({});

      pipeline.addStep(processTool);

      // Should throw - OutputASchema is not compatible with IncompatibleSchema
      expect(() => {
        pipeline.addStep(incompatibleTool);
      }).toThrow(PipelineSchemaError);
    });

    it('PipelineSchemaError contains descriptive information', () => {
      const pipeline = createPipeline(InputASchema, OutputASchema);
      const incompatibleTool = new IncompatibleTool({});

      try {
        pipeline.addStep(incompatibleTool);
        fail('Should have thrown PipelineSchemaError');
      } catch (error) {
        expect(error).toBeInstanceOf(PipelineSchemaError);
        const pipelineError = error as PipelineSchemaError;
        expect(pipelineError.sourceSchema).toBeDefined();
        expect(pipelineError.targetSchema).toBeDefined();
        expect(pipelineError.details).toBeDefined();
        expect(pipelineError.message).toContain('incompatibility');
      }
    });
  });

  describe('Pipeline Execution', () => {
    it('Pipeline executes steps in order', async () => {
      const pipeline = createPipeline(InputASchema, OutputBSchema);
      
      pipeline.addStep(new ProcessTool({}), { name: 'process' });
      pipeline.addStep(new TransformTool({}), { name: 'transform' });

      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1 }),
          async (text) => {
            const input = new InputASchema({ text });
            const result = await pipeline.run(input);

            // Process: uppercase, Transform: lowercase
            expect(result.output.text).toBe(text.toLowerCase());
            expect(result.output.processed).toBe(true);
            expect(result.output.transformed).toBe(true);
            expect(result.steps.length).toBe(2);
            expect(result.steps[0].name).toBe('process');
            expect(result.steps[1].name).toBe('transform');
            expect(result.totalDuration).toBeGreaterThanOrEqual(0);
          }
        ),
        { numRuns: 50 }
      );
    });

    it('Pipeline tracks step durations', async () => {
      const pipeline = createPipeline(InputASchema, OutputBSchema);
      
      pipeline.addStep(new ProcessTool({}));
      pipeline.addStep(new TransformTool({}));

      const input = new InputASchema({ text: 'test' });
      const result = await pipeline.run(input);

      expect(result.steps.every(s => s.duration >= 0)).toBe(true);
      expect(result.totalDuration).toBeGreaterThanOrEqual(0);
    });

    it('Pipeline supports conditional steps', async () => {
      // Use a pipeline where input and output are the same type
      // so skipping steps doesn't cause schema mismatch
      const pipeline = createPipeline(InputASchema, InputASchema);
      
      // Create a tool that transforms InputA to InputA
      class PassThroughTool extends AtomicTool<InputASchema, InputASchema, ToolConfig> {
        readonly name = 'test.passthrough';
        readonly description = 'Pass through with uppercase';
        readonly inputSchemaClass = InputASchema;
        readonly outputSchemaClass = InputASchema;

        run(input: InputASchema): InputASchema {
          return new InputASchema({ text: input.text.toUpperCase() });
        }
      }
      
      // Only process if text is longer than 5 characters
      pipeline.addStep(new PassThroughTool({}), {
        name: 'conditional',
        condition: (input: InputASchema) => input.text.length > 5,
      });

      // Short text - step skipped, input passes through
      const shortInput = new InputASchema({ text: 'hi' });
      const shortResult = await pipeline.run(shortInput);
      expect(shortResult.steps.length).toBe(0);
      expect(shortResult.output.text).toBe('hi'); // unchanged

      // Long text - step executed
      const longInput = new InputASchema({ text: 'hello world' });
      const longResult = await pipeline.run(longInput);
      expect(longResult.steps.length).toBe(1);
      expect(longResult.output.text).toBe('HELLO WORLD'); // transformed
    });
  });

  describe('Pipeline Creation', () => {
    it('createPipeline creates empty pipeline', () => {
      const pipeline = createPipeline(InputASchema, OutputASchema);
      
      expect(pipeline).toBeInstanceOf(Pipeline);
      expect(pipeline.length).toBe(0);
    });

    it('Pipeline is chainable', () => {
      const pipeline = createPipeline(InputASchema, OutputBSchema)
        .addStep(new ProcessTool({}))
        .addStep(new TransformTool({}));

      expect(pipeline.length).toBe(2);
    });
  });
});
