/**
 * Property-Based Tests for Error Handling
 * Feature: llm-provider-implementation
 * 
 * Property 9: Error Handling Preserves Details
 * 
 * Validates: Requirements 6.1, 6.2, 6.4, 6.5
 */

import * as fc from 'fast-check';
import { LLMError, parseProviderError } from '../../src/llm/LLMErrors';

describe('Error Handling Properties', () => {
  describe('Property 9: Error Handling Preserves Details', () => {
    const validProvider = fc.constantFrom('openai', 'anthropic', 'ollama', 'groq', 'together');
    
    /**
     * Property 9.1: Auth errors indicate API key issue
     * For any authentication error, the error should indicate API key issue
     * Validates: Requirements 6.1
     */
    it('should indicate API key issue for auth errors', () => {
      // Feature: llm-provider-implementation, Property 9: Error Handling Preserves Details
      fc.assert(
        fc.property(
          validProvider,
          fc.constantFrom(401, 403),
          fc.string({ minLength: 1, maxLength: 200 }),
          (provider, statusCode, customMessage) => {
            const error = parseProviderError(
              provider,
              statusCode,
              { error: { message: customMessage } }
            );

            expect(error.code).toBe('AUTH_ERROR');
            expect(error.provider).toBe(provider);
            expect(error.statusCode).toBe(statusCode);
            
            // Message should be the custom message
            expect(error.message).toBe(customMessage);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 9.2: Rate limit errors include retry-after when available
     * Validates: Requirements 6.2
     */
    it('should include retry-after for rate limit errors when available', () => {
      // Feature: llm-provider-implementation, Property 9: Error Handling Preserves Details
      fc.assert(
        fc.property(
          validProvider,
          fc.integer({ min: 1, max: 3600 }),
          (provider, retryAfterSeconds) => {
            const error = parseProviderError(
              provider,
              429,
              { error: { message: 'Rate limit exceeded' } },
              { 'retry-after': String(retryAfterSeconds) }
            );

            expect(error.code).toBe('RATE_LIMIT');
            expect(error.provider).toBe(provider);
            expect(error.statusCode).toBe(429);
            expect(error.retryAfter).toBe(retryAfterSeconds);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 9.3: Context length errors include token count and limit
     * Validates: Requirements 6.4
     */
    it('should include token count and limit for context length errors', () => {
      // Feature: llm-provider-implementation, Property 9: Error Handling Preserves Details
      fc.assert(
        fc.property(
          validProvider,
          fc.integer({ min: 1000, max: 100000 }),
          fc.integer({ min: 1000, max: 100000 }),
          (provider, tokenCount, tokenLimit) => {
            const error = LLMError.contextLengthError(provider, tokenCount, tokenLimit);

            expect(error.code).toBe('CONTEXT_LENGTH');
            expect(error.provider).toBe(provider);
            expect(error.details).toBeDefined();
            expect(error.details!.tokenCount).toBe(tokenCount);
            expect(error.details!.tokenLimit).toBe(tokenLimit);
            expect(error.message).toContain(String(tokenCount));
            expect(error.message).toContain(String(tokenLimit));
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 9.4: Original error code and message are preserved
     * Validates: Requirements 6.5
     */
    it('should preserve original error code and message', () => {
      // Feature: llm-provider-implementation, Property 9: Error Handling Preserves Details
      fc.assert(
        fc.property(
          validProvider,
          fc.string({ minLength: 1, maxLength: 200 }),
          fc.constantFrom(400, 401, 403, 404, 429, 500, 502, 503),
          (provider, originalMessage, statusCode) => {
            const errorBody = {
              error: {
                message: originalMessage,
                code: 'original_error_code',
              },
            };

            const error = parseProviderError(provider, statusCode, errorBody);

            // Original message should be preserved or included
            expect(error.message).toBe(originalMessage);
            expect(error.statusCode).toBe(statusCode);
            expect(error.provider).toBe(provider);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 9.5: Model not found errors list available models when provided
     */
    it('should list available models in model not found errors', () => {
      // Feature: llm-provider-implementation, Property 9: Error Handling Preserves Details
      fc.assert(
        fc.property(
          validProvider,
          fc.string({ minLength: 1, maxLength: 50 }),
          fc.array(fc.string({ minLength: 1, maxLength: 30 }), { minLength: 1, maxLength: 10 }),
          (provider, requestedModel, availableModels) => {
            const error = LLMError.modelNotFoundError(provider, requestedModel, availableModels);

            expect(error.code).toBe('MODEL_NOT_FOUND');
            expect(error.provider).toBe(provider);
            expect(error.message).toContain(requestedModel);
            expect(error.details).toBeDefined();
            expect(error.details!.requestedModel).toBe(requestedModel);
            expect(error.details!.availableModels).toEqual(availableModels);
            
            // Should mention at least some available models
            if (availableModels.length > 0) {
              expect(error.message).toContain('Available models');
            }
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 9.6: Error retryability is correctly determined
     */
    it('should correctly determine error retryability', () => {
      // Feature: llm-provider-implementation, Property 9: Error Handling Preserves Details
      fc.assert(
        fc.property(
          validProvider,
          fc.constantFrom(
            { code: 'AUTH_ERROR' as const, retryable: false },
            { code: 'RATE_LIMIT' as const, retryable: true },
            { code: 'MODEL_NOT_FOUND' as const, retryable: false },
            { code: 'CONTEXT_LENGTH' as const, retryable: false },
            { code: 'CONTENT_FILTER' as const, retryable: false },
            { code: 'SERVER_ERROR' as const, retryable: true },
            { code: 'NETWORK_ERROR' as const, retryable: true },
            { code: 'TIMEOUT' as const, retryable: true },
            { code: 'INVALID_REQUEST' as const, retryable: false }
          ),
          (provider, { code, retryable }) => {
            const error = new LLMError('Test error', code, provider);
            expect(error.isRetryable()).toBe(retryable);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 9.7: Error serialization preserves all fields
     */
    it('should preserve all fields when serializing to JSON', () => {
      // Feature: llm-provider-implementation, Property 9: Error Handling Preserves Details
      fc.assert(
        fc.property(
          fc.string({ minLength: 1, maxLength: 200 }),
          fc.constantFrom('AUTH_ERROR', 'RATE_LIMIT', 'SERVER_ERROR') as fc.Arbitrary<'AUTH_ERROR' | 'RATE_LIMIT' | 'SERVER_ERROR'>,
          validProvider,
          fc.option(fc.integer({ min: 100, max: 599 }), { nil: undefined }),
          fc.option(fc.integer({ min: 1, max: 3600 }), { nil: undefined }),
          (message, code, provider, statusCode, retryAfter) => {
            const error = new LLMError(message, code, provider, statusCode, retryAfter);
            const json = error.toJSON();

            expect(json.name).toBe('LLMError');
            expect(json.message).toBe(message);
            expect(json.code).toBe(code);
            expect(json.provider).toBe(provider);
            expect(json.statusCode).toBe(statusCode);
            expect(json.retryAfter).toBe(retryAfter);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 9.8: Server errors (5xx) are correctly identified
     */
    it('should correctly identify server errors', () => {
      // Feature: llm-provider-implementation, Property 9: Error Handling Preserves Details
      fc.assert(
        fc.property(
          validProvider,
          fc.integer({ min: 500, max: 599 }),
          (provider, statusCode) => {
            const error = parseProviderError(provider, statusCode, null);

            expect(error.code).toBe('SERVER_ERROR');
            expect(error.statusCode).toBe(statusCode);
            expect(error.isRetryable()).toBe(true);
          }
        ),
        { numRuns: 100 }
      );
    });
  });
});
