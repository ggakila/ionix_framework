/**
 * Anthropic Client for Atomic Agents
 * 
 * Provides a simple, production-ready LLM client for Claude models.
 * 
 * @example
 * ```typescript
 * import { createAnthropicClient, AtomicAgent } from '@ggakila/ionix-framework/atomic';
 * 
 * const client = createAnthropicClient({ apiKey: process.env.ANTHROPIC_API_KEY });
 * const agent = new AtomicAgent({ client, model: 'claude-3-5-sonnet-20241022' });
 * ```
 */

import { LLMClient, LLMChatParams, LLMChatResponse, LLMChatChunk } from '../agent/AgentConfig';

export interface AnthropicClientConfig {
  apiKey: string;
  baseUrl?: string;
  timeout?: number;
  maxRetries?: number;
  anthropicVersion?: string;
}

interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | AnthropicContentBlock[];
}

interface AnthropicContentBlock {
  type: 'text' | 'tool_use' | 'tool_result';
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string;
}

interface AnthropicRequest {
  model: string;
  messages: AnthropicMessage[];
  system?: string;
  max_tokens: number;
  temperature?: number;
  top_p?: number;
  tools?: Array<{
    name: string;
    description: string;
    input_schema: Record<string, unknown>;
  }>;
  stream?: boolean;
}

interface AnthropicResponse {
  id: string;
  type: string;
  role: string;
  content: AnthropicContentBlock[];
  model: string;
  stop_reason: string;
  usage: {
    input_tokens: number;
    output_tokens: number;
  };
}

/**
 * Anthropic LLM Client implementation
 */
export class AnthropicClient implements LLMClient {
  private config: AnthropicClientConfig;
  private baseUrl: string;
  private anthropicVersion: string;

  constructor(config: AnthropicClientConfig) {
    if (!config.apiKey) {
      throw new Error('Anthropic API key is required');
    }
    this.config = config;
    this.baseUrl = config.baseUrl || 'https://api.anthropic.com/v1';
    this.anthropicVersion = config.anthropicVersion || '2023-06-01';
  }

  async chat(params: LLMChatParams): Promise<LLMChatResponse> {
    const request = this.buildRequest(params);
    
    const response = await this.makeRequest<AnthropicResponse>('/messages', request);
    
    return this.parseResponse(response);
  }

  async *chatStream(params: LLMChatParams): AsyncIterable<LLMChatChunk> {
    const request = this.buildRequest(params);
    request.stream = true;

    const response = await fetch(`${this.baseUrl}/messages`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(request),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(`Anthropic API error: ${response.status} - ${JSON.stringify(error)}`);
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error('No response body');

    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6).trim();
          if (!data) continue;

          try {
            const event = JSON.parse(data);
            
            if (event.type === 'content_block_delta' && event.delta?.text) {
              yield {
                content: event.delta.text,
                finishReason: undefined,
              };
            } else if (event.type === 'message_delta' && event.delta?.stop_reason) {
              yield {
                content: '',
                finishReason: this.mapStopReason(event.delta.stop_reason),
              };
            }
          } catch {
            // Skip malformed chunks
          }
        }
      }
    }
  }

  private buildRequest(params: LLMChatParams): AnthropicRequest {
    // Extract system message
    const systemMessage = params.messages.find(m => m.role === 'system');
    const otherMessages = params.messages.filter(m => m.role !== 'system');

    const request: AnthropicRequest = {
      model: params.model,
      messages: this.convertMessages(otherMessages),
      max_tokens: params.maxTokens || 4096,
    };

    if (systemMessage) {
      request.system = systemMessage.content;
    }

    if (params.temperature !== undefined) request.temperature = params.temperature;
    if (params.topP !== undefined) request.top_p = params.topP;

    if (params.tools && params.tools.length > 0) {
      request.tools = params.tools.map(t => ({
        name: t.function.name,
        description: t.function.description,
        input_schema: t.function.parameters,
      }));
    }

    return request;
  }

  private convertMessages(messages: LLMChatParams['messages']): AnthropicMessage[] {
    return messages.map(m => {
      // Handle tool results
      if (m.role === 'tool' && m.toolCallId) {
        return {
          role: 'user' as const,
          content: [{
            type: 'tool_result' as const,
            tool_use_id: m.toolCallId,
            content: m.content,
          }],
        };
      }

      // Regular messages
      return {
        role: m.role === 'assistant' ? 'assistant' as const : 'user' as const,
        content: m.content,
      };
    });
  }

  private async makeRequest<T>(endpoint: string, body: unknown): Promise<T> {
    const maxRetries = this.config.maxRetries ?? 3;
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), this.config.timeout ?? 60000);

        const response = await fetch(`${this.baseUrl}${endpoint}`, {
          method: 'POST',
          headers: this.getHeaders(),
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        clearTimeout(timeout);

        if (!response.ok) {
          const error = await response.json().catch(() => ({}));
          
          if (response.status === 401 || response.status === 403) {
            throw new Error(`Anthropic authentication failed: ${JSON.stringify(error)}`);
          }
          
          if (response.status === 429 || response.status >= 500) {
            lastError = new Error(`Anthropic API error: ${response.status}`);
            await this.delay(Math.pow(2, attempt) * 1000);
            continue;
          }
          
          throw new Error(`Anthropic API error: ${response.status} - ${JSON.stringify(error)}`);
        }

        return await response.json() as T;
      } catch (error) {
        lastError = error as Error;
        if ((error as Error).name === 'AbortError') {
          throw new Error('Anthropic request timed out');
        }
        if (attempt < maxRetries - 1) {
          await this.delay(Math.pow(2, attempt) * 1000);
        }
      }
    }

    throw lastError || new Error('Anthropic request failed');
  }

  private getHeaders(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'x-api-key': this.config.apiKey,
      'anthropic-version': this.anthropicVersion,
    };
  }

  private parseResponse(response: AnthropicResponse): LLMChatResponse {
    const textContent = response.content
      .filter((c): c is AnthropicContentBlock & { type: 'text'; text: string } => 
        c.type === 'text' && typeof c.text === 'string'
      )
      .map(c => c.text)
      .join('');

    const result: LLMChatResponse = {
      content: textContent,
      finishReason: this.mapStopReason(response.stop_reason),
      usage: {
        promptTokens: response.usage.input_tokens,
        completionTokens: response.usage.output_tokens,
        totalTokens: response.usage.input_tokens + response.usage.output_tokens,
      },
    };

    // Parse tool use blocks
    const toolUseBlocks = response.content.filter(
      (c): c is AnthropicContentBlock & { type: 'tool_use' } => c.type === 'tool_use'
    );
    
    if (toolUseBlocks.length > 0) {
      result.toolCalls = toolUseBlocks.map(block => ({
        id: block.id || '',
        type: 'function' as const,
        function: {
          name: block.name || '',
          arguments: JSON.stringify(block.input || {}),
        },
      }));
    }

    return result;
  }

  private mapStopReason(reason: string): LLMChatResponse['finishReason'] {
    switch (reason) {
      case 'end_turn': return 'stop';
      case 'max_tokens': return 'length';
      case 'tool_use': return 'tool_calls';
      default: return 'stop';
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

/**
 * Create an Anthropic client with minimal configuration
 */
export function createAnthropicClient(config: AnthropicClientConfig): AnthropicClient {
  return new AnthropicClient(config);
}
