/**
 * Pipeline for chaining agents and tools with schema compatibility checking.
 * Implements Input → Processing → Output pattern with type safety.
 */

import { z, ZodType, ZodObject, ZodUnion } from 'zod';
import { BaseIOSchema } from '../schema/BaseIOSchema';
import { AtomicAgent } from '../agent/AtomicAgent';
import { AtomicTool } from '../tool/AtomicTool';

/**
 * Error thrown when pipeline schemas are incompatible
 */
export class PipelineSchemaError extends Error {
  constructor(
    public readonly sourceSchema: string,
    public readonly targetSchema: string,
    public readonly details: string
  ) {
    super(`Pipeline schema incompatibility: ${details}. Source: ${sourceSchema}, Target: ${targetSchema}`);
    this.name = 'PipelineSchemaError';
  }
}

/**
 * A step in the pipeline - can be an agent or tool
 */
export type PipelineStep<TInput extends BaseIOSchema = any, TOutput extends BaseIOSchema = any> =
  | AtomicAgent<TInput, TOutput>
  | AtomicTool<TInput, TOutput, any>;

/**
 * Configuration for a pipeline step
 */
export interface PipelineStepConfig<TInput extends BaseIOSchema = any, TOutput extends BaseIOSchema = any> {
  step: PipelineStep<TInput, TOutput>;
  name?: string;
  condition?: (input: TInput) => boolean;
}

/**
 * Result of pipeline execution
 */
export interface PipelineResult<TOutput> {
  output: TOutput;
  steps: Array<{
    name: string;
    input: unknown;
    output: unknown;
    duration: number;
  }>;
  totalDuration: number;
}

/**
 * Check if two Zod schemas are compatible (target can accept source output)
 * Source output must contain all fields required by target input
 */
function areZodSchemasCompatible(sourceSchema: ZodType<any>, targetSchema: ZodType<any>): boolean {
  // Get the shape of both schemas if they're objects
  if (sourceSchema instanceof ZodObject && targetSchema instanceof ZodObject) {
    const sourceShape = sourceSchema.shape;
    const targetShape = targetSchema.shape;
    
    // All required fields in target must exist in source
    for (const key of Object.keys(targetShape)) {
      if (!(key in sourceShape)) {
        return false;
      }
      // Could add deeper type checking here if needed
    }
    return true;
  }
  
  // Handle union types - source can be any of the union members
  if (sourceSchema instanceof ZodUnion) {
    const options = (sourceSchema as any)._def.options as ZodType<any>[];
    return options.some(opt => areZodSchemasCompatible(opt, targetSchema));
  }
  
  // Handle target union - source must match at least one option
  if (targetSchema instanceof ZodUnion) {
    const options = (targetSchema as any)._def.options as ZodType<any>[];
    return options.some(opt => areZodSchemasCompatible(sourceSchema, opt));
  }
  
  // For non-object schemas, they're incompatible by default
  // unless they're the same type
  return false;
}

/**
 * Get schema name for error messages
 */
function getSchemaName(schemaClass: new (...args: any[]) => BaseIOSchema): string {
  return schemaClass.name || 'UnknownSchema';
}

/**
 * Pipeline class for chaining agents and tools
 */
export class Pipeline<TInput extends BaseIOSchema, TOutput extends BaseIOSchema> {
  private steps: PipelineStepConfig[] = [];
  private inputSchemaClass: new (...args: any[]) => TInput;
  private outputSchemaClass: new (...args: any[]) => TOutput;

  constructor(
    inputSchemaClass: new (...args: any[]) => TInput,
    outputSchemaClass: new (...args: any[]) => TOutput
  ) {
    this.inputSchemaClass = inputSchemaClass;
    this.outputSchemaClass = outputSchemaClass;
  }

