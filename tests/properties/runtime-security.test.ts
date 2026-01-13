/**
 * Property-Based Tests for Runtime Security Controls
 * Feature: llm-provider-implementation
 * 
 * Property 11: Runtime Security Controls
 * 
 * Validates: Requirements 10.2, 10.3, 10.5, 10.6
 */

import * as fc from 'fast-check';
import {
  SandboxController,
  createSandbox,
  PermissionLevel,
  PermissionLevels,
  SandboxConfig,
  ToolExecutionContext,
} from '../../src/security/SandboxController';
import { Logger } from '../../src/types/tool';

// Mock logger
const mockLogger: Logger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

describe('Runtime Security Properties', () => {
  describe('Property 11: Runtime Security Controls', () => {
    // Arbitrary for valid tool names
    const validToolName = fc.string({ minLength: 1, maxLength: 50 })
      .filter(s => /^[a-z][a-z0-9-]*$/.test(s));

    // Arbitrary for permission levels
    const permissionLevel = fc.constantFrom<PermissionLevel>(
      'read-only',
      'read-write',
      'admin'
    );

    // Arbitrary for agent IDs
    const agentId = fc.uuid();

    // Arbitrary for execution IDs
    const executionId = fc.uuid();

    // Arbitrary for tool execution context
    const toolContext = fc.record({
      toolName: validToolName,
      operation: fc.option(fc.string({ minLength: 1, maxLength: 20 }), { nil: undefined }),
      agentId: agentId,
      userId: fc.option(fc.uuid(), { nil: undefined }),
    });

    /**
     * Property 11.1: Permission validation respects level hierarchy
     * Validates: Requirement 10.2, 10.5
     */
    it('should respect permission level hierarchy', () => {
      // Feature: llm-provider-implementation, Property 11: Runtime Security Controls
      fc.assert(
        fc.property(
          validToolName,
          permissionLevel,
          permissionLevel,
          agentId,
          (toolName, configuredLevel, requiredLevel, agentIdVal) => {
            const sandbox = createSandbox(mockLogger, {
              permissions: [{ tool: toolName, level: configuredLevel }],
            });

            const context: ToolExecutionContext = {
              toolName,
              agentId: agentIdVal,
            };

            const result = sandbox.validatePermission(context, requiredLevel);

            // Permission hierarchy: read-only < read-write < admin
            const levels: PermissionLevel[] = ['read-only', 'read-write', 'admin'];
            const configuredIndex = levels.indexOf(configuredLevel);
            const requiredIndex = levels.indexOf(requiredLevel);

            if (configuredIndex >= requiredIndex) {
              expect(result.allowed).toBe(true);
            } else {
              expect(result.allowed).toBe(false);
              expect(result.reason).toBeDefined();
            }
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 11.2: Wildcard permissions match tool prefixes
     * Validates: Requirement 10.2
     */
    it('should match wildcard permissions correctly', () => {
      // Feature: llm-provider-implementation, Property 11: Runtime Security Controls
      fc.assert(
        fc.property(
          fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-z]+$/.test(s)),
          fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-z]+$/.test(s)),
          permissionLevel,
          agentId,
          (prefix, suffix, level, agentIdVal) => {
            const wildcardTool = `${prefix}:*`;
            const actualTool = `${prefix}:${suffix}`;

            const sandbox = createSandbox(mockLogger, {
              permissions: [{ tool: wildcardTool, level }],
            });

            const context: ToolExecutionContext = {
              toolName: actualTool,
              agentId: agentIdVal,
            };

            const result = sandbox.validatePermission(context, level);
            expect(result.allowed).toBe(true);
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 11.3: Denied operations are always blocked
     * Validates: Requirement 10.2
     */
    it('should block denied operations', () => {
      // Feature: llm-provider-implementation, Property 11: Runtime Security Controls
      fc.assert(
        fc.property(
          validToolName,
          fc.string({ minLength: 1, maxLength: 20 }).filter(s => /^[a-z]+$/.test(s)),
          agentId,
          (toolName, operation, agentIdVal) => {
            const sandbox = createSandbox(mockLogger, {
              permissions: [{
                tool: toolName,
                level: 'admin',
                deniedOperations: [operation],
              }],
            });

            const context: ToolExecutionContext = {
              toolName,
              operation,
              agentId: agentIdVal,
            };

            const result = sandbox.validatePermission(context, 'read-only');
            expect(result.allowed).toBe(false);
            expect(result.reason).toContain('denied');
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 11.4: Audit log captures all tool executions
     * Validates: Requirement 10.3
     */
    it('should log all tool executions to audit log', async () => {
      // Feature: llm-provider-implementation, Property 11: Runtime Security Controls
      await fc.assert(
        fc.asyncProperty(
          toolContext,
          executionId,
          fc.boolean(),
          async (context, execId, shouldSucceed) => {
            const sandbox = createSandbox(mockLogger, {
              enableAuditLog: true,
              defaultPermissionLevel: 'admin',
            });

            sandbox.startExecution(execId);

            const toolFn = shouldSucceed
              ? async () => ({ data: 'success' })
              : async () => { throw new Error('Tool failed'); };

            await sandbox.executeToolSandboxed(
              execId,
              context as ToolExecutionContext,
              toolFn
            );

            sandbox.endExecution(execId);

            // Check audit log - query without filter to get all logs
            const logs = sandbox.getAuditLog({ limit: 100 });
            expect(logs.length).toBeGreaterThan(0);

            // Find the log entry for our tool
            const toolLog = logs.find(log => log.action.includes(context.toolName));
            expect(toolLog).toBeDefined();
            expect(toolLog!.success).toBe(shouldSucceed);
          }
        ),
        { numRuns: 30 }
      );
    });

    /**
     * Property 11.5: Resource limits terminate execution when exceeded
     * Validates: Requirement 10.1, 10.4
     */
    it('should block execution when tool call limit exceeded', async () => {
      // Feature: llm-provider-implementation, Property 11: Runtime Security Controls
      const maxToolCalls = 5;
      
      const sandbox = createSandbox(mockLogger, {
        resourceLimits: { maxToolCalls },
        defaultPermissionLevel: 'admin',
      });

      const execId = 'test-exec-1';
      sandbox.startExecution(execId);

      const context: ToolExecutionContext = {
        toolName: 'test-tool',
        agentId: 'agent-1',
      };

      // Execute up to the limit
      for (let i = 0; i < maxToolCalls; i++) {
        const result = await sandbox.executeToolSandboxed(
          execId,
          context,
          async () => ({ count: i })
        );
        expect(result.success).toBe(true);
      }

      // Next execution should be blocked
      const blockedResult = await sandbox.executeToolSandboxed(
        execId,
        context,
        async () => ({ count: maxToolCalls })
      );

      expect(blockedResult.blocked).toBe(true);
      expect(blockedResult.blockReason).toContain('Tool call limit exceeded');

      sandbox.endExecution(execId);
    });

    /**
     * Property 11.6: Rate limiting enforces request limits
     * Validates: Requirement 10.6
     */
    it('should enforce rate limits on external calls', () => {
      // Feature: llm-provider-implementation, Property 11: Runtime Security Controls
      const maxRequests = 5;
      const windowMs = 60000;

      const sandbox = createSandbox(mockLogger, {
        rateLimitConfig: { maxRequests, windowMs },
      });

      const rateLimitKey = 'api:openai';

      // Make requests up to the limit
      for (let i = 0; i < maxRequests; i++) {
        const result = sandbox.checkRateLimit(rateLimitKey);
        expect(result.allowed).toBe(true);
      }

      // Next request should be rate limited
      const limitedResult = sandbox.checkRateLimit(rateLimitKey);
      expect(limitedResult.allowed).toBe(false);
      expect(limitedResult.retryAfterMs).toBeDefined();
    });

    /**
     * Property 11.7: Default permission level applies to unlisted tools
     * Validates: Requirement 10.5
     */
    it('should apply default permission level to unlisted tools', () => {
      // Feature: llm-provider-implementation, Property 11: Runtime Security Controls
      fc.assert(
        fc.property(
          validToolName,
          permissionLevel,
          permissionLevel,
          agentId,
          (toolName, defaultLevel, requiredLevel, agentIdVal) => {
            const sandbox = createSandbox(mockLogger, {
              defaultPermissionLevel: defaultLevel,
              permissions: [], // No specific permissions
            });

            const context: ToolExecutionContext = {
              toolName,
              agentId: agentIdVal,
            };

            const result = sandbox.validatePermission(context, requiredLevel);

            const levels: PermissionLevel[] = ['read-only', 'read-write', 'admin'];
            const defaultIndex = levels.indexOf(defaultLevel);
            const requiredIndex = levels.indexOf(requiredLevel);

            expect(result.allowed).toBe(defaultIndex >= requiredIndex);
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 11.8: Execution duration is tracked accurately
     * Validates: Requirement 10.3
     */
    it('should track execution duration accurately', async () => {
      // Feature: llm-provider-implementation, Property 11: Runtime Security Controls
      const sandbox = createSandbox(mockLogger, {
        defaultPermissionLevel: 'admin',
      });

      const execId = 'duration-test';
      sandbox.startExecution(execId);

      const context: ToolExecutionContext = {
        toolName: 'slow-tool',
        agentId: 'agent-1',
      };

      const delayMs = 50;
      const result = await sandbox.executeToolSandboxed(
        execId,
        context,
        async () => {
          await new Promise(resolve => setTimeout(resolve, delayMs));
          return { done: true };
        }
      );

      sandbox.endExecution(execId);

      expect(result.success).toBe(true);
      expect(result.durationMs).toBeGreaterThanOrEqual(delayMs - 10);
      expect(result.durationMs).toBeLessThan(delayMs + 100);
    });

    /**
     * Property 11.9: Blocked executions include reason
     * Validates: Requirement 10.2
     */
    it('should include block reason when execution is denied', async () => {
      // Feature: llm-provider-implementation, Property 11: Runtime Security Controls
      fc.assert(
        fc.property(
          validToolName,
          agentId,
          (toolName, agentIdVal) => {
            const sandbox = createSandbox(mockLogger, {
              defaultPermissionLevel: 'read-only',
            });

            const context: ToolExecutionContext = {
              toolName,
              agentId: agentIdVal,
            };

            // Try to execute with admin permission required
            const result = sandbox.validatePermission(context, 'admin');

            expect(result.allowed).toBe(false);
            expect(result.reason).toBeDefined();
            expect(result.reason!.length).toBeGreaterThan(0);
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 11.10: Sandbox can be created with createSandbox helper
     * Validates: Basic functionality
     */
    it('should create sandbox with default configuration', () => {
      // Feature: llm-provider-implementation, Property 11: Runtime Security Controls
      const sandbox = createSandbox(mockLogger);

      expect(sandbox).toBeInstanceOf(SandboxController);
      
      const limits = sandbox.getResourceLimits();
      expect(limits.maxExecutionTimeMs).toBeGreaterThan(0);
      expect(limits.maxToolCalls).toBeGreaterThan(0);
      expect(limits.maxMemoryBytes).toBeGreaterThan(0);
    });
  });
});
