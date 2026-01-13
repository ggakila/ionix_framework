import { v4 as uuidv4 } from 'uuid';
import { EventEmitter } from 'events';
import {
  WorkflowDefinition,
  WorkflowStep,
  WorkflowExecution,
  StepExecution,
  ExecutionContext,
  RetryPolicy,
} from '../types/workflow';
import { ToolContext, ToolResult, Logger, MetricsCollector } from '../types/tool';
import { ExecutionError, ValidationError, ErrorCodes } from '../types/error';
import { WorkflowValidator } from './WorkflowDefinition';

export interface ExecutorDependencies {
  logger: Logger;
  metrics: MetricsCollector;
  toolExecutor: (toolName: string, input: unknown, context: ToolContext) => Promise<ToolResult>;
  agentExecutor?: (agentConfig: any, goal: string, context: any) => Promise<any>;
  credentialResolver?: (scope: string) => Promise<Record<string, unknown>>;
}

export class WorkflowExecutor extends EventEmitter {
  private logger: Logger;
  private metrics: MetricsCollector;
  private toolExecutor: ExecutorDependencies['toolExecutor'];
  private agentExecutor?: ExecutorDependencies['agentExecutor'];
  private credentialResolver?: ExecutorDependencies['credentialResolver'];
  private activeExecutions: Map<string, WorkflowExecution> = new Map();

  constructor(deps: ExecutorDependencies) {
    super();
    this.logger = deps.logger;
    this.metrics = deps.metrics;
    this.toolExecutor = deps.toolExecutor;
    this.agentExecutor = deps.agentExecutor;
    this.credentialResolver = deps.credentialResolver;
  }

  async execute(
    workflow: WorkflowDefinition,
    input?: unknown,
    parentContext?: Partial<ExecutionContext>
  ): Promise<WorkflowExecution> {
    const executionId = uuidv4();
    const traceId = parentContext?.traceId || uuidv4();

    const execution: WorkflowExecution = {
      id: executionId,
      workflowId: workflow.id,
      status: 'pending',
      input,
      startedAt: new Date(),
      steps: [],
      context: {
        variables: { ...parentContext?.variables },
        metadata: { ...parentContext?.metadata },
        traceId,
      },
    };

    this.activeExecutions.set(executionId, execution);
    this.emit('execution:started', execution);
    this.logger.info(`Starting workflow execution: ${executionId}`, { workflowId: workflow.id, traceId });
    this.metrics.increment('workflow.executions.started');

    try {
      execution.status = 'running';
      execution.context.variables['$input'] = input;

      const parallelGroups = WorkflowValidator.getParallelGroups(workflow.steps);
      const stepMap = new Map(workflow.steps.map(s => [s.id, s]));

      for (const group of parallelGroups) {
        const groupSteps = group.map(id => stepMap.get(id)!);
        
        const results = await Promise.allSettled(
          groupSteps.map(step => this.executeStep(step, workflow, execution))
        );

        for (let i = 0; i < results.length; i++) {
          const result = results[i];
          if (result.status === 'rejected') {
            const step = groupSteps[i];
            const error = result.reason as Error;
            
            if (workflow.errorHandling?.continueOnError) {
              this.logger.warn(`Step ${step.id} failed but continuing`, { error: error.message });
            } else {
              throw error;
            }
          }
        }
      }

      execution.status = 'completed';
      execution.completedAt = new Date();
      execution.output = execution.context.variables['$output'];

      this.emit('execution:completed', execution);
      this.logger.info(`Workflow execution completed: ${executionId}`);
      this.metrics.increment('workflow.executions.completed');

    } catch (error) {
      execution.status = 'failed';
      execution.error = (error as Error).message;
      execution.completedAt = new Date();

      this.emit('execution:failed', execution);
      this.logger.error(`Workflow execution failed: ${executionId}`, error as Error);
      this.metrics.increment('workflow.executions.failed');

      throw error;
    } finally {
      this.activeExecutions.delete(executionId);
    }

    return execution;
  }

