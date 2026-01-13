/**
 * Property-Based Tests for LLM Provider System
 * Feature: ionix-framework, Property 1: LLM Provider Interchangeability
 */

import * as fc from 'fast-check';
import {
  OpenAIProvider,
  AnthropicProvider,
  LocalModelProvider,
  LLMProviderRegistry,
  createLLMProvider,
} from '../../src/llm/LLMProvider';
import { ChatInput, ChatOutput } from '../../src/types/llm';
import { ChatMessage } from '../../src/types/agent';
import { ValidationError } from '../../src/types/error';

// Mock fetch globally for all tests
const mockFetch = jest.fn();
global.fetch = mockFetch;

// Helper to create mock responses
function createMockOpenAIResponse(content: string = 'Mock response') {
  return {
    ok: true,
    status: 200,
    headers: new Map([['content-type', 'application/json']]),
    json: async () => ({
      id: 'chatcmpl-mock',
      object: 'chat.completion',
      created: Date.now(),
      model: 'gpt-4o',
      choices: [{
        index: 0,
        message: {
          role: 'assistant',
          content,
        },
        finish_reason: 'stop',
      }],
      usage: {
        prompt_tokens: 10,
        completion_tokens: 20,
        total_tokens: 30,
      },
    }),
  };
}

function createMockAnthropicResponse(content: string = 'Mock response') {
  return {
    ok: true,
    status: 200,
    headers: new Map([['content-type', 'application/json']]),
    json: async () => ({
      id: 'msg-mock',
      type: 'message',
      role: 'assistant',
      content: [{ type: 'text', text: content }],
      model: 'claude-3-5-sonnet-20241022',
      stop_reason: 'end_turn',
      usage: {
        input_tokens: 10,
        output_tokens: 20,
      },
    }),
  };
}

function createMockOllamaResponse(content: string = 'Mock response') {
  return {
    ok: true,
    status: 200,
    headers: new Map([['content-type', 'application/json']]),
    json: async () => ({
      model: 'llama3.2',
      message: {
        role: 'assistant',
        content,
      },
      done: true,
      prompt_eval_count: 10,
      eval_count: 20,
    }),
  };
}

