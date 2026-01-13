/**
 * Workflow Manager
 * Manages workflow registration, execution, and lifecycle
 */

import { EventEmitter } from 'events';
import { v4 as uuidv4 } from 'uuid';
import { 
  WorkflowDefinition, 
  WorkflowExecution, 
  WorkflowStep,
  ExecutionStatus,
  StepExecution 
} from '../types/workflow';
import { Logger, MetricsCollector } from '../types/tool';
import { ValidationError, ExecutionError } from '../types/error';
import { ToolManager } from '../tool/ToolManager';

export interface WorkflowExecutionContext {
  variables: Record<string, unknown>;
  metadata: Record<string, unknown>;
  traceId: string;
  parentExecutionId?: string;
}

export class WorkflowManager extends EventEmitter {
  private workflows = new Map<string, WorkflowDefinition>();
  private executions = new Map<string, WorkflowExecution>();
  private activeExecutions = new Set<string>();
  
  private toolManager: ToolManager;
  private logger: Logger;
  private metrics: MetricsCollector;
  private maxConcurrentExecutions: number;

  constructor(
    toolManager: ToolManager, 
    logger: Logger, 
    metrics: MetricsCollector,
    maxConcurrentExecutions = 10
  ) {
    super();
    this.toolManager = toolManager;
    this.logger = logger;
    this.metrics = metrics;
    this.maxConcurrentExecutions = maxConcurrentExecutions;
  }

  /**
   * Register a workflow definition
   */
  async registerWorkflow(definition: WorkflowDefinition): Promise<void> {
    try {
      // Validate workflow definition
      this.validateWorkflowDefinition(definition);

      // Store workflow
      this.workflows.set(definition.id, definition);

      this.logger.info('Workflow registered', { 
        workflowId: definition.id,
        name: definition.name,
        version: definition.version,
        stepCount: definition.steps.length
      });
      
      this.metrics.increment('workflows.registered', {
        workflow_id: definition.id,
        version: definition.version
      });
      
      this.emit('workflow:registered', definition);
    } catch (error) {
      this.logger.error('Failed to register workflow', error as Error, {
        workflowId: definition.id
      });
      this.metrics.increment('workflows.registration_failures');
      throw error;
    }
  }

  /**
   * Execute a workflow
   */
  async executeWorkflow(
    workflowId: string, 
    input?: unknown,
    context?: Partial<WorkflowExecutionContext>
  ): Promise<WorkflowExecution> {
    // Check concurrent execution limit
    if (this.activeExecutions.size >= this.maxConcurrentExecutions) {
      throw new ExecutionError('Maximum concurrent executions reached');
    }

    const workflow = this.workflows.get(workflowId);
    if (!workflow) {
      throw new ValidationError(`Workflow not found: ${workflowId}`);
    }

    const executionId = uuidv4();
    const execution: WorkflowExecution = {
      id: executionId,
      workflowId,
      status: 'pending',
      input,
      startedAt: new Date(),
      steps: [],
      context: {
        variables: {},
        metadata: {},
        traceId: uuidv4(),
        ...context,
      },
    };

    try {
      // Store execution
      this.executions.set(executionId, execution);
      this.activeExecutions.add(executionId);

      this.logger.info('Starting workflow execution', {
        workflowId,
        executionId,
        traceId: execution.context.traceId,
      });

      this.metrics.increment('workflows.executions_started', {
        workflow_id: workflowId
      });
      this.emit('execution:started', execution);

      // Update status to running
      execution.status = 'running';
      this.executions.set(executionId, execution);

      // Execute workflow steps
      await this.executeWorkflowSteps(workflow, execution);

      // Mark as completed
      execution.status = 'completed';
      execution.completedAt = new Date();
      execution.duration = execution.completedAt.getTime() - execution.startedAt.getTime();
      
      this.executions.set(executionId, execution);
      this.activeExecutions.delete(executionId);

      this.logger.info('Workflow execution completed', {
        executionId,
        duration: execution.duration
      });
      
      this.metrics.increment('workflows.executions_completed', {
        workflow_id: workflowId
      });
      this.metrics.timing('workflows.execution_duration', execution.duration, {
        workflow_id: workflowId
      });
      
      this.emit('execution:completed', execution);

      return execution;

    } catch (error) {
      // Mark as failed
      execution.status = 'failed';
      execution.error = (error as Error).message;
      execution.completedAt = new Date();
      execution.duration = execution.completedAt.getTime() - execution.startedAt.getTime();
      
      this.executions.set(executionId, execution);
      this.activeExecutions.delete(executionId);

      this.logger.error('Workflow execution failed', error as Error, {
        executionId,
        workflowId
      });
      
      this.metrics.increment('workflows.executions_failed', {
        workflow_id: workflowId,
        error_type: (error as Error).name
      });
      
      this.emit('execution:failed', execution);

      throw error;
    }
  }