  private async executeStep(
    step: WorkflowStep,
    workflow: WorkflowDefinition,
    execution: WorkflowExecution
  ): Promise<StepExecution> {
    const stepExecution: StepExecution = {
      id: uuidv4(),
      stepId: step.id,
      status: 'pending',
      startedAt: new Date(),
      retryCount: 0,
      duration: 0,
    };

    execution.steps.push(stepExecution);
    this.emit('step:started', { execution, step: stepExecution });
    this.logger.debug(`Starting step: ${step.id}`, { executionId: execution.id });

    const retryPolicy = step.retryPolicy || workflow.retryPolicy || {
      maxAttempts: 1,
      backoffStrategy: 'exponential' as const,
      baseDelay: 1000,
      maxDelay: 30000,
    };

    try {
      stepExecution.status = 'running';
      const stepInput = this.resolveStepInput(step, execution.context);
      stepExecution.input = stepInput;

      const result = await this.executeWithRetry(
        () => this.executeStepByType(step, stepInput, execution),
        retryPolicy,
        stepExecution
      );

      execution.context.variables[`$steps.${step.id}`] = result;
      if (step.outputVariable) {
        execution.context.variables[step.outputVariable] = result;
      }

      stepExecution.output = result;
      stepExecution.status = 'completed';
      stepExecution.completedAt = new Date();
      stepExecution.duration = stepExecution.completedAt.getTime() - stepExecution.startedAt.getTime();

      this.emit('step:completed', { execution, step: stepExecution });
      this.logger.debug(`Step completed: ${step.id}`, { duration: stepExecution.duration });
      this.metrics.increment('workflow.steps.completed');

    } catch (error) {
      stepExecution.status = 'failed';
      stepExecution.error = (error as Error).message;
      stepExecution.completedAt = new Date();
      stepExecution.duration = stepExecution.completedAt.getTime() - stepExecution.startedAt.getTime();

      this.emit('step:failed', { execution, step: stepExecution });
      this.logger.error(`Step failed: ${step.id}`, error as Error);
      this.metrics.increment('workflow.steps.failed');

      throw error;
    }

    return stepExecution;
  }

  private async executeStepByType(
    step: WorkflowStep,
    input: unknown,
    execution: WorkflowExecution
  ): Promise<unknown> {
    const context: ToolContext = {
      executionId: execution.id,
      workflowId: execution.workflowId,
      stepId: step.id,
      credentials: {},
      logger: this.logger,
      metrics: this.metrics,
    };

    if (this.credentialResolver && step.config.credentialScope) {
      context.credentials = await this.credentialResolver(step.config.credentialScope as string);
    }

    switch (step.type) {
      case 'tool':
        return this.executeToolStep(step, input, context);
      case 'agent':
        return this.executeAgentStep(step, input, context, execution);
      case 'condition':
        return this.executeConditionStep(step, input, execution);
      case 'loop':
        return this.executeLoopStep(step, input, execution);
      case 'parallel':
        return this.executeParallelStep(step, input, execution);
      default:
        throw new ValidationError(`Unknown step type: ${step.type}`, ErrorCodes.INVALID_FORMAT);
    }
  }

  private async executeToolStep(
    step: WorkflowStep,
    input: unknown,
    context: ToolContext
  ): Promise<unknown> {
    const toolName = step.config.toolName as string;
    if (!toolName) {
      throw new ValidationError('Tool step requires toolName in config', ErrorCodes.MISSING_REQUIRED_FIELD);
    }

    const result = await this.toolExecutor(toolName, input, context);
    
    if (!result.success) {
      throw new ExecutionError(result.error || 'Tool execution failed', ErrorCodes.STEP_FAILED, false);
    }

    return result.data;
  }

  private async executeAgentStep(
    step: WorkflowStep,
    input: unknown,
    context: ToolContext,
    execution: WorkflowExecution
  ): Promise<unknown> {
    if (!this.agentExecutor) {
      throw new ExecutionError('Agent executor not configured', ErrorCodes.MISSING_CONFIG, false);
    }

    const goal = step.config.goal as string || String(input);
    const agentConfig = step.config.agentConfig || {};

    const result = await this.agentExecutor(agentConfig, goal, {
      ...context,
      executionContext: execution.context,
    });

    if (!result.success) {
      throw new ExecutionError(result.error || 'Agent execution failed', ErrorCodes.STEP_FAILED, false);
    }

    return result.result;
  }

  private async executeConditionStep(
    step: WorkflowStep,
    input: unknown,
    execution: WorkflowExecution
  ): Promise<unknown> {
    const condition = step.config.condition as string;
    if (!condition) {
      throw new ValidationError('Condition step requires condition in config', ErrorCodes.MISSING_REQUIRED_FIELD);
    }

    const result = this.evaluateCondition(condition, execution.context, input);

    return {
      condition: result,
      branch: result ? 'then' : 'else',
      input,
    };
  }

  private async executeLoopStep(
    step: WorkflowStep,
    input: unknown,
    execution: WorkflowExecution
  ): Promise<unknown> {
    const items = step.config.items as unknown[] || (Array.isArray(input) ? input : [input]);
    const maxIterations = step.config.maxIterations as number || 1000;
    const results: unknown[] = [];

    for (let i = 0; i < Math.min(items.length, maxIterations); i++) {
      const item = items[i];
      execution.context.variables['$loop.index'] = i;
      execution.context.variables['$loop.item'] = item;
      execution.context.variables['$loop.isFirst'] = i === 0;
      execution.context.variables['$loop.isLast'] = i === items.length - 1;

      if (step.config.body) {
        const bodyResult = await this.executeStepByType(step.config.body as WorkflowStep, item, execution);
        results.push(bodyResult);
      } else {
        results.push(item);
      }
    }

    delete execution.context.variables['$loop.index'];
    delete execution.context.variables['$loop.item'];
    delete execution.context.variables['$loop.isFirst'];
    delete execution.context.variables['$loop.isLast'];

    return results;
  }

