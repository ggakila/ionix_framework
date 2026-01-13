/**
 * Property-Based Tests for Auto-Configuration
 * Feature: llm-provider-implementation
 * 
 * Property 12: Default Model Selection
 * Property 13: API Key Validation
 * 
 * Validates: Requirements 7.2, 7.3
 */

import * as fc from 'fast-check';
import {
  detectAvailableProviders,
  getDefaultModel,
  validateApiKeyFormat,
  getApiKeyFormatError,
  listProviders,
} from '../../src/llm/AutoConfig';

describe('Auto-Configuration Properties', () => {
  // Store original env vars
  const originalEnv = { ...process.env };

  beforeEach(() => {
    // Clear relevant env vars before each test
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.TOGETHER_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.FIREWORKS_API_KEY;
    delete process.env.PERPLEXITY_API_KEY;
    delete process.env.OLLAMA_HOST;
    delete process.env.OPENAI_DEFAULT_MODEL;
    delete process.env.ANTHROPIC_DEFAULT_MODEL;
    delete process.env.OPENROUTER_DEFAULT_MODEL;
    delete process.env.TOGETHER_DEFAULT_MODEL;
    delete process.env.GROQ_DEFAULT_MODEL;
    delete process.env.FIREWORKS_DEFAULT_MODEL;
    delete process.env.PERPLEXITY_DEFAULT_MODEL;
    delete process.env.OLLAMA_DEFAULT_MODEL;
  });

  afterAll(() => {
    // Restore original env vars
    process.env = originalEnv;
  });

  describe('Property 12: Default Model Selection', () => {
    // Provider names that support default model selection
    const providerNames = fc.constantFrom(
      'openai',
      'anthropic',
      'openrouter',
      'together',
      'groq',
      'fireworks',
      'perplexity',
      'ollama'
    );

    // Valid model name arbitrary
    const validModelName = fc.string({ minLength: 1, maxLength: 100 })
      .filter(s => s.trim().length > 0 && !s.includes('\n'));

    /**
     * Property 12.1: Each provider has a sensible default model
     * Validates: Requirement 7.2
     */
    it('should return a non-empty default model for each provider', () => {
      // Feature: llm-provider-implementation, Property 12: Default Model Selection
      fc.assert(
        fc.property(
          providerNames,
          (providerName) => {
            const defaultModel = getDefaultModel(providerName);
            
            // Default model should be a non-empty string
            expect(typeof defaultModel).toBe('string');
            expect(defaultModel.length).toBeGreaterThan(0);
            expect(defaultModel.trim()).toBe(defaultModel);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 12.2: Environment variable overrides default model
     * Validates: Requirement 7.2
     */
    it('should use environment variable to override default model', () => {
      // Feature: llm-provider-implementation, Property 12: Default Model Selection
      fc.assert(
        fc.property(
          validModelName,
          (customModel) => {
            // Set custom model via env var
            process.env.OPENAI_DEFAULT_MODEL = customModel;
            
            const model = getDefaultModel('openai');
            
            expect(model).toBe(customModel);
            
            // Clean up
            delete process.env.OPENAI_DEFAULT_MODEL;
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 12.3: Default model is consistent when env var not set
     * Validates: Requirement 7.2
     */
    it('should return consistent default model when env var not set', () => {
      // Feature: llm-provider-implementation, Property 12: Default Model Selection
      fc.assert(
        fc.property(
          providerNames,
          fc.integer({ min: 1, max: 10 }),
          (providerName, iterations) => {
            const results: string[] = [];
            
            for (let i = 0; i < iterations; i++) {
              results.push(getDefaultModel(providerName));
            }
            
            // All results should be identical
            const firstResult = results[0];
            expect(results.every(r => r === firstResult)).toBe(true);
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 12.4: Unknown provider throws error
     * Validates: Requirement 7.2
     */
    it('should throw error for unknown provider', () => {
      // Feature: llm-provider-implementation, Property 12: Default Model Selection
      const unknownProviders = fc.string({ minLength: 1, maxLength: 50 })
        .filter(s => !['openai', 'anthropic', 'openrouter', 'together', 'groq', 'fireworks', 'perplexity', 'ollama'].includes(s.toLowerCase()));
      
      fc.assert(
        fc.property(
          unknownProviders,
          (unknownProvider) => {
            expect(() => getDefaultModel(unknownProvider)).toThrow();
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 12.5: listProviders returns all providers with default models
     * Validates: Requirement 7.2
     */
    it('should list all providers with their default models', () => {
      // Feature: llm-provider-implementation, Property 12: Default Model Selection
      const providers = listProviders();
      
      // Should have at least the core providers
      expect(providers.length).toBeGreaterThanOrEqual(8);
      
      // Each provider should have required fields
      for (const provider of providers) {
        expect(typeof provider.name).toBe('string');
        expect(provider.name.length).toBeGreaterThan(0);
        expect(typeof provider.defaultModel).toBe('string');
        expect(provider.defaultModel.length).toBeGreaterThan(0);
        expect(typeof provider.envVar).toBe('string');
        expect(typeof provider.isConfigured).toBe('boolean');
      }
    });
  });

  describe('Property 13: API Key Validation', () => {
    /**
     * Property 13.1: Valid OpenAI API keys pass validation
     * Validates: Requirement 7.3
     */
    it('should validate correct OpenAI API key format', () => {
      // Feature: llm-provider-implementation, Property 13: API Key Validation
      const validOpenAIKey = fc.string({ minLength: 20, maxLength: 100 })
        .filter(s => /^[a-zA-Z0-9]+$/.test(s))
        .map(s => `sk-${s}`);
      
      fc.assert(
        fc.property(
          validOpenAIKey,
          (apiKey) => {
            const result = validateApiKeyFormat('openai', apiKey);
            expect(result).toBe(true);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 13.2: Valid Anthropic API keys pass validation
     * Validates: Requirement 7.3
     */
    it('should validate correct Anthropic API key format', () => {
      // Feature: llm-provider-implementation, Property 13: API Key Validation
      const validAnthropicKey = fc.string({ minLength: 20, maxLength: 100 })
        .filter(s => /^[a-zA-Z0-9-]+$/.test(s))
        .map(s => `sk-ant-${s}`);
      
      fc.assert(
        fc.property(
          validAnthropicKey,
          (apiKey) => {
            const result = validateApiKeyFormat('anthropic', apiKey);
            expect(result).toBe(true);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 13.3: Valid Groq API keys pass validation
     * Validates: Requirement 7.3
     */
    it('should validate correct Groq API key format', () => {
      // Feature: llm-provider-implementation, Property 13: API Key Validation
      const validGroqKey = fc.string({ minLength: 20, maxLength: 100 })
        .filter(s => /^[a-zA-Z0-9]+$/.test(s))
        .map(s => `gsk_${s}`);
      
      fc.assert(
        fc.property(
          validGroqKey,
          (apiKey) => {
            const result = validateApiKeyFormat('groq', apiKey);
            expect(result).toBe(true);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 13.4: Invalid API key formats fail validation
     * Validates: Requirement 7.3
     */
    it('should reject invalid API key formats', () => {
      // Feature: llm-provider-implementation, Property 13: API Key Validation
      const invalidKeys = fc.oneof(
        fc.constant(''),
        fc.constant('invalid'),
        fc.constant('sk-'),
        fc.constant('sk-ant-'),
        fc.constant('gsk_'),
        fc.string({ minLength: 1, maxLength: 10 })
      );
      
      fc.assert(
        fc.property(
          invalidKeys,
          (apiKey) => {
            // OpenAI validation
            const openaiResult = validateApiKeyFormat('openai', apiKey);
            if (openaiResult !== undefined) {
              // If pattern exists and key doesn't match expected format
              if (!apiKey.startsWith('sk-') || apiKey.length < 23) {
                expect(openaiResult).toBe(false);
              }
            }
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 13.5: Unknown providers return undefined for validation
     * Validates: Requirement 7.3
     */
    it('should return undefined for providers without validation patterns', () => {
      // Feature: llm-provider-implementation, Property 13: API Key Validation
      const providersWithoutPatterns = fc.constantFrom('fireworks', 'perplexity', 'ollama');
      const anyKey = fc.string({ minLength: 1, maxLength: 100 });
      
      fc.assert(
        fc.property(
          providersWithoutPatterns,
          anyKey,
          (provider, apiKey) => {
            const result = validateApiKeyFormat(provider, apiKey);
            expect(result).toBeUndefined();
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 13.6: Error messages are clear and helpful
     * Validates: Requirement 7.3
     */
    it('should provide clear error messages for invalid API keys', () => {
      // Feature: llm-provider-implementation, Property 13: API Key Validation
      const providersWithPatterns = fc.constantFrom('openai', 'anthropic', 'groq', 'together', 'openrouter');
      
      fc.assert(
        fc.property(
          providersWithPatterns,
          (provider) => {
            const errorMessage = getApiKeyFormatError(provider);
            
            // Error message should be non-empty
            expect(typeof errorMessage).toBe('string');
            expect(errorMessage.length).toBeGreaterThan(0);
            
            // Should mention the provider or key format
            expect(
              errorMessage.toLowerCase().includes(provider) ||
              errorMessage.toLowerCase().includes('key') ||
              errorMessage.toLowerCase().includes('sk-') ||
              errorMessage.toLowerCase().includes('gsk_')
            ).toBe(true);
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 13.7: Valid Together AI API keys pass validation
     * Validates: Requirement 7.3
     */
    it('should validate correct Together AI API key format', () => {
      // Feature: llm-provider-implementation, Property 13: API Key Validation
      // Together AI keys are 64 hex characters
      const hexChar = fc.constantFrom(...'0123456789abcdef'.split(''));
      const validTogetherKey = fc.array(hexChar, { minLength: 64, maxLength: 64 })
        .map(chars => chars.join(''));
      
      fc.assert(
        fc.property(
          validTogetherKey,
          (apiKey) => {
            const result = validateApiKeyFormat('together', apiKey);
            expect(result).toBe(true);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 13.8: Valid OpenRouter API keys pass validation
     * Validates: Requirement 7.3
     */
    it('should validate correct OpenRouter API key format', () => {
      // Feature: llm-provider-implementation, Property 13: API Key Validation
      const validOpenRouterKey = fc.string({ minLength: 20, maxLength: 100 })
        .filter(s => /^[a-zA-Z0-9-]+$/.test(s))
        .map(s => `sk-or-${s}`);
      
      fc.assert(
        fc.property(
          validOpenRouterKey,
          (apiKey) => {
            const result = validateApiKeyFormat('openrouter', apiKey);
            expect(result).toBe(true);
          }
        ),
        { numRuns: 100 }
      );
    });
  });

  describe('Provider Detection', () => {
    /**
     * Property: detectAvailableProviders returns ollama by default
     */
    it('should always include ollama in available providers', () => {
      // Feature: llm-provider-implementation, Property 12: Default Model Selection
      const available = detectAvailableProviders();
      expect(available).toContain('ollama');
    });

    /**
     * Property: Setting API key makes provider available
     */
    it('should detect provider when API key is set', () => {
      // Feature: llm-provider-implementation, Property 12: Default Model Selection
      fc.assert(
        fc.property(
          fc.constantFrom(
            { envVar: 'OPENAI_API_KEY', provider: 'openai' },
            { envVar: 'ANTHROPIC_API_KEY', provider: 'anthropic' },
            { envVar: 'GROQ_API_KEY', provider: 'groq' }
          ),
          ({ envVar, provider }) => {
            process.env[envVar] = 'test-key-12345';
            
            const available = detectAvailableProviders();
            expect(available).toContain(provider);
            
            delete process.env[envVar];
          }
        ),
        { numRuns: 10 }
      );
    });
  });
});
