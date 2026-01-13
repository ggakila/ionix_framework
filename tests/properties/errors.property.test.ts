/**
 * Property-based tests for the Error System
 * 
 * Feature: atomic-architecture
 * Tests error classes and contextual information
 */

import * as fc from 'fast-check';
import {
  AtomicError,
  SchemaValidationError,
  AgentExecutionError,
  ToolExecutionError,
  PipelineExecutionError,
  ContextProviderError,
  ConfigurationError,
  NetworkError,
  isAtomicError,
  wrapError,
} from '../../src/atomic/errors';

describe('Error System - Property Tests', () => {
  /**
   * Feature: atomic-architecture, Property 12: Error Context
   * For any error thrown by the framework, the error SHALL contain contextual
   * information including the operation that failed and relevant input data.
   * Validates: Requirements 11.5
   */
  describe('Property 12: Error Context', () => {
    it('SchemaValidationError contains field-level details', () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 1 }),
          fc.string({ minLength: 1 }),
          fc.anything(),
          (field, expected, received) => {
            const error = new SchemaValidationError('Validation failed', {
              field,
              expected,
              received,
              schemaName: 'TestSchema',
            });

            expect(error.field).toBe(field);
            expect(error.expected).toBe(expected);
            expect(error.received).toBe(received);
            expect(error.code).toBe('SCHEMA_VALIDATION_ERROR');
            expect(error.context.schemaName).toBe('TestSchema');
            expect(error.timestamp).toBeInstanceOf(Date);
          }
        ),
        { numRuns: 50 }
      );
    });

    it('AgentExecutionError contains agent and step information', () => {
      const steps: Array<'validation' | 'prompt' | 'llm' | 'output'> = [
        'validation', 'prompt', 'llm', 'output'
      ];

      fc.assert(
        fc.property(
          fc.string({ minLength: 1 }),
          fc.string({ minLength: 1 }),
          fc.constantFrom(...steps),
          fc.anything(),
          (agentId, agentName, step, input) => {
            const error = new AgentExecutionError('Agent failed', {
              agentId,
              agentName,
              step,
              input,
            });

            expect(error.agentId).toBe(agentId);
            expect(error.agentName).toBe(agentName);
            expect(error.step).toBe(step);
            expect(error.input).toBe(input);
            expect(error.code).toBe('AGENT_EXECUTION_ERROR');
          }
        ),
        { numRuns: 50 }
      );
    });

    it('ToolExecutionError contains tool context', () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 1 }),
          fc.anything(),
          (toolName, input) => {
            const error = new ToolExecutionError('Tool failed', {
              toolName,
              input,
            });

            expect(error.toolName).toBe(toolName);
            expect(error.input).toBe(input);
            expect(error.code).toBe('TOOL_EXECUTION_ERROR');
          }
        ),
        { numRuns: 50 }
      );
    });

    it('PipelineExecutionError contains step information', () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 1 }),
          fc.nat({ max: 100 }),
          fc.anything(),
          (stepName, stepIndex, input) => {
            const error = new PipelineExecutionError('Pipeline failed', {
              stepName,
              stepIndex,
              input,
            });

            expect(error.stepName).toBe(stepName);
            expect(error.stepIndex).toBe(stepIndex);
            expect(error.input).toBe(input);
            expect(error.code).toBe('PIPELINE_EXECUTION_ERROR');
          }
        ),
        { numRuns: 50 }
      );
    });

    it('NetworkError contains URL and status information', () => {
      fc.assert(
        fc.property(
          fc.webUrl(),
          fc.integer({ min: 100, max: 599 }),
          (url, statusCode) => {
            const error = new NetworkError('Network failed', {
              url,
              statusCode,
            });

            expect(error.url).toBe(url);
            expect(error.statusCode).toBe(statusCode);
            expect(error.code).toBe('NETWORK_ERROR');
          }
        ),
        { numRuns: 50 }
      );
    });
  });

  describe('Error Serialization', () => {
    it('All errors serialize to JSON with context', () => {
      const errors = [
        new SchemaValidationError('test', { field: 'name' }),
        new AgentExecutionError('test', { agentId: 'agent1' }),
        new ToolExecutionError('test', { toolName: 'tool1' }),
        new PipelineExecutionError('test', { stepName: 'step1' }),
        new ContextProviderError('test', { providerName: 'provider1' }),
        new ConfigurationError('test', { configKey: 'key1' }),
        new NetworkError('test', { url: 'https://example.com' }),
      ];

      for (const error of errors) {
        const json = error.toJSON();

        expect(json.name).toBe(error.name);
        expect(json.code).toBe(error.code);
        expect(json.message).toBe(error.message);
        expect(json.timestamp).toBeDefined();
        expect(json.context).toBeDefined();
      }
    });
  });

  describe('Error Chaining', () => {
    it('Errors chain cause correctly', () => {
      const cause = new Error('Original error');
      const error = new AgentExecutionError('Wrapped error', {
        agentId: 'test',
        cause,
      });

      expect(error.cause).toBe(cause);
      expect(error.stack).toContain('Caused by:');
      expect(error.stack).toContain('Original error');
    });

    it('ToolExecutionError chains cause', () => {
      const cause = new Error('Tool internal error');
      const error = new ToolExecutionError('Tool failed', {
        toolName: 'test.tool',
        cause,
      });

      expect(error.cause).toBe(cause);
      expect(error.stack).toContain('Caused by:');
    });
  });

  describe('Error Type Guards', () => {
    it('isAtomicError identifies atomic errors', () => {
      const atomicErrors = [
        new SchemaValidationError('test'),
        new AgentExecutionError('test'),
        new ToolExecutionError('test', { toolName: 'test' }),
        new PipelineExecutionError('test'),
        new ContextProviderError('test', { providerName: 'test' }),
        new ConfigurationError('test'),
        new NetworkError('test'),
      ];

      for (const error of atomicErrors) {
        expect(isAtomicError(error)).toBe(true);
      }

      // Non-atomic errors
      expect(isAtomicError(new Error('test'))).toBe(false);
      expect(isAtomicError('string error')).toBe(false);
      expect(isAtomicError(null)).toBe(false);
      expect(isAtomicError(undefined)).toBe(false);
    });
  });

  describe('Error Wrapping', () => {
    it('wrapError returns atomic errors unchanged', () => {
      const original = new SchemaValidationError('test');
      const wrapped = wrapError(original);

      expect(wrapped).toBe(original);
    });

    it('wrapError wraps regular errors', () => {
      const original = new Error('Regular error');
      const wrapped = wrapError(original);

      expect(wrapped).toBeInstanceOf(AgentExecutionError);
      expect(wrapped.message).toBe('Regular error');
      expect((wrapped as AgentExecutionError).cause).toBe(original);
    });

    it('wrapError handles non-error values', () => {
      const wrapped = wrapError('string error');

      expect(wrapped).toBeInstanceOf(AgentExecutionError);
      expect(wrapped.message).toBe('string error');
    });

    it('wrapError includes context', () => {
      const wrapped = wrapError(new Error('test'), {
        operation: 'test-op',
        data: { key: 'value' },
      });

      // Context is passed to AgentExecutionError constructor
      expect(wrapped).toBeInstanceOf(AgentExecutionError);
      // The context should include the passed values
      expect((wrapped as AgentExecutionError).context).toBeDefined();
    });
  });

  describe('SchemaValidationError.fromZodError', () => {
    it('Creates error from Zod-like error object', () => {
      const zodError = {
        message: 'Invalid input',
        issues: [
          { path: ['name'], message: 'Required', expected: 'string', received: 'undefined' },
          { path: ['age'], message: 'Must be positive', expected: 'number', received: '-1' },
        ],
      };

      const error = SchemaValidationError.fromZodError(zodError, 'UserSchema');

      expect(error.field).toBe('name');
      expect(error.zodErrors).toHaveLength(2);
      expect(error.zodErrors?.[0].path).toBe('name');
      expect(error.zodErrors?.[1].path).toBe('age');
      expect(error.message).toContain('UserSchema');
    });
  });

  describe('ConfigurationError', () => {
    it('Contains configuration details', () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 1 }),
          fc.string({ minLength: 1 }),
          fc.anything(),
          (configKey, expectedType, receivedValue) => {
            const error = new ConfigurationError('Config error', {
              configKey,
              expectedType,
              receivedValue,
            });

            expect(error.configKey).toBe(configKey);
            expect(error.expectedType).toBe(expectedType);
            expect(error.receivedValue).toBe(receivedValue);
            expect(error.code).toBe('CONFIGURATION_ERROR');
          }
        ),
        { numRuns: 50 }
      );
    });
  });

  describe('ContextProviderError', () => {
    it('Contains provider information', () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 1 }),
          (providerName) => {
            const cause = new Error('Provider failed');
            const error = new ContextProviderError('Context error', {
              providerName,
              cause,
            });

            expect(error.providerName).toBe(providerName);
            expect(error.cause).toBe(cause);
            expect(error.code).toBe('CONTEXT_PROVIDER_ERROR');
          }
        ),
        { numRuns: 50 }
      );
    });
  });
});