  /**
   * Add a step to the pipeline with schema compatibility checking
   */
  addStep<TStepInput extends BaseIOSchema, TStepOutput extends BaseIOSchema>(
    step: PipelineStep<TStepInput, TStepOutput>,
    options?: { name?: string; condition?: (input: TStepInput) => boolean }
  ): Pipeline<TInput, TOutput> {
    const stepInputSchema = this.getStepInputSchema(step);
    const stepOutputSchema = this.getStepOutputSchema(step);
    
    // Check compatibility with previous step's output (or pipeline input for first step)
    if (this.steps.length === 0) {
      // First step - check against pipeline input
      const pipelineInputSchema = (this.inputSchemaClass as any)._zodSchema;
      if (pipelineInputSchema && stepInputSchema) {
        if (!areZodSchemasCompatible(pipelineInputSchema, stepInputSchema)) {
          throw new PipelineSchemaError(
            getSchemaName(this.inputSchemaClass),
            this.getStepInputSchemaName(step),
            'First step input schema is not compatible with pipeline input schema'
          );
        }
      }
    } else {
      // Check against previous step's output
      const prevStep = this.steps[this.steps.length - 1];
      const prevOutputSchema = this.getStepOutputSchema(prevStep.step);
      
      if (prevOutputSchema && stepInputSchema) {
        if (!areZodSchemasCompatible(prevOutputSchema, stepInputSchema)) {
          throw new PipelineSchemaError(
            this.getStepOutputSchemaName(prevStep.step),
            this.getStepInputSchemaName(step),
            'Step input schema is not compatible with previous step output schema'
          );
        }
      }
    }

    this.steps.push({
      step,
      name: options?.name || `step_${this.steps.length}`,
      condition: options?.condition as any,
    });

    return this;
  }

  /**
   * Execute the pipeline
   */
  async run(input: TInput): Promise<PipelineResult<TOutput>> {
    const stepResults: PipelineResult<TOutput>['steps'] = [];
    const startTime = Date.now();
    let currentData: any = input;

    for (const stepConfig of this.steps) {
      // Check condition if provided
      if (stepConfig.condition && !stepConfig.condition(currentData)) {
        continue;
      }

      const stepStart = Date.now();
      
      // Execute step
      if (stepConfig.step instanceof AtomicAgent) {
        currentData = await stepConfig.step.runAsync(currentData);
      } else {
        currentData = await stepConfig.step.run(currentData);
      }

      stepResults.push({
        name: stepConfig.name!,
        input: currentData,
        output: currentData,
        duration: Date.now() - stepStart,
      });
    }

    // Validate final output against pipeline output schema
    const outputSchema = (this.outputSchemaClass as any)._zodSchema;
    if (outputSchema) {
      const result = outputSchema.safeParse(currentData);
      if (!result.success) {
        throw new PipelineSchemaError(
          'PipelineOutput',
          getSchemaName(this.outputSchemaClass),
          `Final output does not match pipeline output schema: ${result.error.message}`
        );
      }
    }

    return {
      output: currentData as TOutput,
      steps: stepResults,
      totalDuration: Date.now() - startTime,
    };
  }

  /**
   * Get the number of steps in the pipeline
   */
  get length(): number {
    return this.steps.length;
  }

  /**
   * Get step input schema
   */
  private getStepInputSchema(step: PipelineStep): ZodType<any> | undefined {
    if (step instanceof AtomicAgent) {
      return (step.inputSchema as any)?._zodSchema;
    }
    return (step.inputSchemaClass as any)?._zodSchema;
  }

  /**
   * Get step output schema
   */
  private getStepOutputSchema(step: PipelineStep): ZodType<any> | undefined {
    if (step instanceof AtomicAgent) {
      return (step.outputSchema as any)?._zodSchema;
    }
    return (step.outputSchemaClass as any)?._zodSchema;
  }

  /**
   * Get step input schema name
   */
  private getStepInputSchemaName(step: PipelineStep): string {
    if (step instanceof AtomicAgent) {
      return step.inputSchema?.name || 'UnknownInputSchema';
    }
    return step.inputSchemaClass?.name || 'UnknownInputSchema';
  }

  /**
   * Get step output schema name
   */
  private getStepOutputSchemaName(step: PipelineStep): string {
    if (step instanceof AtomicAgent) {
      return step.outputSchema?.name || 'UnknownOutputSchema';
    }
    return step.outputSchemaClass?.name || 'UnknownOutputSchema';
  }
}

/**
 * Create a pipeline with fluent API
 */
export function createPipeline<TInput extends BaseIOSchema, TOutput extends BaseIOSchema>(
  inputSchemaClass: new (...args: any[]) => TInput,
  outputSchemaClass: new (...args: any[]) => TOutput
): Pipeline<TInput, TOutput> {
  return new Pipeline(inputSchemaClass, outputSchemaClass);
}
