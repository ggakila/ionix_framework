/**
 * Property-Based Tests for Streaming Response Parsing
 * Feature: llm-provider-implementation
 * 
 * Property 6: Streaming Response Parsing
 * 
 * Validates: Requirements 1.6, 2.5, 3.4
 */

import * as fc from 'fast-check';

/**
 * SSE (Server-Sent Events) parser for OpenAI/Anthropic format
 */
function parseSSEChunk(chunk: string): string[] {
  const events: string[] = [];
  const lines = chunk.split('\n');
  
  for (const line of lines) {
    if (line.startsWith('data: ')) {
      const data = line.slice(6).trim();
      if (data && data !== '[DONE]') {
        events.push(data);
      }
    }
  }
  
  return events;
}

/**
 * NDJSON parser for Ollama format
 */
function parseNDJSONChunk(chunk: string): string[] {
  const events: string[] = [];
  const lines = chunk.split('\n');
  
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed) {
      events.push(trimmed);
    }
  }
  
  return events;
}

/**
 * Simulates OpenAI streaming chunk format
 */
function createOpenAIStreamChunk(content: string, finishReason?: string): string {
  const chunk = {
    id: 'chatcmpl-test',
    object: 'chat.completion.chunk',
    created: Date.now(),
    model: 'gpt-4o',
    choices: [{
      index: 0,
      delta: { content },
      finish_reason: finishReason || null,
    }],
  };
  return `data: ${JSON.stringify(chunk)}\n\n`;
}

/**
 * Simulates Anthropic streaming chunk format
 */
function createAnthropicStreamChunk(text: string, type: string = 'content_block_delta'): string {
  const event = {
    type,
    index: 0,
    delta: type === 'content_block_delta' ? { type: 'text_delta', text } : { stop_reason: 'end_turn' },
  };
  return `data: ${JSON.stringify(event)}\n\n`;
}

/**
 * Simulates Ollama streaming chunk format (NDJSON)
 */
function createOllamaStreamChunk(content: string, done: boolean = false): string {
  const chunk = {
    model: 'llama3.2',
    message: { role: 'assistant', content },
    done,
  };
  return JSON.stringify(chunk) + '\n';
}