describe('LLM Provider Properties', () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  // Arbitrary for valid chat messages
  const validMessage = fc.record({
    role: fc.constantFrom('user', 'assistant', 'system') as fc.Arbitrary<'user' | 'assistant' | 'system'>,
    content: fc.string({ minLength: 1, maxLength: 200 }),
  });

  // Arbitrary for chat input
  const validChatInput = fc.record({
    messages: fc.array(validMessage, { minLength: 1, maxLength: 5 }),
    temperature: fc.option(fc.float({ min: 0, max: 2 }), { nil: undefined }),
    maxTokens: fc.option(fc.integer({ min: 1, max: 4096 }), { nil: undefined }),
  });

  describe('Property 1: LLM Provider Interchangeability', () => {
    it('should provide consistent interface across all providers', async () => {
      // Feature: ionix-framework, Property 1: LLM Provider Interchangeability
      await fc.assert(fc.asyncProperty(
        validChatInput,
        async (input) => {
          const providers = [
            { provider: new OpenAIProvider({ name: 'openai', apiKey: 'test-key' }), mockResponse: createMockOpenAIResponse },
            { provider: new AnthropicProvider({ name: 'anthropic', apiKey: 'test-key' }), mockResponse: createMockAnthropicResponse },
            { provider: new LocalModelProvider({ name: 'local' }), mockResponse: createMockOllamaResponse },
          ];

          for (const { provider, mockResponse } of providers) {
            // Setup mock for this provider
            mockFetch.mockResolvedValueOnce(mockResponse());

            // All providers should have the same interface
            expect(typeof provider.chat).toBe('function');
            expect(typeof provider.supportsToolCalling).toBe('function');
            expect(typeof provider.supportsStreaming).toBe('function');
            expect(typeof provider.supportsEmbedding).toBe('function');

            // All providers should return valid ChatOutput
            const result = await provider.chat(input as ChatInput);
            
            expect(result).toHaveProperty('message');
            expect(result).toHaveProperty('finishReason');
            expect(result.message).toHaveProperty('role');
            expect(result.message).toHaveProperty('content');
            expect(['stop', 'length', 'tool_calls']).toContain(result.finishReason);
          }
        }
      ), { numRuns: 20 });
    });

    it('should allow switching providers without code changes', async () => {
      // Feature: ionix-framework, Property 1: LLM Provider Interchangeability
      await fc.assert(fc.asyncProperty(
        fc.constantFrom('openai', 'anthropic', 'local'),
        validChatInput,
        async (providerName, input) => {
          // Setup appropriate mock based on provider
          if (providerName === 'openai') {
            mockFetch.mockResolvedValueOnce(createMockOpenAIResponse());
          } else if (providerName === 'anthropic') {
            mockFetch.mockResolvedValueOnce(createMockAnthropicResponse());
          } else {
            mockFetch.mockResolvedValueOnce(createMockOllamaResponse());
          }

          // Create provider from config only
          const provider = createLLMProvider({ name: providerName, apiKey: 'test-key' });

          // Provider should work regardless of which one was selected
          const result = await provider.chat(input as ChatInput);

          expect(result.message.role).toBe('assistant');
          expect(typeof result.message.content).toBe('string');
        }
      ), { numRuns: 15 });
    });

    it('should correctly report capabilities', () => {
      // Feature: ionix-framework, Property 1: LLM Provider Interchangeability
      fc.assert(fc.property(
        fc.constantFrom('openai', 'anthropic', 'local'),
        (providerName) => {
          const provider = createLLMProvider({ name: providerName, apiKey: 'test-key' });

          // Capabilities should be boolean
          expect(typeof provider.supportsToolCalling()).toBe('boolean');
          expect(typeof provider.supportsStreaming()).toBe('boolean');
          expect(typeof provider.supportsEmbedding()).toBe('boolean');

          // OpenAI and Anthropic support tool calling
          if (providerName === 'openai' || providerName === 'anthropic') {
            expect(provider.supportsToolCalling()).toBe(true);
          }

          // OpenAI supports embedding
          if (providerName === 'openai') {
            expect(provider.supportsEmbedding()).toBe(true);
          }
        }
      ), { numRuns: 10 });
    });
  });

  describe('Provider Registry', () => {
    it('should register and retrieve providers correctly', () => {
      fc.assert(fc.property(
        fc.array(fc.constantFrom('openai', 'anthropic', 'local'), { minLength: 1, maxLength: 3 }),
        (providerNames) => {
          const registry = new LLMProviderRegistry();
          const uniqueNames = [...new Set(providerNames)];

          // Register providers
          for (const name of uniqueNames) {
            const provider = createLLMProvider({ name, apiKey: 'test-key' });
            registry.register(provider);
          }

          // All registered providers should be retrievable
          for (const name of uniqueNames) {
            expect(registry.has(name)).toBe(true);
            const provider = registry.get(name);
            expect(provider).toBeDefined();
            expect(provider!.name).toBe(name);
          }

          // List should contain all registered providers
          const list = registry.list();
          expect(list.sort()).toEqual(uniqueNames.sort());
        }
      ), { numRuns: 20 });
    });
  });

  describe('Input Validation', () => {
    it('should reject empty messages', async () => {
      const provider = new OpenAIProvider({ name: 'openai', apiKey: 'test-key' });

      await expect(provider.chat({ messages: [] })).rejects.toThrow(ValidationError);
    });

    it('should reject invalid message roles', async () => {
      const provider = new OpenAIProvider({ name: 'openai', apiKey: 'test-key' });

      const invalidInput = {
        messages: [{ role: 'invalid' as any, content: 'test' }],
      };

      await expect(provider.chat(invalidInput)).rejects.toThrow(ValidationError);
    });

    it('should accept valid message roles', async () => {
      await fc.assert(fc.asyncProperty(
        fc.constantFrom('user', 'assistant', 'system', 'tool'),
        fc.string({ minLength: 1, maxLength: 100 }),
        async (role, content) => {
          mockFetch.mockResolvedValueOnce(createMockOpenAIResponse());
          
          const provider = new OpenAIProvider({ name: 'openai', apiKey: 'test-key' });

          const input: ChatInput = {
            messages: [{ role: role as ChatMessage['role'], content }],
          };

          // Should not throw for valid roles
          const result = await provider.chat(input);
          expect(result).toBeDefined();
        }
      ), { numRuns: 20 });
    });
  });

  describe('Provider Creation', () => {
    it('should throw for unknown provider', () => {
      fc.assert(fc.property(
        fc.string({ minLength: 1, maxLength: 20 }).filter(s => 
          !['openai', 'anthropic', 'local', 'ollama', 'gemini', 'google', 
            'openai-compatible', 'together', 'groq', 'fireworks', 'perplexity', 'openrouter'].includes(s.toLowerCase())
        ),
        (unknownProvider) => {
          expect(() => createLLMProvider({ name: unknownProvider }))
            .toThrow(ValidationError);
        }
      ), { numRuns: 20 });
    });

    it('should create correct provider type', () => {
      fc.assert(fc.property(
        fc.constantFrom(
          { name: 'openai', expectedClass: 'OpenAIProvider' },
          { name: 'anthropic', expectedClass: 'AnthropicProvider' },
          { name: 'local', expectedClass: 'LocalModelProvider' },
          { name: 'ollama', expectedClass: 'LocalModelProvider' },
        ),
        ({ name, expectedClass }) => {
          const provider = createLLMProvider({ name, apiKey: 'test-key' });
          expect(provider.constructor.name).toBe(expectedClass);
        }
      ), { numRuns: 10 });
    });
  });
});
