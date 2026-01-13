import { v4 as uuidv4 } from 'uuid';
import {
  WorkflowExecution,
  StepExecution,
  ExecutionContext,
  ExecutionStatus,
} from '../types/workflow';
import { Logger } from '../types/tool';

export interface StateStore {
  save(key: string, data: unknown): Promise<void>;
  load(key: string): Promise<unknown | null>;
  delete(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
}

export interface CheckpointData {
  executionId: string;
  workflowId: string;
  status: ExecutionStatus;
  input?: unknown;
  context: ExecutionContext;
  completedSteps: string[];
  stepResults: Record<string, unknown>;
  checkpointedAt: Date;
  version: number;
}

export class InMemoryStateStore implements StateStore {
  private store: Map<string, unknown> = new Map();

  async save(key: string, data: unknown): Promise<void> {
    this.store.set(key, JSON.parse(JSON.stringify(data)));
  }

  async load(key: string): Promise<unknown | null> {
    const data = this.store.get(key);
    return data ? JSON.parse(JSON.stringify(data)) : null;
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async list(prefix: string): Promise<string[]> {
    return Array.from(this.store.keys()).filter(k => k.startsWith(prefix));
  }

  clear(): void {
    this.store.clear();
  }
}

export class StateManager {
  private store: StateStore;
  private logger: Logger;
  private checkpointInterval: number;

  constructor(store: StateStore, logger: Logger, checkpointInterval: number = 5000) {
    this.store = store;
    this.logger = logger;
    this.checkpointInterval = checkpointInterval;
  }

  async checkpoint(execution: WorkflowExecution): Promise<void> {
    const checkpointData: CheckpointData = {
      executionId: execution.id,
      workflowId: execution.workflowId,
      status: execution.status,
      input: execution.input,
      context: execution.context,
      completedSteps: execution.steps
        .filter(s => s.status === 'completed')
        .map(s => s.stepId),
      stepResults: this.extractStepResults(execution),
      checkpointedAt: new Date(),
      version: 1,
    };

    const key = this.getCheckpointKey(execution.id);
    await this.store.save(key, checkpointData);
    this.logger.debug(`Checkpoint saved for execution: ${execution.id}`);
  }

  async loadCheckpoint(executionId: string): Promise<CheckpointData | null> {
    const key = this.getCheckpointKey(executionId);
    const data = await this.store.load(key);
    
    if (!data) {
      return null;
    }

    return data as CheckpointData;
  }

  async restoreExecution(checkpoint: CheckpointData): Promise<WorkflowExecution> {
    const execution: WorkflowExecution = {
      id: checkpoint.executionId,
      workflowId: checkpoint.workflowId,
      status: 'running', // Resume as running
      input: checkpoint.input,
      startedAt: new Date(),
      steps: [],
      context: checkpoint.context,
    };

    // Restore step results to context
    for (const [stepId, result] of Object.entries(checkpoint.stepResults)) {
      execution.context.variables[`$steps.${stepId}`] = result;
    }

    // Create step execution records for completed steps
    for (const stepId of checkpoint.completedSteps) {
      execution.steps.push({
        id: uuidv4(),
        stepId,
        status: 'completed',
        output: checkpoint.stepResults[stepId],
        startedAt: new Date(),
        completedAt: new Date(),
        retryCount: 0,
        duration: 0,
      });
    }

    this.logger.info(`Restored execution from checkpoint: ${checkpoint.executionId}`);
    return execution;
  }

  async deleteCheckpoint(executionId: string): Promise<void> {
    const key = this.getCheckpointKey(executionId);
    await this.store.delete(key);
    this.logger.debug(`Checkpoint deleted for execution: ${executionId}`);
  }

  async listPendingCheckpoints(): Promise<CheckpointData[]> {
    const keys = await this.store.list('checkpoint:');
    const checkpoints: CheckpointData[] = [];

    for (const key of keys) {
      const data = await this.store.load(key);
      if (data) {
        const checkpoint = data as CheckpointData;
        if (checkpoint.status === 'running' || checkpoint.status === 'pending') {
          checkpoints.push(checkpoint);
        }
      }
    }

    return checkpoints;
  }

  getStepsToExecute(checkpoint: CheckpointData, allStepIds: string[]): string[] {
    const completedSet = new Set(checkpoint.completedSteps);
    return allStepIds.filter(id => !completedSet.has(id));
  }

  private getCheckpointKey(executionId: string): string {
    return `checkpoint:${executionId}`;
  }

  private extractStepResults(execution: WorkflowExecution): Record<string, unknown> {
    const results: Record<string, unknown> = {};
    
    for (const step of execution.steps) {
      if (step.status === 'completed' && step.output !== undefined) {
        results[step.stepId] = step.output;
      }
    }

    return results;
  }
}

export class IdempotencyManager {
  private store: StateStore;
  private logger: Logger;
  private ttlMs: number;

  constructor(store: StateStore, logger: Logger, ttlMs: number = 24 * 60 * 60 * 1000) {
    this.store = store;
    this.logger = logger;
    this.ttlMs = ttlMs;
  }

  generateKey(workflowId: string, input: unknown): string {
    const inputHash = this.hashInput(input);
    return `idempotency:${workflowId}:${inputHash}`;
  }

  async checkIdempotency(key: string): Promise<{ exists: boolean; executionId?: string; result?: unknown }> {
    const data = await this.store.load(key);
    
    if (!data) {
      return { exists: false };
    }

    const record = data as IdempotencyRecord;
    
    // Check if expired
    if (Date.now() - new Date(record.createdAt).getTime() > this.ttlMs) {
      await this.store.delete(key);
      return { exists: false };
    }

    return {
      exists: true,
      executionId: record.executionId,
      result: record.result,
    };
  }

  async recordExecution(key: string, executionId: string, result?: unknown): Promise<void> {
    const record: IdempotencyRecord = {
      executionId,
      result,
      createdAt: new Date().toISOString(),
    };

    await this.store.save(key, record);
    this.logger.debug(`Idempotency key recorded: ${key}`);
  }

  async updateResult(key: string, result: unknown): Promise<void> {
    const data = await this.store.load(key);
    
    if (data) {
      const record = data as IdempotencyRecord;
      record.result = result;
      await this.store.save(key, record);
    }
  }

  private hashInput(input: unknown): string {
    // Simple hash for idempotency - in production use crypto
    const str = JSON.stringify(input);
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(36);
  }
}

interface IdempotencyRecord {
  executionId: string;
  result?: unknown;
  createdAt: string;
}