describe('Streaming Response Parsing Properties', () => {
  describe('Property 6: Streaming Response Parsing', () => {
    // Arbitrary for valid text content (no control characters)
    const validTextContent = fc.string({ minLength: 0, maxLength: 100 })
      .filter(s => !/[\x00-\x1f]/.test(s) && !s.includes('\n'));

    // Arbitrary for word-like tokens
    const wordToken = fc.string({ minLength: 1, maxLength: 20 })
      .filter(s => /^[a-zA-Z0-9 .,!?]+$/.test(s));

    /**
     * Property 6.1: SSE parser extracts data from valid SSE format
     * Validates: Requirement 1.6 (OpenAI streaming)
     */
    it('should parse valid SSE chunks correctly', () => {
      // Feature: llm-provider-implementation, Property 6: Streaming Response Parsing
      fc.assert(
        fc.property(
          validTextContent,
          (content) => {
            const sseChunk = `data: {"content":"${content}"}\n\n`;
            const events = parseSSEChunk(sseChunk);
            
            expect(events.length).toBe(1);
            expect(events[0]).toContain(content);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 6.2: SSE parser handles multiple events in one chunk
     * Validates: Requirement 1.6
     */
    it('should parse multiple SSE events in one chunk', () => {
      // Feature: llm-provider-implementation, Property 6: Streaming Response Parsing
      fc.assert(
        fc.property(
          fc.array(wordToken, { minLength: 1, maxLength: 5 }),
          (tokens) => {
            const sseChunk = tokens
              .map(t => `data: {"token":"${t}"}\n`)
              .join('\n');
            
            const events = parseSSEChunk(sseChunk);
            
            expect(events.length).toBe(tokens.length);
            tokens.forEach((token, i) => {
              expect(events[i]).toContain(token);
            });
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 6.3: SSE parser ignores [DONE] marker
     * Validates: Requirement 1.6
     */
    it('should ignore [DONE] marker in SSE stream', () => {
      // Feature: llm-provider-implementation, Property 6: Streaming Response Parsing
      fc.assert(
        fc.property(
          wordToken,
          (content) => {
            const sseChunk = `data: {"content":"${content}"}\n\ndata: [DONE]\n\n`;
            const events = parseSSEChunk(sseChunk);
            
            expect(events.length).toBe(1);
            expect(events[0]).toContain(content);
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 6.4: NDJSON parser extracts lines correctly
     * Validates: Requirement 3.4 (Ollama streaming)
     */
    it('should parse valid NDJSON chunks correctly', () => {
      // Feature: llm-provider-implementation, Property 6: Streaming Response Parsing
      fc.assert(
        fc.property(
          validTextContent,
          (content) => {
            const ndjsonChunk = `{"content":"${content}"}\n`;
            const events = parseNDJSONChunk(ndjsonChunk);
            
            expect(events.length).toBe(1);
            expect(events[0]).toContain(content);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property 6.5: NDJSON parser handles multiple lines
     * Validates: Requirement 3.4
     */
    it('should parse multiple NDJSON lines', () => {
      // Feature: llm-provider-implementation, Property 6: Streaming Response Parsing
      fc.assert(
        fc.property(
          fc.array(wordToken, { minLength: 1, maxLength: 5 }),
          (tokens) => {
            const ndjsonChunk = tokens
              .map(t => `{"token":"${t}"}`)
              .join('\n');
            
            const events = parseNDJSONChunk(ndjsonChunk);
            
            expect(events.length).toBe(tokens.length);
            tokens.forEach((token, i) => {
              expect(events[i]).toContain(token);
            });
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 6.6: OpenAI stream chunks are valid JSON
     * Validates: Requirement 1.6
     */
    it('should create valid OpenAI stream chunks', () => {
      // Feature: llm-provider-implementation, Property 6: Streaming Response Parsing
      fc.assert(
        fc.property(
          wordToken,
          fc.option(fc.constantFrom('stop', 'length', 'tool_calls'), { nil: undefined }),
          (content, finishReason) => {
            const chunk = createOpenAIStreamChunk(content, finishReason);
            const events = parseSSEChunk(chunk);
            
            expect(events.length).toBe(1);
            
            const parsed = JSON.parse(events[0]);
            expect(parsed.choices[0].delta.content).toBe(content);
            expect(parsed.choices[0].finish_reason).toBe(finishReason || null);
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 6.7: Anthropic stream chunks are valid JSON
     * Validates: Requirement 2.5
     */
    it('should create valid Anthropic stream chunks', () => {
      // Feature: llm-provider-implementation, Property 6: Streaming Response Parsing
      fc.assert(
        fc.property(
          wordToken,
          (text) => {
            const chunk = createAnthropicStreamChunk(text);
            const events = parseSSEChunk(chunk);
            
            expect(events.length).toBe(1);
            
            const parsed = JSON.parse(events[0]);
            expect(parsed.type).toBe('content_block_delta');
            expect(parsed.delta.text).toBe(text);
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 6.8: Ollama stream chunks are valid JSON
     * Validates: Requirement 3.4
     */
    it('should create valid Ollama stream chunks', () => {
      // Feature: llm-provider-implementation, Property 6: Streaming Response Parsing
      fc.assert(
        fc.property(
          wordToken,
          fc.boolean(),
          (content, done) => {
            const chunk = createOllamaStreamChunk(content, done);
            const events = parseNDJSONChunk(chunk);
            
            expect(events.length).toBe(1);
            
            const parsed = JSON.parse(events[0]);
            expect(parsed.message.content).toBe(content);
            expect(parsed.done).toBe(done);
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 6.9: Concatenating stream chunks produces complete response
     * Validates: Requirements 1.6, 2.5, 3.4
     */
    it('should concatenate stream chunks to produce complete response', () => {
      // Feature: llm-provider-implementation, Property 6: Streaming Response Parsing
      fc.assert(
        fc.property(
          fc.array(wordToken, { minLength: 1, maxLength: 10 }),
          (tokens) => {
            // Simulate OpenAI streaming
            const chunks = tokens.map((t, i) => 
              createOpenAIStreamChunk(t, i === tokens.length - 1 ? 'stop' : undefined)
            );
            
            let fullContent = '';
            for (const chunk of chunks) {
              const events = parseSSEChunk(chunk);
              for (const event of events) {
                const parsed = JSON.parse(event);
                fullContent += parsed.choices[0].delta.content || '';
              }
            }
            
            expect(fullContent).toBe(tokens.join(''));
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 6.10: Empty chunks are handled gracefully
     * Validates: Requirements 1.6, 2.5, 3.4
     */
    it('should handle empty chunks gracefully', () => {
      // Feature: llm-provider-implementation, Property 6: Streaming Response Parsing
      const emptySSE = 'data: \n\n';
      const emptyNDJSON = '\n\n';
      
      const sseEvents = parseSSEChunk(emptySSE);
      const ndjsonEvents = parseNDJSONChunk(emptyNDJSON);
      
      expect(sseEvents.length).toBe(0);
      expect(ndjsonEvents.length).toBe(0);
    });

    /**
     * Property 6.11: Partial chunks don't cause errors
     * Validates: Requirements 1.6, 2.5, 3.4
     */
    it('should handle partial/incomplete chunks', () => {
      // Feature: llm-provider-implementation, Property 6: Streaming Response Parsing
      fc.assert(
        fc.property(
          wordToken,
          (content) => {
            // Partial SSE (no trailing newlines)
            const partialSSE = `data: {"content":"${content}"}`;
            const sseEvents = parseSSEChunk(partialSSE);
            
            // Should still parse the data line
            expect(sseEvents.length).toBe(1);
            
            // Partial NDJSON (no trailing newline)
            const partialNDJSON = `{"content":"${content}"}`;
            const ndjsonEvents = parseNDJSONChunk(partialNDJSON);
            
            expect(ndjsonEvents.length).toBe(1);
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property 6.12: Stream parsing preserves order
     * Validates: Requirements 1.6, 2.5, 3.4
     */
    it('should preserve order of streamed tokens', () => {
      // Feature: llm-provider-implementation, Property 6: Streaming Response Parsing
      fc.assert(
        fc.property(
          fc.array(fc.integer({ min: 0, max: 999 }), { minLength: 2, maxLength: 10 }),
          (numbers) => {
            // Create ordered chunks
            const chunks = numbers.map(n => createOllamaStreamChunk(String(n)));
            const combined = chunks.join('');
            
            const events = parseNDJSONChunk(combined);
            const parsedNumbers = events.map(e => {
              const parsed = JSON.parse(e);
              return parseInt(parsed.message.content, 10);
            });
            
            expect(parsedNumbers).toEqual(numbers);
          }
        ),
        { numRuns: 50 }
      );
    });
  });
});
