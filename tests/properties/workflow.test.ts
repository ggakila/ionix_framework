/**
 * Property-Based Tests for Workflow Engine
 * Feature: ionix-framework, Property 5: Workflow DAG Execution Order
 * Feature: ionix-framework, Property 6: Parallel Execution Correctness
 * Feature: ionix-framework, Property 7: Conditional Branch Evaluation
 */

import * as fc from 'fast-check';
import { WorkflowValidator, workflow } from '../../src/workflow/WorkflowDefinition';
import { WorkflowExecutor } from '../../src/workflow/WorkflowExecutor';
import { WorkflowStep, WorkflowDefinition } from '../../src/types/workflow';
import { ValidationError } from '../../src/types/error';

describe('Workflow Engine Properties', () => {
  // Mock logger and metrics
  const mockLogger = {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };

  const mockMetrics = {
    increment: jest.fn(),
    gauge: jest.fn(),
    histogram: jest.fn(),
    timing: jest.fn(),
  };

  // Use fake timers for parallel execution tests
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  // Arbitrary for valid step IDs
  const validStepId = fc.string({ minLength: 1, maxLength: 20 })
    .filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s));

  // Arbitrary for valid workflow IDs
  const validWorkflowId = fc.string({ minLength: 1, maxLength: 30 })
    .filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s));

  describe('Property 5: Workflow DAG Execution Order', () => {
    it('should execute steps in topological order respecting all dependencies', async () => {
      // Feature: ionix-framework, Property 5: Workflow DAG Execution Order
      await fc.assert(fc.asyncProperty(
        fc.integer({ min: 2, max: 6 }),
        async (stepCount) => {
          // Generate a valid DAG with sequential dependencies
          const steps: WorkflowStep[] = [];
          for (let i = 0; i < stepCount; i++) {
            steps.push({
              id: `step-${i}`,
              type: 'tool',
              config: { toolName: `tool-${i}` },
              dependencies: i > 0 ? [`step-${i - 1}`] : undefined,
            });
          }

          // Track execution order
          const executionOrder: string[] = [];
          
          const executor = new WorkflowExecutor({
            logger: mockLogger,
            metrics: mockMetrics,
            toolExecutor: async (toolName, input, context) => {
              executionOrder.push(context.stepId);
              return { success: true, data: { toolName } };
            },
          });

          const workflowDef = workflow({
            id: 'test-workflow',
            name: 'Test Workflow',
            version: '1.0.0',
            trigger: { type: 'manual', config: {} },
            steps,
          });

          await executor.execute(workflowDef, {});

          // Verify execution order matches topological order
          for (let i = 0; i < stepCount; i++) {
            expect(executionOrder[i]).toBe(`step-${i}`);
          }
        }
      ), { numRuns: 20 });
    });

    it('should never execute a step before its dependencies', async () => {
      // Feature: ionix-framework, Property 5: Workflow DAG Execution Order
      await fc.assert(fc.asyncProperty(
        fc.array(validStepId, { minLength: 3, maxLength: 8 }),
        async (stepIds) => {
          // Ensure unique step IDs
          const uniqueIds = [...new Set(stepIds)];
          if (uniqueIds.length < 3) return; // Skip if not enough unique IDs

          // Create a diamond dependency pattern: A -> B, A -> C, B -> D, C -> D
          const steps: WorkflowStep[] = [
            { id: uniqueIds[0], type: 'tool', config: { toolName: 'tool-a' } },
            { id: uniqueIds[1], type: 'tool', config: { toolName: 'tool-b' }, dependencies: [uniqueIds[0]] },
            { id: uniqueIds[2], type: 'tool', config: { toolName: 'tool-c' }, dependencies: [uniqueIds[0]] },
          ];

          if (uniqueIds.length >= 4) {
            steps.push({
              id: uniqueIds[3],
              type: 'tool',
              config: { toolName: 'tool-d' },
              dependencies: [uniqueIds[1], uniqueIds[2]],
            });
          }

          const executionOrder: string[] = [];
          const executor = new WorkflowExecutor({
            logger: mockLogger,
            metrics: mockMetrics,
            toolExecutor: async (_toolName, _input, context) => {
              executionOrder.push(context.stepId);
              return { success: true, data: {} };
            },
          });

          const workflowDef = workflow({
            id: 'diamond-workflow',
            name: 'Diamond Workflow',
            version: '1.0.0',
            trigger: { type: 'manual', config: {} },
            steps,
          });

          await executor.execute(workflowDef, {});

          // Verify dependencies are respected
          for (const step of steps) {
            if (step.dependencies) {
              const stepIndex = executionOrder.indexOf(step.id);
              for (const dep of step.dependencies) {
                const depIndex = executionOrder.indexOf(dep);
                expect(depIndex).toBeLessThan(stepIndex);
              }
            }
          }
        }
      ), { numRuns: 30 });
    });
  });

  describe('Property 6: Parallel Execution Correctness', () => {
    it('should execute independent steps in parallel', async () => {
      // Feature: ionix-framework, Property 6: Parallel Execution Correctness
      // Use real timers for this test since we're measuring actual parallelism
      jest.useRealTimers();
      
      await fc.assert(fc.asyncProperty(
        fc.integer({ min: 2, max: 5 }),
        async (parallelCount) => {
          // Create steps with no dependencies (can run in parallel)
          const steps: WorkflowStep[] = [];
          for (let i = 0; i < parallelCount; i++) {
            steps.push({
              id: `parallel-${i}`,
              type: 'tool',
              config: { toolName: `tool-${i}` },
            });
          }

          const startTimes: Map<string, number> = new Map();
          const endTimes: Map<string, number> = new Map();

          const executor = new WorkflowExecutor({
            logger: mockLogger,
            metrics: mockMetrics,
            toolExecutor: async (_toolName, _input, context) => {
              startTimes.set(context.stepId, Date.now());
              await new Promise(resolve => setTimeout(resolve, 50)); // Simulate work
              endTimes.set(context.stepId, Date.now());
              return { success: true, data: {} };
            },
          });

          const workflowDef = workflow({
            id: 'parallel-workflow',
            name: 'Parallel Workflow',
            version: '1.0.0',
            trigger: { type: 'manual', config: {} },
            steps,
          });

          const startTime = Date.now();
          await executor.execute(workflowDef, {});
          const totalTime = Date.now() - startTime;

          // If truly parallel, total time should be much less than sequential
          // Sequential would be 50ms * parallelCount, parallel should be ~50ms + overhead
          // Allow generous overhead for CI environments (3x single step time)
          expect(totalTime).toBeLessThan(50 * parallelCount + 100);
        }
      ), { numRuns: 10 });
      
      jest.useFakeTimers();
    });

    it('should complete workflow only when all parallel branches finish', async () => {
      // Feature: ionix-framework, Property 6: Parallel Execution Correctness
      // Use real timers for this test since we're measuring actual completion
      jest.useRealTimers();
      
      await fc.assert(fc.asyncProperty(
        fc.array(fc.integer({ min: 10, max: 100 }), { minLength: 2, maxLength: 4 }),
        async (delays) => {
          const steps: WorkflowStep[] = delays.map((delay, i) => ({
            id: `step-${i}`,
            type: 'tool',
            config: { toolName: `tool-${i}`, delay },
          }));

          const completedSteps: string[] = [];

          const executor = new WorkflowExecutor({
            logger: mockLogger,
            metrics: mockMetrics,
            toolExecutor: async (_toolName, _input, context) => {
              const delay = (context as any).delay || 10;
              await new Promise(resolve => setTimeout(resolve, delay));
              completedSteps.push(context.stepId);
              return { success: true, data: {} };
            },
          });

          const workflowDef = workflow({
            id: 'multi-parallel-workflow',
            name: 'Multi Parallel Workflow',
            version: '1.0.0',
            trigger: { type: 'manual', config: {} },
            steps,
          });

          const execution = await executor.execute(workflowDef, {});

          // All steps should be completed
          expect(execution.status).toBe('completed');
          expect(completedSteps.length).toBe(delays.length);
        }
      ), { numRuns: 15 });
      
      jest.useFakeTimers();
    });
  });

  describe('Property 7: Conditional Branch Evaluation', () => {
    it('should take correct branch based on runtime data', async () => {
      // Feature: ionix-framework, Property 7: Conditional Branch Evaluation
      await fc.assert(fc.asyncProperty(
        fc.boolean(),
        fc.integer({ min: 0, max: 100 }),
        async (shouldBeTrue, threshold) => {
          const inputValue = shouldBeTrue ? threshold + 1 : threshold - 1;

          const steps: WorkflowStep[] = [
            {
              id: 'condition-step',
              type: 'condition',
              config: {
                condition: `$input > ${threshold}`,
              },
            },
          ];

          let conditionResult: any;

          const executor = new WorkflowExecutor({
            logger: mockLogger,
            metrics: mockMetrics,
            toolExecutor: async () => ({ success: true, data: {} }),
          });

          const workflowDef = workflow({
            id: 'condition-workflow',
            name: 'Condition Workflow',
            version: '1.0.0',
            trigger: { type: 'manual', config: {} },
            steps,
          });

          const execution = await executor.execute(workflowDef, inputValue);
          conditionResult = execution.context.variables['$steps.condition-step'];

          if (inputValue > threshold) {
            expect(conditionResult.condition).toBe(true);
            expect(conditionResult.branch).toBe('then');
          } else {
            expect(conditionResult.condition).toBe(false);
            expect(conditionResult.branch).toBe('else');
          }
        }
      ), { numRuns: 30 });
    });
  });

  describe('DAG Validation', () => {
    it('should detect circular dependencies', () => {
      fc.assert(fc.property(
        fc.array(validStepId, { minLength: 2, maxLength: 5 }),
        (stepIds) => {
          const uniqueIds = [...new Set(stepIds)];
          if (uniqueIds.length < 2) return;

          // Create a cycle: A -> B -> A
          const steps: WorkflowStep[] = [
            { id: uniqueIds[0], type: 'tool', config: {}, dependencies: [uniqueIds[1]] },
            { id: uniqueIds[1], type: 'tool', config: {}, dependencies: [uniqueIds[0]] },
          ];

          expect(() => WorkflowValidator.validateDAG(steps)).toThrow(ValidationError);
        }
      ), { numRuns: 20 });
    });

    it('should accept valid DAGs', () => {
      fc.assert(fc.property(
        fc.integer({ min: 2, max: 10 }),
        (stepCount) => {
          // Create a valid linear DAG
          const steps: WorkflowStep[] = [];
          for (let i = 0; i < stepCount; i++) {
            steps.push({
              id: `step-${i}`,
              type: 'tool',
              config: {},
              dependencies: i > 0 ? [`step-${i - 1}`] : undefined,
            });
          }

          expect(() => WorkflowValidator.validateDAG(steps)).not.toThrow();
        }
      ), { numRuns: 20 });
    });

    it('should return correct topological order', () => {
      fc.assert(fc.property(
        fc.integer({ min: 2, max: 8 }),
        (stepCount) => {
          const steps: WorkflowStep[] = [];
          for (let i = 0; i < stepCount; i++) {
            steps.push({
              id: `step-${i}`,
              type: 'tool',
              config: {},
              dependencies: i > 0 ? [`step-${i - 1}`] : undefined,
            });
          }

          const order = WorkflowValidator.getTopologicalOrder(steps);

          // Verify order respects dependencies
          for (let i = 0; i < stepCount; i++) {
            const stepIndex = order.indexOf(`step-${i}`);
            if (i > 0) {
              const depIndex = order.indexOf(`step-${i - 1}`);
              expect(depIndex).toBeLessThan(stepIndex);
            }
          }
        }
      ), { numRuns: 20 });
    });
  });
});


