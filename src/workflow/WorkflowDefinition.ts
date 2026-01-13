import { 
  WorkflowDefinition, 
  WorkflowStep, 
  TriggerConfig,
  ErrorHandlingConfig,
  RetryPolicy 
} from '../types/workflow';
import { ValidationError, ErrorCodes } from '../types/error';

export class WorkflowDefinitionBuilder {
  private definition: Partial<WorkflowDefinition> = {};

  constructor(id: string, name: string, version: string) {
    this.definition.id = id;
    this.definition.name = name;
    this.definition.version = version;
    this.definition.steps = [];
  }

  trigger(config: TriggerConfig): this {
    this.definition.trigger = config;
    return this;
  }

  step(step: WorkflowStep): this {
    this.definition.steps!.push(step);
    return this;
  }

  steps(steps: WorkflowStep[]): this {
    this.definition.steps = steps;
    return this;
  }

  errorHandling(config: ErrorHandlingConfig): this {
    this.definition.errorHandling = config;
    return this;
  }

  retryPolicy(policy: RetryPolicy): this {
    this.definition.retryPolicy = policy;
    return this;
  }

  build(): WorkflowDefinition {
    WorkflowValidator.validate(this.definition as WorkflowDefinition);
    return this.definition as WorkflowDefinition;
  }
}

export class WorkflowValidator {

  static validate(definition: WorkflowDefinition): void {
    this.validateRequiredFields(definition);
    this.validateTrigger(definition.trigger);
    this.validateSteps(definition.steps);
    this.validateDAG(definition.steps);
    
    if (definition.retryPolicy) {
      this.validateRetryPolicy(definition.retryPolicy);
    }
  }

  private static validateRequiredFields(definition: WorkflowDefinition): void {
    if (!definition.id) {
      throw new ValidationError('Workflow id is required', ErrorCodes.MISSING_REQUIRED_FIELD);
    }
    if (!definition.name) {
      throw new ValidationError('Workflow name is required', ErrorCodes.MISSING_REQUIRED_FIELD);
    }
    if (!definition.version) {
      throw new ValidationError('Workflow version is required', ErrorCodes.MISSING_REQUIRED_FIELD);
    }
    if (!definition.trigger) {
      throw new ValidationError('Workflow trigger is required', ErrorCodes.MISSING_REQUIRED_FIELD);
    }
    if (!definition.steps || definition.steps.length === 0) {
      throw new ValidationError('Workflow must have at least one step', ErrorCodes.INVALID_INPUT);
    }
  }

  private static validateTrigger(trigger: TriggerConfig): void {
    const validTypes = ['webhook', 'cron', 'polling', 'manual'];
    if (!validTypes.includes(trigger.type)) {
      throw new ValidationError(
        `Invalid trigger type: ${trigger.type}. Must be one of: ${validTypes.join(', ')}`,
        ErrorCodes.INVALID_FORMAT
      );
    }
  }

  private static validateSteps(steps: WorkflowStep[]): void {
    const stepIds = new Set<string>();
    
    for (const step of steps) {
      // Check for duplicate step IDs
      if (stepIds.has(step.id)) {
        throw new ValidationError(
          `Duplicate step id: ${step.id}`,
          ErrorCodes.INVALID_INPUT
        );
      }
      stepIds.add(step.id);

      // Validate step type
      const validTypes = ['tool', 'agent', 'condition', 'loop', 'parallel', 'payment'];
      if (!validTypes.includes(step.type)) {
        throw new ValidationError(
          `Invalid step type: ${step.type}. Must be one of: ${validTypes.join(', ')}`,
          ErrorCodes.INVALID_FORMAT
        );
      }

      // Validate dependencies reference existing steps
      if (step.dependencies) {
        for (const dep of step.dependencies) {
          if (!stepIds.has(dep)) {
            // Dependency might be defined later, we'll check in DAG validation
          }
        }
      }
    }
  }

  static validateDAG(steps: WorkflowStep[]): void {
    const stepMap = new Map<string, WorkflowStep>();
    for (const step of steps) {
      stepMap.set(step.id, step);
    }

    // Check all dependencies exist
    for (const step of steps) {
      if (step.dependencies) {
        for (const dep of step.dependencies) {
          if (!stepMap.has(dep)) {
            throw new ValidationError(
              `Step ${step.id} depends on non-existent step: ${dep}`,
              ErrorCodes.INVALID_INPUT
            );
          }
        }
      }
    }

    // Detect cycles using DFS
    const visited = new Set<string>();
    const recursionStack = new Set<string>();

    const hasCycle = (stepId: string): boolean => {
      if (recursionStack.has(stepId)) return true;
      if (visited.has(stepId)) return false;

      visited.add(stepId);
      recursionStack.add(stepId);

      const step = stepMap.get(stepId);
      if (step?.dependencies) {
        for (const dep of step.dependencies) {
          if (hasCycle(dep)) return true;
        }
      }

      recursionStack.delete(stepId);
      return false;
    };

    for (const step of steps) {
      if (hasCycle(step.id)) {
        throw new ValidationError(
          'Workflow contains circular dependencies',
          ErrorCodes.CIRCULAR_DEPENDENCY
        );
      }
    }
  }

