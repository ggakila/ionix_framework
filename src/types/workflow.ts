export interface WorkflowDefinition {
  id: string;
  name: string;
  version: string;
  trigger: TriggerConfig;
  steps: WorkflowStep[];
  errorHandling?: ErrorHandlingConfig;
  retryPolicy?: RetryPolicy;
}

export interface WorkflowStep {
  id: string;
  type: 'tool' | 'agent' | 'condition' | 'loop' | 'parallel' | 'payment';
  config: StepConfig;
  dependencies?: string[];
  timeout?: number;
  retryPolicy?: RetryPolicy;
  outputVariable?: string;
}

export interface TriggerConfig {
  type: 'webhook' | 'cron' | 'polling' | 'manual';
  config: Record<string, unknown>;
}

export interface StepConfig {
  [key: string]: unknown;
}

export interface ErrorHandlingConfig {
  strategy: 'fail_fast' | 'continue' | 'retry';
  maxRetries?: number;
  retryDelay?: number;
  continueOnError?: boolean;
  fallbackValue?: unknown;
}

export interface RetryPolicy {
  maxAttempts: number;
  backoffStrategy: 'linear' | 'exponential' | 'fixed';
  baseDelay: number;
  maxDelay: number;
}

export interface WorkflowExecution {
  id: string;
  workflowId: string;
  status: ExecutionStatus;
  input?: unknown;
  output?: unknown;
  error?: string;
  startedAt: Date;
  completedAt?: Date;
  duration?: number;
  steps: StepExecution[];
  context: ExecutionContext;
}

export interface StepExecution {
  id: string;
  stepId: string;
  status: ExecutionStatus;
  input?: unknown;
  output?: unknown;
  error?: string;
  startedAt: Date;
  completedAt?: Date;
  retryCount: number;
  duration: number;
}

export type ExecutionStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface ExecutionContext {
  variables: Record<string, unknown>;
  metadata: Record<string, unknown>;
  traceId: string;
}