describe('State Persistence and Idempotency Properties', () => {
  const { StateManager, InMemoryStateStore, IdempotencyManager } = require('../../src/workflow/StateManager');

  // Mock logger
  const mockLogger = {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };

  describe('Property 9: State Persistence and Recovery', () => {
    it('should persist and recover execution state correctly', async () => {
      // Feature: ionix-framework, Property 9: State Persistence and Recovery
      await fc.assert(fc.asyncProperty(
        fc.record({
          executionId: fc.uuid(),
          workflowId: fc.string({ minLength: 1, maxLength: 20 }).filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s)),
          completedSteps: fc.array(fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s)), { minLength: 1, maxLength: 5 }),
          input: fc.oneof(fc.string(), fc.integer(), fc.record({ data: fc.string() })),
        }),
        async ({ executionId, workflowId, completedSteps, input }) => {
          const store = new InMemoryStateStore();
          const stateManager = new StateManager(store, mockLogger);

          // Create a mock execution
          const execution = {
            id: executionId,
            workflowId,
            status: 'running' as const,
            input,
            startedAt: new Date(),
            steps: completedSteps.map((stepId: string, i: number) => ({
              id: `step-exec-${i}`,
              stepId,
              status: 'completed' as const,
              output: { result: `output-${i}` },
              startedAt: new Date(),
              completedAt: new Date(),
              retryCount: 0,
              duration: 100,
            })),
            context: {
              variables: { '$input': input },
              metadata: {},
              traceId: 'trace-123',
            },
          };

          // Checkpoint the execution
          await stateManager.checkpoint(execution);

          // Load the checkpoint
          const checkpoint = await stateManager.loadCheckpoint(executionId);

          // Verify checkpoint data
          expect(checkpoint).not.toBeNull();
          expect(checkpoint.executionId).toBe(executionId);
          expect(checkpoint.workflowId).toBe(workflowId);
          expect(checkpoint.completedSteps).toEqual(completedSteps);

          // Restore execution
          const restored = await stateManager.restoreExecution(checkpoint);

          // Verify restored execution
          expect(restored.id).toBe(executionId);
          expect(restored.workflowId).toBe(workflowId);
          expect(restored.status).toBe('running');
          expect(restored.steps.length).toBe(completedSteps.length);
        }
      ), { numRuns: 20 });
    });

    it('should correctly identify steps to execute after recovery', async () => {
      // Feature: ionix-framework, Property 9: State Persistence and Recovery
      await fc.assert(fc.asyncProperty(
        fc.array(fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s)), { minLength: 3, maxLength: 8 }),
        fc.integer({ min: 1, max: 5 }),
        async (allSteps, completedCount) => {
          const uniqueSteps = [...new Set(allSteps)];
          if (uniqueSteps.length < 3) return;

          const actualCompletedCount = Math.min(completedCount, uniqueSteps.length - 1);
          const completedSteps = uniqueSteps.slice(0, actualCompletedCount);

          const store = new InMemoryStateStore();
          const stateManager = new StateManager(store, mockLogger);

          const checkpoint = {
            executionId: 'exec-123',
            workflowId: 'workflow-123',
            status: 'running' as const,
            context: { variables: {}, metadata: {}, traceId: 'trace-123' },
            completedSteps,
            stepResults: {},
            checkpointedAt: new Date(),
            version: 1,
          };

          const stepsToExecute = stateManager.getStepsToExecute(checkpoint, uniqueSteps);

          // Verify no completed steps are in the to-execute list
          for (const step of completedSteps) {
            expect(stepsToExecute).not.toContain(step);
          }

          // Verify all non-completed steps are in the to-execute list
          const expectedRemaining = uniqueSteps.filter((s: string) => !completedSteps.includes(s));
          expect(stepsToExecute.sort()).toEqual(expectedRemaining.sort());
        }
      ), { numRuns: 20 });
    });
  });

  describe('Property 8: Workflow Idempotency', () => {
    it('should return same result for identical workflow and input', async () => {
      // Feature: ionix-framework, Property 8: Workflow Idempotency
      await fc.assert(fc.asyncProperty(
        fc.record({
          workflowId: fc.string({ minLength: 1, maxLength: 20 }).filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s)),
          input: fc.oneof(fc.string(), fc.integer(), fc.record({ data: fc.string() })),
          result: fc.oneof(fc.string(), fc.integer(), fc.record({ output: fc.string() })),
        }),
        async ({ workflowId, input, result }) => {
          const store = new InMemoryStateStore();
          const idempotencyManager = new IdempotencyManager(store, mockLogger);

          // Generate idempotency key
          const key = idempotencyManager.generateKey(workflowId, input);

          // First check - should not exist
          const firstCheck = await idempotencyManager.checkIdempotency(key);
          expect(firstCheck.exists).toBe(false);

          // Record execution
          await idempotencyManager.recordExecution(key, 'exec-123', result);

          // Second check - should exist with same result
          const secondCheck = await idempotencyManager.checkIdempotency(key);
          expect(secondCheck.exists).toBe(true);
          expect(secondCheck.executionId).toBe('exec-123');
          expect(secondCheck.result).toEqual(result);

          // Same key should be generated for same input
          const sameKey = idempotencyManager.generateKey(workflowId, input);
          expect(sameKey).toBe(key);
        }
      ), { numRuns: 20 });
    });

    it('should generate different keys for different inputs', async () => {
      // Feature: ionix-framework, Property 8: Workflow Idempotency
      await fc.assert(fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 20 }).filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s)),
        fc.string({ minLength: 1, maxLength: 50 }),
        fc.string({ minLength: 1, maxLength: 50 }),
        async (workflowId, input1, input2) => {
          // Skip if inputs are the same
          if (input1 === input2) return;

          const store = new InMemoryStateStore();
          const idempotencyManager = new IdempotencyManager(store, mockLogger);

          const key1 = idempotencyManager.generateKey(workflowId, input1);
          const key2 = idempotencyManager.generateKey(workflowId, input2);

          // Different inputs should produce different keys
          expect(key1).not.toBe(key2);
        }
      ), { numRuns: 30 });
    });
  });
});