  /**
   * Get workflow execution by ID
   */
  getExecution(executionId: string): WorkflowExecution | undefined {
    return this.executions.get(executionId);
  }

  /**
   * List all executions for a workflow
   */
  getWorkflowExecutions(workflowId: string): WorkflowExecution[] {
    return Array.from(this.executions.values())
      .filter(execution => execution.workflowId === workflowId);
  }

  /**
   * Cancel a running execution
   */
  async cancelExecution(executionId: string): Promise<boolean> {
    const execution = this.executions.get(executionId);
    if (!execution || execution.status !== 'running') {
      return false;
    }

    execution.status = 'cancelled';
    execution.completedAt = new Date();
    execution.duration = execution.completedAt.getTime() - execution.startedAt.getTime();
    
    this.executions.set(executionId, execution);
    this.activeExecutions.delete(executionId);

    this.logger.info('Workflow execution cancelled', { executionId });
    this.metrics.increment('workflows.executions_cancelled');
    this.emit('execution:cancelled', execution);

    return true;
  }

  /**
   * Get workflow statistics
   */
  getWorkflowStats(workflowId: string): {
    totalExecutions: number;
    completedExecutions: number;
    failedExecutions: number;
    averageDuration: number;
  } {
    const executions = this.getWorkflowExecutions(workflowId);
    const completed = executions.filter(e => e.status === 'completed');
    const failed = executions.filter(e => e.status === 'failed');
    
    const totalDuration = completed.reduce((sum, e) => sum + (e.duration || 0), 0);
    const averageDuration = completed.length > 0 ? totalDuration / completed.length : 0;

    return {
      totalExecutions: executions.length,
      completedExecutions: completed.length,
      failedExecutions: failed.length,
      averageDuration,
    };
  }

  /**
   * Execute workflow steps
   */
  private async executeWorkflowSteps(
    workflow: WorkflowDefinition, 
    execution: WorkflowExecution
  ): Promise<void> {
    const stepMap = new Map(workflow.steps.map(step => [step.id, step]));
    const executedSteps = new Set<string>();
    const stepResults = new Map<string, unknown>();

    // Build dependency graph
    const dependencyGraph = this.buildDependencyGraph(workflow.steps);
    
    // Execute steps in topological order
    const executionOrder = this.topologicalSort(dependencyGraph);
    
    for (const stepId of executionOrder) {
      const step = stepMap.get(stepId);
      if (!step) continue;

      // Check if all dependencies are satisfied
      const dependencies = step.dependencies || [];
      const unsatisfiedDeps = dependencies.filter(dep => !executedSteps.has(dep));
      
      if (unsatisfiedDeps.length > 0) {
        throw new ExecutionError(`Step ${stepId} has unsatisfied dependencies: ${unsatisfiedDeps.join(', ')}`);
      }

      // Execute step
      const stepExecution = await this.executeStep(step, execution, stepResults);
      execution.steps.push(stepExecution);
      
      if (stepExecution.status === 'failed') {
        throw new ExecutionError(`Step ${stepId} failed: ${stepExecution.error}`);
      }

      executedSteps.add(stepId);
      stepResults.set(stepId, stepExecution.output);

      // Update execution context with step results
      execution.context.variables[`step_${stepId}`] = stepExecution.output;
    }
  }

