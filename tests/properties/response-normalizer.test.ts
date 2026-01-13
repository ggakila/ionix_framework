/**
 * Property-Based Tests for Response Normalization
 * Feature: llm-provider-implementation
 * 
 * Property 8: Response Normalization Round-Trip
 * 
 * Validates: Requirements 5.1, 5.2, 5.3, 5.4
 */

import * as fc from 'fast-check';
import {
  normalizeOpenAIResponse,
  normalizeAnthropicResponse,
  normalizeOllamaResponse,
  normalizeTokenUsage,
  validateChatOutput,
  OpenAIResponse,
  AnthropicResponse,
  OllamaResponse,
} from '../../src/llm/ResponseNormalizer';

describe('Response Normalization Properties', () => {
  describe('Property 8: Response Normalization Round-Trip', () => {
    // Arbitraries for generating test data
    const validToolName = fc.string({ minLength: 1, maxLength: 30 })
      .filter(s => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s));
    
    const validToolArgs = fc.dictionary(
      fc.string({ minLength: 1, maxLength: 20 }).filter(s => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s)),
      fc.oneof(fc.string(), fc.integer(), fc.boolean())
    );

    const validOpenAIResponse = fc.record({
      id: fc.string({ minLength: 1, maxLength: 50 }),
      object: fc.constant('chat.completion'),
      created: fc.integer({ min: 0 }),
      model: fc.string({ minLength: 1, maxLength: 50 }),
      choices: fc.tuple(
        fc.record({
          index: fc.constant(0),
          message: fc.record({
            role: fc.constant('assistant'),
            content: fc.string({ maxLength: 500 }),
          }),
          finish_reason: fc.constantFrom('stop', 'length', 'tool_calls'),
        })
      ).map(arr => arr),
      usage: fc.option(
        fc.record({
          prompt_tokens: fc.integer({ min: 0, max: 100000 }),
          completion_tokens: fc.integer({ min: 0, max: 100000 }),
          total_tokens: fc.integer({ min: 0, max: 200000 }),
        }),
        { nil: undefined }
      ),
    });

    const validAnthropicResponse = fc.record({
      id: fc.string({ minLength: 1, maxLength: 50 }),
      type: fc.constant('message'),
      role: fc.constant('assistant'),
      content: fc.array(
        fc.record({
          type: fc.constant('text' as const),
          text: fc.string({ maxLength: 500 }),
        }),
        { minLength: 1, maxLength: 3 }
      ),
      model: fc.string({ minLength: 1, maxLength: 50 }),
      stop_reason: fc.constantFrom('end_turn', 'max_tokens', 'tool_use'),
      usage: fc.record({
        input_tokens: fc.integer({ min: 0, max: 100000 }),
        output_tokens: fc.integer({ min: 0, max: 100000 }),
      }),
    });

    const validOllamaResponse = fc.record({
      model: fc.string({ minLength: 1, maxLength: 50 }),
      message: fc.record({
        role: fc.constant('assistant'),
        content: fc.string({ maxLength: 500 }),
      }),
      done: fc.constant(true),
      prompt_eval_count: fc.option(fc.integer({ min: 0, max: 100000 }), { nil: undefined }),
      eval_count: fc.option(fc.integer({ min: 0, max: 100000 }), { nil: undefined }),
    });

    /**
     * Property 8.1: OpenAI response normalization produces valid ChatOutput
     * For any valid OpenAI response, normalizing should produce a valid ChatOutput
     * Validates: Requirements 5.1, 5.2
     */
    it('should normalize OpenAI response to valid ChatOutput', () => {
      // Feature: llm-provider-implementation, Property 8: Response Normalization Round-Trip
      fc.assert(
        fc.property(
          validOpenAIResponse,
          (response) => {
            const normalized = normalizeOpenAIResponse(response as OpenAIResponse);
            
            // Message role should be 'assistant'
            expect(normalized.message.role).toBe('assistant');
            
            // Content should be a string
            expect(typeof normalized.message.content).toBe('string');
            
            // finishReason should be valid
            expect(['stop', 'length', 'tool_calls']).toContain(normalized.finishReason);
            
            // Should pass validation
            expect(validateChatOutput(normalized)).toBe(true);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 8.2: Anthropic response normalization produces valid ChatOutput
     * Validates: Requirements 5.1, 5.2
     */
    it('should normalize Anthropic response to valid ChatOutput', () => {
      // Feature: llm-provider-implementation, Property 8: Response Normalization Round-Trip
      fc.assert(
        fc.property(
          validAnthropicResponse,
          (response) => {
            const normalized = normalizeAnthropicResponse(response as AnthropicResponse);
            
            expect(normalized.message.role).toBe('assistant');
            expect(typeof normalized.message.content).toBe('string');
            expect(['stop', 'length', 'tool_calls']).toContain(normalized.finishReason);
            expect(validateChatOutput(normalized)).toBe(true);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 8.3: Ollama response normalization produces valid ChatOutput
     * Validates: Requirements 5.1, 5.2
     */
    it('should normalize Ollama response to valid ChatOutput', () => {
      // Feature: llm-provider-implementation, Property 8: Response Normalization Round-Trip
      fc.assert(
        fc.property(
          validOllamaResponse,
          (response) => {
            const normalized = normalizeOllamaResponse(response as OllamaResponse);
            
            expect(normalized.message.role).toBe('assistant');
            expect(typeof normalized.message.content).toBe('string');
            expect(['stop', 'length', 'tool_calls']).toContain(normalized.finishReason);
            expect(validateChatOutput(normalized)).toBe(true);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 8.4: Tool calls are correctly parsed from OpenAI response
     * Validates: Requirements 5.3
     */
    it('should correctly parse tool calls from OpenAI response', () => {
      // Feature: llm-provider-implementation, Property 8: Response Normalization Round-Trip
      fc.assert(
        fc.property(
          validToolName,
          validToolArgs,
          (toolName, toolArgs) => {
            const toolCallId = `call_${Math.random().toString(36).substr(2, 9)}`;
            
            const response: OpenAIResponse = {
              id: 'test',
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
            };

            const normalized = normalizeOpenAIResponse(response);
            
            expect(normalized.message.toolCalls).toBeDefined();
            expect(normalized.message.toolCalls).toHaveLength(1);
            expect(normalized.message.toolCalls![0].id).toBe(toolCallId);
            expect(normalized.message.toolCalls![0].name).toBe(toolName);
            expect(normalized.message.toolCalls![0].arguments).toEqual(toolArgs);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 8.5: Token usage is normalized to standard format
     * Validates: Requirements 5.4
     */
    it('should normalize token usage to promptTokens, completionTokens, totalTokens', () => {
      // Feature: llm-provider-implementation, Property 8: Response Normalization Round-Trip
      fc.assert(
        fc.property(
          fc.integer({ min: 0, max: 100000 }),
          fc.integer({ min: 0, max: 100000 }),
          (promptTokens, completionTokens) => {
            // Test OpenAI format
            const openaiUsage = normalizeTokenUsage({
              prompt_tokens: promptTokens,
              completion_tokens: completionTokens,
              total_tokens: promptTokens + completionTokens,
            });
            
            expect(openaiUsage.promptTokens).toBe(promptTokens);
            expect(openaiUsage.completionTokens).toBe(completionTokens);
            expect(openaiUsage.totalTokens).toBe(promptTokens + completionTokens);

            // Test Anthropic format
            const anthropicUsage = normalizeTokenUsage({
              input_tokens: promptTokens,
              output_tokens: completionTokens,
            });
            
            expect(anthropicUsage.promptTokens).toBe(promptTokens);
            expect(anthropicUsage.completionTokens).toBe(completionTokens);
            expect(anthropicUsage.totalTokens).toBe(promptTokens + completionTokens);

            // Test already normalized format
            const normalizedUsage = normalizeTokenUsage({
              promptTokens,
              completionTokens,
              totalTokens: promptTokens + completionTokens,
            });
            
            expect(normalizedUsage.promptTokens).toBe(promptTokens);
            expect(normalizedUsage.completionTokens).toBe(completionTokens);
            expect(normalizedUsage.totalTokens).toBe(promptTokens + completionTokens);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 8.6: Finish reason mapping is consistent
     */
    it('should consistently map finish reasons across providers', () => {
      // Feature: llm-provider-implementation, Property 8: Response Normalization Round-Trip
      fc.assert(
        fc.property(
          fc.constantFrom(
            { openai: 'stop', anthropic: 'end_turn', expected: 'stop' },
            { openai: 'length', anthropic: 'max_tokens', expected: 'length' },
            { openai: 'tool_calls', anthropic: 'tool_use', expected: 'tool_calls' }
          ),
          ({ openai, anthropic, expected }) => {
            const openaiResponse: OpenAIResponse = {
              id: 'test',
              object: 'chat.completion',
              created: Date.now(),
              model: 'gpt-4o',
              choices: [{
                index: 0,
                message: { role: 'assistant', content: 'test' },
                finish_reason: openai,
              }],
            };

            const anthropicResponse: AnthropicResponse = {
              id: 'test',
              type: 'message',
              role: 'assistant',
              content: [{ type: 'text', text: 'test' }],
              model: 'claude-3-5-sonnet',
              stop_reason: anthropic,
              usage: { input_tokens: 10, output_tokens: 20 },
            };

            const normalizedOpenAI = normalizeOpenAIResponse(openaiResponse);
            const normalizedAnthropic = normalizeAnthropicResponse(anthropicResponse);

            expect(normalizedOpenAI.finishReason).toBe(expected);
            expect(normalizedAnthropic.finishReason).toBe(expected);
          }
        ),
        { numRuns: 100 }
      );
    });
  });
});
