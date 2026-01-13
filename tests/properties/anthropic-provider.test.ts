/**
 * Property-Based Tests for Anthropic Provider
 * Feature: llm-provider-implementation
 * 
 * Property 3: Anthropic Request Formatting
 * Property 4: Anthropic Response Parsing
 * 
 * Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.6, 6.2
 */

import * as fc from 'fast-check';
import { AnthropicProvider } from '../../src/llm/LLMProvider';
import { ChatMessage } from '../../src/types/agent';
import { ToolSpec } from '../../src/types/tool';

// Mock fetch globally
const mockFetch = jest.fn();
global.fetch = mockFetch;

describe('Anthropic Provider Properties', () => {
  let provider: AnthropicProvider;
  let capturedRequest: { url: string; options: RequestInit } | null = null;

  beforeEach(() => {
    mockFetch.mockReset();
    capturedRequest = null;
    provider = new AnthropicProvider({ 
      name: 'anthropic', 
      apiKey: 'sk-ant-test-key-12345' 
    });

    // Capture request details
    mockFetch.mockImplementation(async (url: string, options: RequestInit) => {
      capturedRequest = { url, options };
      return {
        ok: true,
        status: 200,
        headers: new Map([['content-type', 'application/json']]),
        json: async () => ({
          id: 'msg-test',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text: 'Test response' }],
          model: 'claude-3-5-sonnet-20241022',
          stop_reason: 'end_turn',
          usage: { input_tokens: 10, output_tokens: 20 },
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
          })
        ),
      }),
      { nil: undefined }
    ),
  });

  describe('Property 3: Anthropic Request Formatting', () => {
    /**
     * Property 3.1: x-api-key header is correctly set
     * For any valid API key, the request should include x-api-key header
     * Validates: Requirements 2.1
     */
    it('should include x-api-key header for authentication', async () => {
      // Feature: llm-provider-implementation, Property 3: Anthropic Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(validMessage, { minLength: 1, maxLength: 5 }),
          async (messages) => {
            await provider.chat({ messages: messages as ChatMessage[] });

            expect(capturedRequest).not.toBeNull();
            const headers = capturedRequest!.options.headers as Record<string, string>;
            expect(headers['x-api-key']).toBe('sk-ant-test-key-12345');
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 3.2: anthropic-version header is included
     * Validates: Requirements 2.1
     */
    it('should include anthropic-version header', async () => {
      // Feature: llm-provider-implementation, Property 3: Anthropic Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(validMessage, { minLength: 1, maxLength: 5 }),
          async (messages) => {
            await provider.chat({ messages: messages as ChatMessage[] });

            expect(capturedRequest).not.toBeNull();
            const headers = capturedRequest!.options.headers as Record<string, string>;
            expect(headers['anthropic-version']).toBe('2023-06-01');
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 3.3: System messages are extracted to system parameter
     * For any messages with a system message, it should be extracted and passed as system parameter
     * Validates: Requirements 2.3
     */
    it('should extract system messages to system parameter', async () => {
      // Feature: llm-provider-implementation, Property 3: Anthropic Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1, maxLength: 200 }),
          fc.array(
            fc.record({
              role: fc.constantFrom('user', 'assistant') as fc.Arbitrary<'user' | 'assistant'>,
              content: fc.string({ minLength: 1, maxLength: 200 }),
            }),
            { minLength: 1, maxLength: 3 }
          ),
          async (systemContent, otherMessages) => {
            const messages: ChatMessage[] = [
              { role: 'system', content: systemContent },
              ...otherMessages,
            ];

            await provider.chat({ messages });

            expect(capturedRequest).not.toBeNull();
            const body = JSON.parse(capturedRequest!.options.body as string);
            
            // System message should be in system parameter
            expect(body.system).toBe(systemContent);
            
            // System message should not be in messages array
            const hasSystemInMessages = body.messages.some((m: any) => m.role === 'system');
            expect(hasSystemInMessages).toBe(false);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 3.4: Messages are converted to Anthropic format (user/assistant only)
     * Validates: Requirements 2.2
     */
    it('should convert messages to Anthropic format with user/assistant roles', async () => {
      // Feature: llm-provider-implementation, Property 3: Anthropic Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(
            fc.record({
              role: fc.constantFrom('user', 'assistant') as fc.Arbitrary<'user' | 'assistant'>,
              content: fc.string({ minLength: 1, maxLength: 200 }),
            }),
            { minLength: 1, maxLength: 5 }
          ),
          async (messages) => {
            await provider.chat({ messages: messages as ChatMessage[] });

            expect(capturedRequest).not.toBeNull();
            const body = JSON.parse(capturedRequest!.options.body as string);
            
            // All messages should have user or assistant role
            for (const msg of body.messages) {
              expect(['user', 'assistant']).toContain(msg.role);
            }
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 3.5: Tools are formatted according to Anthropic schema
     * Validates: Requirements 2.2
     */
    it('should format tools according to Anthropic schema', async () => {
      // Feature: llm-provider-implementation, Property 3: Anthropic Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(validMessage.filter(m => m.role !== 'system'), { minLength: 1, maxLength: 3 }),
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
              expect(formattedTool.name).toBe(tools[i].name);
              expect(formattedTool.description).toBe(tools[i].description || '');
              expect(formattedTool.input_schema).toBeDefined();
            }
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 3.6: max_tokens is always included (required by Anthropic)
     */
    it('should always include max_tokens in request', async () => {
      // Feature: llm-provider-implementation, Property 3: Anthropic Request Formatting
      await fc.assert(
        fc.asyncProperty(
          fc.array(validMessage.filter(m => m.role !== 'system'), { minLength: 1, maxLength: 3 }),
          async (messages) => {
            await provider.chat({ messages: messages as ChatMessage[] });

            expect(capturedRequest).not.toBeNull();
            const body = JSON.parse(capturedRequest!.options.body as string);
            
            expect(body.max_tokens).toBeDefined();
            expect(typeof body.max_tokens).toBe('number');
            expect(body.max_tokens).toBeGreaterThan(0);
          }
        ),
        { numRuns: 100 }
      );
    });
  });

  describe('Property 4: Anthropic Response Parsing', () => {
    /**
     * Property 4.1: Text content is correctly extracted from content blocks
     * Validates: Requirements 2.4
     */
    it('should extract text content from content blocks', async () => {
      // Feature: llm-provider-implementation, Property 4: Anthropic Response Parsing
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1, maxLength: 500 }),
          async (responseContent) => {
            mockFetch.mockResolvedValueOnce({
              ok: true,
              status: 200,
              headers: new Map([['content-type', 'application/json']]),
              json: async () => ({
                id: 'msg-test',
                type: 'message',
                role: 'assistant',
                content: [{ type: 'text', text: responseContent }],
                model: 'claude-3-5-sonnet-20241022',
                stop_reason: 'end_turn',
                usage: { input_tokens: 10, output_tokens: 20 },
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
     * Property 4.2: tool_use blocks are parsed into standardized ToolCall format
     * Validates: Requirements 2.4
     */
    it('should parse tool_use blocks into standardized ToolCall format', async () => {
      // Feature: llm-provider-implementation, Property 4: Anthropic Response Parsing
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1, maxLength: 30 }).filter(s => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s)),
          fc.dictionary(
            fc.string({ minLength: 1, maxLength: 20 }).filter(s => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s)),
            fc.oneof(fc.string(), fc.integer(), fc.boolean())
          ),
          async (toolName, toolInput) => {
            const toolUseId = `toolu_${Math.random().toString(36).substr(2, 9)}`;
            
            mockFetch.mockResolvedValueOnce({
              ok: true,
              status: 200,
              headers: new Map([['content-type', 'application/json']]),
              json: async () => ({
                id: 'msg-test',
                type: 'message',
                role: 'assistant',
                content: [
                  { type: 'text', text: 'I will use a tool' },
                  {
                    type: 'tool_use',
                    id: toolUseId,
                    name: toolName,
                    input: toolInput,
                  },
                ],
                model: 'claude-3-5-sonnet-20241022',
                stop_reason: 'tool_use',
                usage: { input_tokens: 10, output_tokens: 20 },
              }),
            });

            const result = await provider.chat({ 
              messages: [{ role: 'user', content: 'test' }] 
            });

            expect(result.message.toolCalls).toBeDefined();
            expect(result.message.toolCalls).toHaveLength(1);
            expect(result.message.toolCalls![0].id).toBe(toolUseId);
            expect(result.message.toolCalls![0].name).toBe(toolName);
            expect(result.message.toolCalls![0].arguments).toEqual(toolInput);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 4.3: stop_reason is correctly mapped to finishReason
     * Validates: Requirements 2.6
     */
    it('should map stop_reason to normalized finishReason', async () => {
      // Feature: llm-provider-implementation, Property 4: Anthropic Response Parsing
      await fc.assert(
        fc.asyncProperty(
          fc.constantFrom(
            { stopReason: 'end_turn', expected: 'stop' },
            { stopReason: 'max_tokens', expected: 'length' },
            { stopReason: 'tool_use', expected: 'tool_calls' }
          ),
          async ({ stopReason, expected }) => {
            mockFetch.mockResolvedValueOnce({
              ok: true,
              status: 200,
              headers: new Map([['content-type', 'application/json']]),
              json: async () => ({
                id: 'msg-test',
                type: 'message',
                role: 'assistant',
                content: [{ type: 'text', text: 'test' }],
                model: 'claude-3-5-sonnet-20241022',
                stop_reason: stopReason,
                usage: { input_tokens: 10, output_tokens: 20 },
              }),
            });

            const result = await provider.chat({ 
              messages: [{ role: 'user', content: 'test' }] 
            });

            expect(result.finishReason).toBe(expected);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 4.4: Token usage is correctly normalized
     */
    it('should normalize token usage correctly', async () => {
      // Feature: llm-provider-implementation, Property 4: Anthropic Response Parsing
      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 10000 }),
          fc.integer({ min: 1, max: 10000 }),
          async (inputTokens, outputTokens) => {
            mockFetch.mockResolvedValueOnce({
              ok: true,
              status: 200,
              headers: new Map([['content-type', 'application/json']]),
              json: async () => ({
                id: 'msg-test',
                type: 'message',
                role: 'assistant',
                content: [{ type: 'text', text: 'test' }],
                model: 'claude-3-5-sonnet-20241022',
                stop_reason: 'end_turn',
                usage: {
                  input_tokens: inputTokens,
                  output_tokens: outputTokens,
                },
              }),
            });

            const result = await provider.chat({ 
              messages: [{ role: 'user', content: 'test' }] 
            });

            expect(result.usage).toBeDefined();
            expect(result.usage!.promptTokens).toBe(inputTokens);
            expect(result.usage!.completionTokens).toBe(outputTokens);
            expect(result.usage!.totalTokens).toBe(inputTokens + outputTokens);
          }
        ),
        { numRuns: 100 }
      );
    });
  });
});