  /**
   * Execute a single workflow step
   */
  private async executeStep(
    step: WorkflowStep,
    execution: WorkflowExecution,
    stepResults: Map<string, unknown>
  ): Promise<StepExecution> {
    const stepExecution: StepExecution = {
      id: uuidv4(),
      stepId: step.id,
      status: 'running',
      startedAt: new Date(),
      retryCount: 0,
      duration: 0,
    };

    try {
      this.logger.debug('Executing workflow step', {
        stepId: step.id,
        type: step.type,
        executionId: execution.id
      });

      let result: unknown;

      switch (step.type) {
        case 'tool':
          result = await this.executeToolStep(step, execution, stepResults);
          break;
        case 'condition':
          result = await this.executeConditionStep(step, execution, stepResults);
          break;
        case 'loop':
          result = await this.executeLoopStep(step, execution, stepResults);
          break;
        case 'parallel':
          result = await this.executeParallelStep(step, execution, stepResults);
          break;
        default:
          throw new ExecutionError(`Unknown step type: ${(step as any).type}`);
      }

      stepExecution.status = 'completed';
      stepExecution.output = result;
      stepExecution.completedAt = new Date();
      stepExecution.duration = stepExecution.completedAt.getTime() - stepExecution.startedAt.getTime();

      this.logger.debug('Workflow step completed', {
        stepId: step.id,
        duration: stepExecution.duration
      });

      return stepExecution;

    } catch (error) {
      stepExecution.status = 'failed';
      stepExecution.error = (error as Error).message;
      stepExecution.completedAt = new Date();
      stepExecution.duration = stepExecution.completedAt.getTime() - stepExecution.startedAt.getTime();

      this.logger.error('Workflow step failed', error as Error, {
        stepId: step.id,
        executionId: execution.id
      });

      return stepExecution;
    }
  }

  /**
   * Execute a tool step
   */
  private async executeToolStep(
    step: WorkflowStep,
    execution: WorkflowExecution,
    stepResults: Map<string, unknown>
  ): Promise<unknown> {
    const toolName = step.config.toolName as string;
    if (!toolName) {
      throw new ValidationError('Tool step must specify toolName');
    }

    // Resolve step configuration with context variables
    const resolvedConfig = this.resolveStepConfig(step.config, execution.context, stepResults);

    // Execute tool
    const tool = await this.toolManager.getTool(toolName);
    if (!tool) {
      throw new ValidationError(`Tool not found: ${toolName}`);
    }

    return await this.toolManager.executeTool(toolName, resolvedConfig);
  }

  /**
   * Execute a condition step
   */
  private async executeConditionStep(
    step: WorkflowStep,
    execution: WorkflowExecution,
    stepResults: Map<string, unknown>
  ): Promise<unknown> {
    const condition = step.config.condition as string;
    const thenValue = step.config.then;
    const elseValue = step.config.else;

    // Evaluate condition (simple implementation)
    const conditionResult = this.evaluateCondition(condition, execution.context, stepResults);

    return conditionResult ? thenValue : elseValue;
  }

  /**
   * Execute a loop step
   */
  private async executeLoopStep(
    step: WorkflowStep,
    execution: WorkflowExecution,
    stepResults: Map<string, unknown>
  ): Promise<unknown> {
    const items = step.config.items as unknown[];
    const subSteps = step.config.steps as WorkflowStep[];
    const results: unknown[] = [];

    for (const item of items) {
      // Create sub-execution context
      const subContext = {
        ...execution.context,
        variables: {
          ...execution.context.variables,
          item,
        },
      };

      // Execute sub-steps
      for (const subStep of subSteps) {
        const subStepExecution = await this.executeStep(subStep, 
          { ...execution, context: subContext }, 
          stepResults
        );
        results.push(subStepExecution.output);
      }
    }

    return results;
  }

  /**
   * Execute a parallel step
   */
  private async executeParallelStep(
    step: WorkflowStep,
    execution: WorkflowExecution,
    stepResults: Map<string, unknown>
  ): Promise<unknown> {
    const subSteps = step.config.steps as WorkflowStep[];
    
    // Execute all sub-steps in parallel
    const promises = subSteps.map(subStep => 
      this.executeStep(subStep, execution, stepResults)
    );

    const results = await Promise.all(promises);
    return results.map(result => result.output);
  }

  /**
   * Resolve step configuration with context variables
   */
  private resolveStepConfig(
    config: Record<string, unknown>,
    context: WorkflowExecutionContext,
    stepResults: Map<string, unknown>
  ): Record<string, unknown> {
    const resolved: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(config)) {
      if (typeof value === 'string' && value.includes('{{')) {
        // Simple template resolution
        resolved[key] = this.resolveTemplate(value, context, stepResults);
      } else if (typeof value === 'object' && value !== null) {
        resolved[key] = this.resolveStepConfig(
          value as Record<string, unknown>, 
          context, 
          stepResults
        );
      } else {
        resolved[key] = value;
      }
    }

