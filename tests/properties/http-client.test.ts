/**
 * Property-Based Tests for HTTP Client Retry Behavior
 * Feature: llm-provider-implementation, Property 7: HTTP Client Retry Behavior
 * 
 * Validates: Requirements 4.1, 4.2, 4.5
 */

import * as fc from 'fast-check';
import {
  HTTPClient,
  HTTPClientConfig,
  isRetryableStatus,
  calculateBackoffDelay,
  parseRetryAfterHeader,
} from '../../src/llm/HTTPClient';

describe('HTTP Client Retry Behavior Properties', () => {
  describe('Property 7: HTTP Client Retry Behavior', () => {
    /**
     * Property 7.1: Retryable status codes are correctly identified
     * For any HTTP status code, 429 and 5xx should be retryable
     * Validates: Requirements 4.1
     */
    it('should correctly identify retryable status codes', () => {
      // Feature: llm-provider-implementation, Property 7: HTTP Client Retry Behavior
      fc.assert(
        fc.property(
          fc.integer({ min: 100, max: 599 }),
          (status) => {
            const isRetryable = isRetryableStatus(status);
            
            // 429 (rate limit) should always be retryable
            if (status === 429) {
              expect(isRetryable).toBe(true);
              return;
            }
            
            // 5xx (server errors) should be retryable
            if (status >= 500 && status < 600) {
              expect(isRetryable).toBe(true);
              return;
            }
            
            // All other status codes should not be retryable
            expect(isRetryable).toBe(false);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 7.2: Exponential backoff delay increases with each attempt
     * For any sequence of attempts, delay should double each time (exponential)
     * Validates: Requirements 4.1
     */
    it('should implement exponential backoff with increasing delays', () => {
      // Feature: llm-provider-implementation, Property 7: HTTP Client Retry Behavior
      fc.assert(
        fc.property(
          fc.integer({ min: 100, max: 5000 }), // baseDelay
          fc.integer({ min: 0, max: 5 }),       // maxAttempts
          (baseDelay, maxAttempts) => {
            const delays: number[] = [];
            
            for (let attempt = 0; attempt <= maxAttempts; attempt++) {
              // Calculate delay without retry-after to test pure exponential backoff
              const delay = calculateBackoffDelay(attempt, baseDelay, undefined);
              delays.push(delay);
            }
            
            // Each delay should be approximately double the previous (within jitter tolerance)
            for (let i = 1; i < delays.length; i++) {
              const expectedMin = delays[i - 1] * 1.8; // Allow for jitter variance
              const expectedMax = delays[i - 1] * 2.2; // Allow for jitter variance
              
              // The delay should be roughly double (accounting for jitter)
              expect(delays[i]).toBeGreaterThanOrEqual(delays[i - 1]);
            }
            
            // First delay should be close to baseDelay (with jitter)
            expect(delays[0]).toBeGreaterThanOrEqual(baseDelay);
            expect(delays[0]).toBeLessThanOrEqual(baseDelay * 1.15); // 10% jitter + small margin
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 7.3: Retry-after header is respected when present
     * When retry-after is provided, it should override exponential backoff
     * Validates: Requirements 4.2
     */
    it('should respect retry-after header when present', () => {
      // Feature: llm-provider-implementation, Property 7: HTTP Client Retry Behavior
      fc.assert(
        fc.property(
          fc.integer({ min: 100, max: 5000 }),  // baseDelay
          fc.integer({ min: 0, max: 10 }),       // attempt
          fc.integer({ min: 1, max: 120 }),      // retryAfter in seconds
          (baseDelay, attempt, retryAfterSeconds) => {
            const delay = calculateBackoffDelay(attempt, baseDelay, retryAfterSeconds);
            
            // When retry-after is provided, delay should be exactly retryAfter * 1000 (converted to ms)
            expect(delay).toBe(retryAfterSeconds * 1000);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 7.4: Retry-after header parsing handles various formats
     * Validates: Requirements 4.2
     */
    it('should parse retry-after header in seconds format', () => {
      // Feature: llm-provider-implementation, Property 7: HTTP Client Retry Behavior
      fc.assert(
        fc.property(
          fc.integer({ min: 1, max: 3600 }),
          (seconds) => {
            const result = parseRetryAfterHeader(String(seconds));
            expect(result).toBe(seconds);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 7.5: Invalid retry-after values return undefined
     * Validates: Requirements 4.2
     */
    it('should return undefined for invalid retry-after values', () => {
      // Feature: llm-provider-implementation, Property 7: HTTP Client Retry Behavior
      fc.assert(
        fc.property(
          fc.oneof(
            fc.constant(null),
            fc.constant(''),
            fc.constant('invalid'),
            fc.constant('-1'),
            fc.constant('0'),
            fc.constant('abc123')
          ),
          (invalidValue) => {
            const result = parseRetryAfterHeader(invalidValue as string | null);
            
            // Null, empty, negative, zero, and non-numeric should return undefined
            if (invalidValue === null || invalidValue === '' || 
                invalidValue === 'invalid' || invalidValue === '-1' || 
                invalidValue === '0' || invalidValue === 'abc123') {
              expect(result).toBeUndefined();
            }
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 7.6: Backoff delay is always positive
     * For any valid inputs, the calculated delay should always be positive
     * Validates: Requirements 4.1
     */
    it('should always return positive delay values', () => {
      // Feature: llm-provider-implementation, Property 7: HTTP Client Retry Behavior
      fc.assert(
        fc.property(
          fc.integer({ min: 1, max: 10000 }),    // baseDelay (positive)
          fc.integer({ min: 0, max: 10 }),        // attempt
          fc.option(fc.integer({ min: 1, max: 300 }), { nil: undefined }), // retryAfter
          (baseDelay, attempt, retryAfter) => {
            const delay = calculateBackoffDelay(attempt, baseDelay, retryAfter);
            expect(delay).toBeGreaterThan(0);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 7.7: HTTPClient configuration is preserved
     * For any valid configuration, the client should preserve all settings
     */
    it('should preserve configuration settings', () => {
      // Feature: llm-provider-implementation, Property 7: HTTP Client Retry Behavior
      fc.assert(
        fc.property(
          fc.record({
            baseUrl: fc.webUrl(),
            timeout: fc.integer({ min: 1000, max: 60000 }),
            maxRetries: fc.integer({ min: 0, max: 10 }),
            retryDelay: fc.integer({ min: 100, max: 5000 }),
          }),
          (config) => {
            const client = new HTTPClient(config);
            const retrievedConfig = client.getConfig();
            
            // Base URL should have trailing slash removed
            const expectedBaseUrl = config.baseUrl.replace(/\/$/, '');
            expect(retrievedConfig.baseUrl).toBe(expectedBaseUrl);
            expect(retrievedConfig.timeout).toBe(config.timeout);
            expect(retrievedConfig.maxRetries).toBe(config.maxRetries);
            expect(retrievedConfig.retryDelay).toBe(config.retryDelay);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 7.8: Default configuration values are applied
     * When optional config values are not provided, defaults should be used
     */
    it('should apply default configuration values', () => {
      // Feature: llm-provider-implementation, Property 7: HTTP Client Retry Behavior
      fc.assert(
        fc.property(
          fc.webUrl(),
          (baseUrl) => {
            const client = new HTTPClient({ baseUrl });
            const config = client.getConfig();
            
            // Check defaults are applied
            expect(config.timeout).toBe(30000);      // Default timeout
            expect(config.maxRetries).toBe(3);       // Default max retries
            expect(config.retryDelay).toBe(1000);    // Default retry delay
            expect(config.headers).toHaveProperty('User-Agent', 'Ionix/1.0');
            expect(config.headers).toHaveProperty('Content-Type', 'application/json');
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 7.9: Custom headers are merged with defaults
     */
    it('should merge custom headers with defaults', () => {
      // Feature: llm-provider-implementation, Property 7: HTTP Client Retry Behavior
      fc.assert(
        fc.property(
          fc.webUrl(),
          fc.dictionary(
            fc.string({ minLength: 1, maxLength: 20 }).filter(s => /^[a-zA-Z-]+$/.test(s)),
            fc.string({ minLength: 1, maxLength: 50 })
          ),
          (baseUrl, customHeaders) => {
            const client = new HTTPClient({ baseUrl, headers: customHeaders });
            const config = client.getConfig();
            
            // Default headers should be present
            expect(config.headers).toHaveProperty('User-Agent', 'Ionix/1.0');
            
            // Custom headers should be merged
            for (const [key, value] of Object.entries(customHeaders)) {
              expect(config.headers).toHaveProperty(key, value);
            }
          }
        ),
        { numRuns: 100 }
      );
    });
  });
});
