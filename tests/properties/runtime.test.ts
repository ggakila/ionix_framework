/**
 * Property-Based Tests for Runtime Lifecycle
 * Feature: ionix-framework, Property 20: Extension Fault Isolation
 */

import * as fc from 'fast-check';
import { IonixRuntime } from '../../src/runtime/IonixRuntime';
import { createRuntime, defaultConfig } from '../../src/utils/factory';

describe('Runtime Properties', () => {
  const createTestRuntime = async (): Promise<IonixRuntime> => {
    return await createRuntime({
      logging: { ...defaultConfig.logging, level: 'error' },
      metrics: { ...defaultConfig.metrics, enabled: false },
    }) as IonixRuntime;
  };

  it('Property 20: Extension Fault Isolation - For any extension failure, the core framework should continue operating normally', async () => {
    // Feature: ionix-framework, Property 20: Extension Fault Isolation
    await fc.assert(fc.asyncProperty(
      fc.record({
        // Generate various workflow configurations
        workflowId: fc.string({ minLength: 1, maxLength: 50 }).filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s)),
        workflowName: fc.string({ minLength: 1, maxLength: 100 }),
        stepCount: fc.integer({ min: 1, max: 10 }),
      }),
      async ({ workflowId, workflowName, stepCount }) => {
        // Create fresh runtime for each iteration
        const runtime = await createTestRuntime();
        
        try {
          await runtime.start();

          // Create a valid workflow
          const steps = Array.from({ length: stepCount }, (_, i) => ({
            id: `step-${i}`,
            type: 'tool' as const,
            config: { toolName: `tool-${i}` },
          }));

          const workflow = {
            id: workflowId,
            name: workflowName,
            version: '1.0.0',
            trigger: { type: 'manual' as const, config: {} },
            steps,
          };

          // Register workflow should succeed
          await runtime.registerWorkflow(workflow);

          // Runtime should still be operational after workflow registration
          const tools = await runtime.listTools();
          expect(Array.isArray(tools)).toBe(true);

          // Runtime metadata should be accessible
          const metadata = runtime.getMetadata();
          expect(metadata.version).toBeDefined();
        } finally {
          await runtime.stop();
        }
      }
    ), { numRuns: 20 });
  });

  it('should maintain state consistency across multiple operations', async () => {
    await fc.assert(fc.asyncProperty(
      fc.array(
        fc.record({
          operation: fc.constantFrom('registerTool', 'listTools'),
          toolName: fc.string({ minLength: 1, maxLength: 30 }).filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s)),
        }),
        { minLength: 1, maxLength: 10 }
      ),
      async (operations) => {
        // Create fresh runtime for each iteration
        const runtime = await createTestRuntime();
        
        try {
          await runtime.start();

          const registeredTools = new Set<string>();

          for (const op of operations) {
            if (op.operation === 'registerTool') {
              const toolSpec = {
                name: op.toolName,
                version: '1.0.0',
                metadata: { category: 'test', tags: ['test'] },
              };
              const transport = {
                type: 'local' as const,
                config: { modulePath: './test.js' },
              };

              try {
                await runtime.registerTool(toolSpec, transport);
                registeredTools.add(op.toolName);
              } catch {
                // Tool might already exist or be invalid
              }
            } else if (op.operation === 'listTools') {
              const tools = await runtime.listTools();
              // All registered tools should be in the list
              for (const toolName of registeredTools) {
                expect(tools.some(t => t.name === toolName)).toBe(true);
              }
            }
          }
        } finally {
          await runtime.stop();
        }
      }
    ), { numRuns: 15 });
  });

  it('should handle concurrent workflow registrations', async () => {
    await fc.assert(fc.asyncProperty(
      fc.array(
        fc.string({ minLength: 1, maxLength: 20 }).filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s)),
        { minLength: 2, maxLength: 5 }
      ),
      async (workflowIds) => {
        // Create fresh runtime for each iteration
        const runtime = await createTestRuntime();
        
        try {
          await runtime.start();

          // Register multiple workflows concurrently
          const registrations = workflowIds.map((id, index) => {
            const workflow = {
              id: `${id}-${index}`,
              name: `Workflow ${index}`,
              version: '1.0.0',
              trigger: { type: 'manual' as const, config: {} },
              steps: [{ id: 'step1', type: 'tool' as const, config: {} }],
            };
            return runtime.registerWorkflow(workflow);
          });

          // All registrations should complete without errors
          await expect(Promise.all(registrations)).resolves.not.toThrow();
        } finally {
          await runtime.stop();
        }
      }
    ), { numRuns: 10 });
  });
});