    return resolved;
  }

  /**
   * Resolve template string with context variables
   */
  private resolveTemplate(
    template: string,
    context: WorkflowExecutionContext,
    stepResults: Map<string, unknown>
  ): string {
    return template.replace(/\{\{([^}]+)\}\}/g, (match, path) => {
      const trimmedPath = path.trim();
      
      // Check context variables first
      if (trimmedPath in context.variables) {
        return String(context.variables[trimmedPath]);
      }

      // Check step results
      if (stepResults.has(trimmedPath)) {
        return String(stepResults.get(trimmedPath));
      }

      // Check nested paths (simple dot notation)
      const parts = trimmedPath.split('.');
      let current: any = context.variables;
      
      for (const part of parts) {
        if (current && typeof current === 'object' && part in current) {
          current = current[part];
        } else {
          return match; // Return original if not found
        }
      }

      return String(current);
    });
  }

  /**
   * Evaluate simple conditions
   */
  private evaluateCondition(
    condition: string,
    context: WorkflowExecutionContext,
    stepResults: Map<string, unknown>
  ): boolean {
    // Simple condition evaluation (in production, use a proper expression parser)
    const resolved = this.resolveTemplate(condition, context, stepResults);
    
    // Basic boolean evaluation
    if (resolved === 'true') return true;
    if (resolved === 'false') return false;
    
    // Numeric comparisons
    const numericMatch = resolved.match(/^(\d+(?:\.\d+)?)\s*(==|!=|<|>|<=|>=)\s*(\d+(?:\.\d+)?)$/);
    if (numericMatch) {
      const [, left, operator, right] = numericMatch;
      const leftNum = parseFloat(left);
      const rightNum = parseFloat(right);
      
      switch (operator) {
        case '==': return leftNum === rightNum;
        case '!=': return leftNum !== rightNum;
        case '<': return leftNum < rightNum;
        case '>': return leftNum > rightNum;
        case '<=': return leftNum <= rightNum;
        case '>=': return leftNum >= rightNum;
      }
    }

    return Boolean(resolved);
  }

  /**
   * Build dependency graph from workflow steps
   */
  private buildDependencyGraph(steps: WorkflowStep[]): Map<string, string[]> {
    const graph = new Map<string, string[]>();
    
    for (const step of steps) {
      graph.set(step.id, step.dependencies || []);
    }
    
    return graph;
  }

  /**
   * Topological sort for step execution order
   */
  private topologicalSort(graph: Map<string, string[]>): string[] {
    const visited = new Set<string>();
    const temp = new Set<string>();
    const result: string[] = [];

    const visit = (node: string): void => {
      if (temp.has(node)) {
        throw new ValidationError('Circular dependency detected in workflow');
      }
      
      if (!visited.has(node)) {
        temp.add(node);
        
        const dependencies = graph.get(node) || [];
        for (const dep of dependencies) {
          visit(dep);
        }
        
        temp.delete(node);
        visited.add(node);
        result.unshift(node);
      }
    };

    for (const node of graph.keys()) {
      if (!visited.has(node)) {
        visit(node);
      }
    }

    return result;
  }

  /**
   * Validate workflow definition
   */
  private validateWorkflowDefinition(definition: WorkflowDefinition): void {
    if (!definition.id || !definition.name || !definition.version) {
      throw new ValidationError('Workflow must have id, name, and version');
    }

    if (!definition.steps || definition.steps.length === 0) {
      throw new ValidationError('Workflow must have at least one step');
    }

    // Validate step IDs are unique
    const stepIds = new Set<string>();
    for (const step of definition.steps) {
      if (stepIds.has(step.id)) {
        throw new ValidationError(`Duplicate step ID: ${step.id}`);
      }
      stepIds.add(step.id);
    }

    // Validate dependencies exist
    for (const step of definition.steps) {
      if (step.dependencies) {
        for (const dep of step.dependencies) {
          if (!stepIds.has(dep)) {
            throw new ValidationError(`Step ${step.id} depends on non-existent step: ${dep}`);
          }
        }
      }
    }

    // Validate no circular dependencies
    const graph = this.buildDependencyGraph(definition.steps);
    try {
      this.topologicalSort(graph);
    } catch (error) {
      throw new ValidationError('Workflow contains circular dependencies');
    }
  }
}