/**
 * Property-Based Tests for Ollama Provider
 * Feature: llm-provider-implementation
 * 
 * Property 5: Ollama Request Formatting
 * 
 * Validates: Requirements 3.1, 3.3
 */

import * as fc from 'fast-check';
import { LocalModelProvider } from '../../src/llm/LLMProvider';
import { ChatMessage } from '../../src/types/agent';

// Mock fetch globally
const mockFetch = jest.fn();
global.fetch = mockFetch;

describe('Ollama Provider Properties', () => {
  let provider: LocalModelProvider;
  let capturedRequest: { url: string; options: RequestInit } | null = null;

  beforeEach(() => {
    mockFetch.mockReset();
    capturedRequest = null;
    provider = new LocalModelProvider({ 
      name: 'local',
      baseUrl: 'http://localhost:11434',
    });

    // Capture request details
    mockFetch.mockImplementation(async (url: string, options: RequestInit) => {
      capturedRequest = { url, options };
      return {
        ok: true,
        status: 200,
        headers: new Map([['content-type', 'application/json']]),
        json: async () => ({
          model: 'llama3.2',
          message: { role: 'assistant', content: 'Test response' },
          done: true,
          prompt_eval_count: 10,
          eval_count: 20,
        }),
      };
    });
  });

  // Arbitraries for generating test data
  const validRole = fc.constantFrom('user', 'assistant', 'system') as fc.Arbitrary<'user' | 'assistant' | 'system'>;
  
  const validMessage = fc.record({
    role: validRole,
    content: fc.string({ minLength: 1, maxLength: 500 }),
  });

  describe('Property 5: Ollama Request Formatting', () => {
    /**
     * Property 5.1: Default base URL is http://localhost:11434
     * Validates: Requirements 3.1
     */
    it('should use default base URL of http://localhost:11434', async () => {
      // Feature: llm-provider-implementation, Property 5: Ollama Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(validMessage, { minLength: 1, maxLength: 5 }),
          async (messages) => {
            await provider.chat({ messages: messages as ChatMessage[] });

            expect(capturedRequest).not.toBeNull();
            expect(capturedRequest!.url).toContain('http://localhost:11434');
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 5.2: Requests go to /api/chat endpoint
     * Validates: Requirements 3.3
     */
    it('should call /api/chat endpoint', async () => {
      // Feature: llm-provider-implementation, Property 5: Ollama Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(validMessage, { minLength: 1, maxLength: 5 }),
          async (messages) => {
            await provider.chat({ messages: messages as ChatMessage[] });

            expect(capturedRequest).not.toBeNull();
            expect(capturedRequest!.url).toContain('/api/chat');
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 5.3: Messages are formatted with role and content
     * Validates: Requirements 3.3
     */
    it('should format messages with role and content fields', async () => {
      // Feature: llm-provider-implementation, Property 5: Ollama Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(validMessage, { minLength: 1, maxLength: 5 }),
          async (messages) => {
            await provider.chat({ messages: messages as ChatMessage[] });

            expect(capturedRequest).not.toBeNull();
            const body = JSON.parse(capturedRequest!.options.body as string);
            
            expect(body.messages).toHaveLength(messages.length);
            
            for (let i = 0; i < messages.length; i++) {
              expect(body.messages[i]).toHaveProperty('role');
              expect(body.messages[i]).toHaveProperty('content');
              expect(body.messages[i].content).toBe(messages[i].content);
            }
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 5.4: Model is included in request
     * Validates: Requirements 3.1
     */
    it('should include model in request body', async () => {
      // Feature: llm-provider-implementation, Property 5: Ollama Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(validMessage, { minLength: 1, maxLength: 3 }),
          fc.option(fc.constantFrom('llama3.2', 'mistral', 'codellama'), { nil: undefined }),
          async (messages, model) => {
            await provider.chat({ 
              messages: messages as ChatMessage[],
              model,
            });

            expect(capturedRequest).not.toBeNull();
            const body = JSON.parse(capturedRequest!.options.body as string);
            
            expect(body.model).toBeDefined();
            expect(typeof body.model).toBe('string');
            
            if (model) {
              expect(body.model).toBe(model);
            }
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 5.5: Temperature is included in options when provided
     * Validates: Requirements 3.3
     */
    it('should include temperature in options when provided', async () => {
      // Feature: llm-provider-implementation, Property 5: Ollama Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(validMessage, { minLength: 1, maxLength: 3 }),
          fc.float({ min: 0, max: 2, noNaN: true }),
          async (messages, temperature) => {
            await provider.chat({ 
              messages: messages as ChatMessage[],
              temperature,
            });

            expect(capturedRequest).not.toBeNull();
            const body = JSON.parse(capturedRequest!.options.body as string);
            
            expect(body.options).toBeDefined();
            expect(body.options.temperature).toBe(temperature);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 5.6: stream is set to false for non-streaming requests
     */
    it('should set stream to false for non-streaming requests', async () => {
      // Feature: llm-provider-implementation, Property 5: Ollama Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(validMessage, { minLength: 1, maxLength: 3 }),
          async (messages) => {
            await provider.chat({ messages: messages as ChatMessage[] });

            expect(capturedRequest).not.toBeNull();
            const body = JSON.parse(capturedRequest!.options.body as string);
            
            expect(body.stream).toBe(false);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 5.7: Custom base URL is respected
     */
    it('should use custom base URL when configured', async () => {
      // Feature: llm-provider-implementation, Property 5: Ollama Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.webUrl().filter(url => !url.endsWith('/')),
          fc.array(validMessage, { minLength: 1, maxLength: 3 }),
          async (customUrl, messages) => {
            const customProvider = new LocalModelProvider({ 
              name: 'local',
              baseUrl: customUrl,
            });

            await customProvider.chat({ messages: messages as ChatMessage[] });

            expect(capturedRequest).not.toBeNull();
            expect(capturedRequest!.url).toContain(customUrl);
          }
        ),
        { numRuns: 100 }
      );
    });
  });

  describe('Ollama Response Parsing', () => {
    /**
     * Response content is correctly extracted
     */
    it('should extract message content from response', async () => {
      // Feature: llm-provider-implementation, Property 5: Ollama Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1, maxLength: 500 }),
          async (responseContent) => {
            mockFetch.mockResolvedValueOnce({
              ok: true,
              status: 200,
              headers: new Map([['content-type', 'application/json']]),
              json: async () => ({
                model: 'llama3.2',
                message: { role: 'assistant', content: responseContent },
                done: true,
                prompt_eval_count: 10,
                eval_count: 20,
              }),
            });

            const result = await provider.chat({ 
              messages: [{ role: 'user', content: 'test' }] 
            });

            expect(result.message.role).toBe('assistant');
            expect(result.message.content).toBe(responseContent);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Token usage is correctly normalized
     */
    it('should normalize token usage correctly', async () => {
      // Feature: llm-provider-implementation, Property 5: Ollama Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 10000 }),
          fc.integer({ min: 1, max: 10000 }),
          async (promptTokens, completionTokens) => {
            mockFetch.mockResolvedValueOnce({
              ok: true,
              status: 200,
              headers: new Map([['content-type', 'application/json']]),
              json: async () => ({
                model: 'llama3.2',
                message: { role: 'assistant', content: 'test' },
                done: true,
                prompt_eval_count: promptTokens,
                eval_count: completionTokens,
              }),
            });

            const result = await provider.chat({ 
              messages: [{ role: 'user', content: 'test' }] 
            });

            expect(result.usage).toBeDefined();
            expect(result.usage!.promptTokens).toBe(promptTokens);
            expect(result.usage!.completionTokens).toBe(completionTokens);
            expect(result.usage!.totalTokens).toBe(promptTokens + completionTokens);
          }
        ),
        { numRuns: 100 }
      );
    });
  });
});