  private static validateRetryPolicy(policy: RetryPolicy): void {
    if (policy.maxAttempts < 1) {
      throw new ValidationError(
        'Retry policy maxAttempts must be at least 1',
        ErrorCodes.INVALID_INPUT
      );
    }
    if (policy.baseDelay < 0) {
      throw new ValidationError(
        'Retry policy baseDelay must be non-negative',
        ErrorCodes.INVALID_INPUT
      );
    }
    if (policy.maxDelay < policy.baseDelay) {
      throw new ValidationError(
        'Retry policy maxDelay must be >= baseDelay',
        ErrorCodes.INVALID_INPUT
      );
    }
    const validStrategies = ['linear', 'exponential', 'fixed'];
    if (!validStrategies.includes(policy.backoffStrategy)) {
      throw new ValidationError(
        `Invalid backoff strategy: ${policy.backoffStrategy}`,
        ErrorCodes.INVALID_FORMAT
      );
    }
  }

  static getTopologicalOrder(steps: WorkflowStep[]): string[] {
    const stepMap = new Map<string, WorkflowStep>();
    const inDegree = new Map<string, number>();
    const adjacency = new Map<string, string[]>();

    // Initialize
    for (const step of steps) {
      stepMap.set(step.id, step);
      inDegree.set(step.id, 0);
      adjacency.set(step.id, []);
    }

    // Build adjacency list and calculate in-degrees
    for (const step of steps) {
      if (step.dependencies) {
        for (const dep of step.dependencies) {
          adjacency.get(dep)!.push(step.id);
          inDegree.set(step.id, inDegree.get(step.id)! + 1);
        }
      }
    }

    // Kahn's algorithm
    const queue: string[] = [];
    const result: string[] = [];

    // Start with nodes that have no dependencies
    for (const [stepId, degree] of inDegree) {
      if (degree === 0) {
        queue.push(stepId);
      }
    }

    while (queue.length > 0) {
      const current = queue.shift()!;
      result.push(current);

      for (const neighbor of adjacency.get(current)!) {
        inDegree.set(neighbor, inDegree.get(neighbor)! - 1);
        if (inDegree.get(neighbor) === 0) {
          queue.push(neighbor);
        }
      }
    }

    return result;
  }

  static getParallelGroups(steps: WorkflowStep[]): string[][] {
    const stepMap = new Map<string, WorkflowStep>();
    const levels = new Map<string, number>();

    for (const step of steps) {
      stepMap.set(step.id, step);
    }

    // Calculate level for each step
    const getLevel = (stepId: string, visited: Set<string> = new Set()): number => {
      if (levels.has(stepId)) return levels.get(stepId)!;
      if (visited.has(stepId)) return 0; // Cycle detected, handled elsewhere

      visited.add(stepId);
      const step = stepMap.get(stepId)!;
      
      if (!step.dependencies || step.dependencies.length === 0) {
        levels.set(stepId, 0);
        return 0;
      }

      const maxDepLevel = Math.max(
        ...step.dependencies.map(dep => getLevel(dep, visited))
      );
      const level = maxDepLevel + 1;
      levels.set(stepId, level);
      return level;
    };

    for (const step of steps) {
      getLevel(step.id);
    }

    // Group by level
    const groups = new Map<number, string[]>();
    for (const [stepId, level] of levels) {
      if (!groups.has(level)) {
        groups.set(level, []);
      }
      groups.get(level)!.push(stepId);
    }

    // Return sorted by level
    return Array.from(groups.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([_, stepIds]) => stepIds);
  }
}

export function workflow(config: {
  id: string;
  name: string;
  version: string;
  trigger: TriggerConfig;
  steps: WorkflowStep[];
  errorHandling?: ErrorHandlingConfig;
  retryPolicy?: RetryPolicy;
}): WorkflowDefinition {
  const definition: WorkflowDefinition = {
    id: config.id,
    name: config.name,
    version: config.version,
    trigger: config.trigger,
    steps: config.steps,
    errorHandling: config.errorHandling,
    retryPolicy: config.retryPolicy,
  };
  
  WorkflowValidator.validate(definition);
  return definition;
}