  private async executeParallelStep(
    step: WorkflowStep,
    input: unknown,
    execution: WorkflowExecution
  ): Promise<unknown> {
    const branches = step.config.branches as WorkflowStep[] || [];
    
    const results = await Promise.all(
      branches.map(branch => this.executeStepByType(branch, input, execution))
    );

    return results;
  }

  private async executeWithRetry<T>(
    fn: () => Promise<T>,
    policy: RetryPolicy,
    stepExecution: StepExecution
  ): Promise<T> {
    let lastError: Error | undefined;

    for (let attempt = 0; attempt < policy.maxAttempts; attempt++) {
      try {
        return await fn();
      } catch (error) {
        lastError = error as Error;
        stepExecution.retryCount = attempt + 1;

        if (attempt < policy.maxAttempts - 1) {
          const delay = this.calculateDelay(attempt, policy);
          this.logger.debug(`Retrying step after ${delay}ms (attempt ${attempt + 1}/${policy.maxAttempts})`);
          await this.sleep(delay);
        }
      }
    }

    throw lastError;
  }

  private calculateDelay(attempt: number, policy: RetryPolicy): number {
    let delay: number;

    switch (policy.backoffStrategy) {
      case 'fixed':
        delay = policy.baseDelay;
        break;
      case 'linear':
        delay = policy.baseDelay * (attempt + 1);
        break;
      case 'exponential':
      default:
        delay = policy.baseDelay * Math.pow(2, attempt);
        break;
    }

    return Math.min(delay, policy.maxDelay);
  }

  private resolveStepInput(step: WorkflowStep, context: ExecutionContext): unknown {
    if (step.config.input !== undefined) {
      return this.resolveValue(step.config.input, context);
    }
    return context.variables['$input'];
  }

  private resolveValue(value: unknown, context: ExecutionContext): unknown {
    if (typeof value === 'string') {
      const varMatch = value.match(/^\$\{(.+)\}$/);
      if (varMatch) {
        return this.getNestedValue(context.variables, varMatch[1]);
      }
      
      return value.replace(/\$\{([^}]+)\}/g, (_, path) => {
        const resolved = this.getNestedValue(context.variables, path);
        return resolved !== undefined ? String(resolved) : '';
      });
    }
    
    if (Array.isArray(value)) {
      return value.map(v => this.resolveValue(v, context));
    }
    
    if (value && typeof value === 'object') {
      const resolved: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) {
        resolved[k] = this.resolveValue(v, context);
      }
      return resolved;
    }
    
    return value;
  }

  private getNestedValue(obj: Record<string, unknown>, path: string): unknown {
    const parts = path.split('.');
    let current: unknown = obj;
    
    for (const part of parts) {
      if (current === null || current === undefined) return undefined;
      current = (current as Record<string, unknown>)[part];
    }
    
    return current;
  }

  private evaluateCondition(
    condition: string,
    context: ExecutionContext,
    input: unknown
  ): boolean {
    try {
      // Replace $input with the actual input value
      let expr = condition;
      const inputPattern = /\$input\b/g;
      expr = expr.replace(inputPattern, JSON.stringify(input));
      
      // Replace other context variables
      for (const [key, value] of Object.entries(context.variables)) {
        const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
        const pattern = new RegExp(String.raw`\$` + escapedKey + String.raw`\b`, 'g');
        expr = expr.replace(pattern, JSON.stringify(value));
      }

      return this.safeEvaluate(expr);
    } catch {
      this.logger.warn(`Failed to evaluate condition: ${condition}`);
      return false;
    }
  }

  private safeEvaluate(expr: string): boolean {
    const comparisons = [
      { op: '===', fn: (a: any, b: any) => a === b },
      { op: '!==', fn: (a: any, b: any) => a !== b },
      { op: '==', fn: (a: any, b: any) => a == b },
      { op: '!=', fn: (a: any, b: any) => a != b },
      { op: '>=', fn: (a: any, b: any) => a >= b },
      { op: '<=', fn: (a: any, b: any) => a <= b },
      { op: '>', fn: (a: any, b: any) => a > b },
      { op: '<', fn: (a: any, b: any) => a < b },
    ];

    for (const { op, fn } of comparisons) {
      const parts = expr.split(op);
      if (parts.length === 2) {
        const left = this.parseValue(parts[0].trim());
        const right = this.parseValue(parts[1].trim());
        return fn(left, right);
      }
    }

    if (expr.trim() === 'true') return true;
    if (expr.trim() === 'false') return false;

    return Boolean(this.parseValue(expr.trim()));
  }

  private parseValue(str: string): unknown {
    try {
      return JSON.parse(str);
    } catch {
      return str;
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async cancel(executionId: string): Promise<void> {
    const execution = this.activeExecutions.get(executionId);
    if (execution) {
      execution.status = 'cancelled';
      execution.completedAt = new Date();
      this.emit('execution:cancelled', execution);
      this.activeExecutions.delete(executionId);
    }
  }

  getActiveExecutions(): WorkflowExecution[] {
    return Array.from(this.activeExecutions.values());
  }
}
