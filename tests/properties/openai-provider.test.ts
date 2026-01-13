/**
 * Property-Based Tests for OpenAI Provider
 * Feature: llm-provider-implementation
 * 
 * Property 1: OpenAI Request Formatting
 * Property 2: OpenAI Response Parsing
 * 
 * Validates: Requirements 1.1, 1.3, 1.4, 1.5, 6.5
 */

import * as fc from 'fast-check';
import { OpenAIProvider } from '../../src/llm/LLMProvider';
import { ChatMessage } from '../../src/types/agent';
import { ToolSpec } from '../../src/types/tool';

// Mock fetch globally
const mockFetch = jest.fn();
global.fetch = mockFetch;

describe('OpenAI Provider Properties', () => {
  let provider: OpenAIProvider;
  let capturedRequest: { url: string; options: RequestInit } | null = null;

  beforeEach(() => {
    mockFetch.mockReset();
    capturedRequest = null;
    provider = new OpenAIProvider({ 
      name: 'openai', 
      apiKey: 'sk-test-key-12345' 
    });

    // Capture request details
    mockFetch.mockImplementation(async (url: string, options: RequestInit) => {
      capturedRequest = { url, options };
      return {
        ok: true,
        status: 200,
        headers: new Map([['content-type', 'application/json']]),
        json: async () => ({
          id: 'chatcmpl-test',
          object: 'chat.completion',
          created: Date.now(),
          model: 'gpt-4o',
          choices: [{
            index: 0,
            message: { role: 'assistant', content: 'Test response' },
            finish_reason: 'stop',
          }],
          usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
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

  const validToolSpec = fc.record({
    name: fc.string({ minLength: 1, maxLength: 50 }).filter(s => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s)),
    version: fc.constant('1.0.0'),
    description: fc.option(fc.string({ minLength: 1, maxLength: 200 }), { nil: undefined }),
    inputSchema: fc.option(
      fc.record({
        type: fc.constant('object'),
        properties: fc.dictionary(
          fc.string({ minLength: 1, maxLength: 20 }).filter(s => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s)),
          fc.record({
            type: fc.constantFrom('string', 'number', 'boolean'),
            description: fc.option(fc.string({ maxLength: 100 }), { nil: undefined }),
          })
        ),
      }),
      { nil: undefined }
    ),
  });

  describe('Property 1: OpenAI Request Formatting', () => {
    /**
     * Property 1.1: Authorization header is correctly formatted
     * For any valid API key, the request should include Bearer token authorization
     * Validates: Requirements 1.1
     */
    it('should include Bearer token authorization header', async () => {
      // Feature: llm-provider-implementation, Property 1: OpenAI Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(validMessage, { minLength: 1, maxLength: 5 }),
          async (messages) => {
            await provider.chat({ messages: messages as ChatMessage[] });

            expect(capturedRequest).not.toBeNull();
            const headers = capturedRequest!.options.headers as Record<string, string>;
            expect(headers['Authorization']).toBe('Bearer sk-test-key-12345');
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 1.2: Messages are formatted with correct role and content
     * For any valid messages, the request body should contain properly formatted messages
     * Validates: Requirements 1.1
     */
    it('should format messages with correct role and content fields', async () => {
      // Feature: llm-provider-implementation, Property 1: OpenAI Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(validMessage, { minLength: 1, maxLength: 5 }),
          async (messages) => {
            await provider.chat({ messages: messages as ChatMessage[] });

            expect(capturedRequest).not.toBeNull();
            const body = JSON.parse(capturedRequest!.options.body as string);
            
            expect(body.messages).toHaveLength(messages.length);
            
            for (let i = 0; i < messages.length; i++) {
              expect(body.messages[i].role).toBe(messages[i].role);
              expect(body.messages[i].content).toBe(messages[i].content);
            }
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 1.3: Tools are formatted according to OpenAI function calling schema
     * For any valid tools, they should be formatted with type, function.name, function.description, function.parameters
     * Validates: Requirements 1.4
     */
    it('should format tools according to OpenAI function calling schema', async () => {
      // Feature: llm-provider-implementation, Property 1: OpenAI Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(validMessage, { minLength: 1, maxLength: 3 }),
          fc.array(validToolSpec, { minLength: 1, maxLength: 3 }),
          async (messages, tools) => {
            await provider.chat({ 
              messages: messages as ChatMessage[],
              tools: tools as ToolSpec[],
            });

            expect(capturedRequest).not.toBeNull();
            const body = JSON.parse(capturedRequest!.options.body as string);
            
            expect(body.tools).toBeDefined();
            expect(body.tools).toHaveLength(tools.length);
            
            for (let i = 0; i < tools.length; i++) {
              const formattedTool = body.tools[i];
              expect(formattedTool.type).toBe('function');
              expect(formattedTool.function).toBeDefined();
              expect(formattedTool.function.name).toBe(tools[i].name);
              expect(formattedTool.function.description).toBe(tools[i].description || '');
              expect(formattedTool.function.parameters).toBeDefined();
            }
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 1.4: Request includes model parameter
     * For any chat request, the model should be included in the request body
     */
    it('should include model in request body', async () => {
      // Feature: llm-provider-implementation, Property 1: OpenAI Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(validMessage, { minLength: 1, maxLength: 3 }),
          fc.option(fc.constantFrom('gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo'), { nil: undefined }),
          async (messages, model) => {
            await provider.chat({ 
              messages: messages as ChatMessage[],
              model,
            });

            expect(capturedRequest).not.toBeNull();
            const body = JSON.parse(capturedRequest!.options.body as string);
            
            // Should have a model (either specified or default)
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
     * Property 1.5: Optional parameters are included when provided
     */
    it('should include optional parameters when provided', async () => {
      // Feature: llm-provider-implementation, Property 1: OpenAI Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(validMessage, { minLength: 1, maxLength: 3 }),
          fc.option(fc.float({ min: 0, max: 2, noNaN: true }), { nil: undefined }),
          fc.option(fc.integer({ min: 1, max: 4096 }), { nil: undefined }),
          async (messages, temperature, maxTokens) => {
            await provider.chat({ 
              messages: messages as ChatMessage[],
              temperature,
              maxTokens,
            });

            expect(capturedRequest).not.toBeNull();
            const body = JSON.parse(capturedRequest!.options.body as string);
            
            if (temperature !== undefined) {
              expect(body.temperature).toBe(temperature);
            } else {
              expect(body.temperature).toBeUndefined();
            }
            
            if (maxTokens !== undefined) {
              expect(body.max_tokens).toBe(maxTokens);
            } else {
              expect(body.max_tokens).toBeUndefined();
            }
          }
        ),
        { numRuns: 100 }
      );
    });
  });

  describe('Property 2: OpenAI Response Parsing', () => {
    /**
     * Property 2.1: Message content and role are correctly extracted
     * For any valid OpenAI response, the parser should extract message content and role
     * Validates: Requirements 1.3
     */
    it('should correctly extract message content and role', async () => {
      // Feature: llm-provider-implementation, Property 2: OpenAI Response Parsing
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1, maxLength: 500 }),
          async (responseContent) => {
            mockFetch.mockResolvedValueOnce({
              ok: true,
              status: 200,
              headers: new Map([['content-type', 'application/json']]),
              json: async () => ({
                id: 'chatcmpl-test',
                object: 'chat.completion',
                created: Date.now(),
                model: 'gpt-4o',
                choices: [{
                  index: 0,
                  message: { role: 'assistant', content: responseContent },
                  finish_reason: 'stop',
                }],
                usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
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
     * Property 2.2: Tool calls are parsed into standardized format
     * For any response with tool_calls, they should be parsed with id, name, and arguments
     * Validates: Requirements 1.5
     */
    it('should parse tool_calls into standardized ToolCall format', async () => {
      // Feature: llm-provider-implementation, Property 2: OpenAI Response Parsing
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1, maxLength: 30 }).filter(s => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s)),
          fc.dictionary(
            fc.string({ minLength: 1, maxLength: 20 }).filter(s => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s)),
            fc.oneof(fc.string(), fc.integer(), fc.boolean())
          ),
          async (toolName, toolArgs) => {
            const toolCallId = `call_${Math.random().toString(36).substr(2, 9)}`;
            
            mockFetch.mockResolvedValueOnce({
              ok: true,
              status: 200,
              headers: new Map([['content-type', 'application/json']]),
              json: async () => ({
                id: 'chatcmpl-test',
                object: 'chat.completion',
                created: Date.now(),
                model: 'gpt-4o',
                choices: [{
                  index: 0,
                  message: {
                    role: 'assistant',
                    content: null,
                    tool_calls: [{
                      id: toolCallId,
                      type: 'function',
                      function: {
                        name: toolName,
                        arguments: JSON.stringify(toolArgs),
                      },
                    }],
                  },
                  finish_reason: 'tool_calls',
                }],
                usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
              }),
            });

            const result = await provider.chat({ 
              messages: [{ role: 'user', content: 'test' }] 
            });

            expect(result.message.toolCalls).toBeDefined();
            expect(result.message.toolCalls).toHaveLength(1);
            expect(result.message.toolCalls![0].id).toBe(toolCallId);
            expect(result.message.toolCalls![0].name).toBe(toolName);
            expect(result.message.toolCalls![0].arguments).toEqual(toolArgs);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 2.3: Finish reason is correctly mapped
     * For any valid finish_reason, it should be mapped to the normalized enum
     * Validates: Requirements 1.3
     */
    it('should map finish_reason to normalized finishReason enum', async () => {
      // Feature: llm-provider-implementation, Property 2: OpenAI Response Parsing
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom('stop', 'length', 'tool_calls'),
          async (finishReason) => {
            mockFetch.mockResolvedValueOnce({
              ok: true,
              status: 200,
              headers: new Map([['content-type', 'application/json']]),
              json: async () => ({
                id: 'chatcmpl-test',
                object: 'chat.completion',
                created: Date.now(),
                model: 'gpt-4o',
                choices: [{
                  index: 0,
                  message: { role: 'assistant', content: 'test' },
                  finish_reason: finishReason,
                }],
                usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
              }),
            });

            const result = await provider.chat({ 
              messages: [{ role: 'user', content: 'test' }] 
            });

            expect(result.finishReason).toBe(finishReason);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 2.4: Token usage is correctly normalized
     * For any valid usage data, it should be normalized to promptTokens, completionTokens, totalTokens
     */
    it('should normalize token usage correctly', async () => {
      // Feature: llm-provider-implementation, Property 2: OpenAI Response Parsing
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 10000 }),
          fc.integer({ min: 1, max: 10000 }),
          async (promptTokens, completionTokens) => {
            const totalTokens = promptTokens + completionTokens;
            
            mockFetch.mockResolvedValueOnce({
              ok: true,
              status: 200,
              headers: new Map([['content-type', 'application/json']]),
              json: async () => ({
                id: 'chatcmpl-test',
                object: 'chat.completion',
                created: Date.now(),
                model: 'gpt-4o',
                choices: [{
                  index: 0,
                  message: { role: 'assistant', content: 'test' },
                  finish_reason: 'stop',
                }],
                usage: {
                  prompt_tokens: promptTokens,
                  completion_tokens: completionTokens,
                  total_tokens: totalTokens,
                },
              }),
            });

            const result = await provider.chat({ 
              messages: [{ role: 'user', content: 'test' }] 
            });

            expect(result.usage).toBeDefined();
            expect(result.usage!.promptTokens).toBe(promptTokens);
            expect(result.usage!.completionTokens).toBe(completionTokens);
            expect(result.usage!.totalTokens).toBe(totalTokens);
          }
        ),
        { numRuns: 100 }
      );
    });
  });
});
