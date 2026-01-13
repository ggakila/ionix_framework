/**
 * OpenAI Client for Atomic Agents
 * 
 * Provides a simple, production-ready LLM client for OpenAI models.
 * 
 * @example
 * ```typescript
 * import { createOpenAIClient, AtomicAgent } from '@ggakila/ionix-framework/atomic';
 * 
 * const client = createOpenAIClient({ apiKey: process.env.OPENAI_API_KEY });
 * const agent = new AtomicAgent({ client, model: 'gpt-4' });
 * ```
 */

import { LLMClient, LLMChatParams, LLMChatResponse, LLMChatChunk } from '../agent/AgentConfig';

export interface OpenAIClientConfig {
  apiKey: string;
  baseUrl?: string;
  organization?: string;
  timeout?: number;
  maxRetries?: number;
}

interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
  name?: string;
}

interface OpenAIRequest {
  model: string;
  messages: OpenAIMessage[];
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
  response_format?: { type: 'json_object' | 'text' };
  tools?: Array<{
    type: 'function';
    function: { name: string; description: string; parameters: Record<string, unknown> };
  }>;
  stream?: boolean;
}

interface OpenAIResponse {
  id: string;
  choices: Array<{
    index: number;
    message: OpenAIMessage;
    finish_reason: string;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

/**
 * OpenAI LLM Client implementation
 */
export class OpenAIClient implements LLMClient {
  private config: OpenAIClientConfig;
  private baseUrl: string;

  constructor(config: OpenAIClientConfig) {
    if (!config.apiKey) {
      throw new Error('OpenAI API key is required');
    }
    this.config = config;
    this.baseUrl = config.baseUrl || 'https://api.openai.com/v1';
  }

  async chat(params: LLMChatParams): Promise<LLMChatResponse> {
    const request = this.buildRequest(params);
    
    const response = await this.makeRequest<OpenAIResponse>('/chat/completions', request);
    
    return this.parseResponse(response);
  }

  async *chatStream(params: LLMChatParams): AsyncIterable<LLMChatChunk> {
    const request = this.buildRequest(params);
    request.stream = true;

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(request),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(`OpenAI API error: ${response.status} - ${JSON.stringify(error)}`);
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
          if (data === '[DONE]') return;

          try {
            const chunk = JSON.parse(data);
            const choice = chunk.choices?.[0];
            if (choice?.delta?.content) {
              yield {
                content: choice.delta.content,
                finishReason: choice.finish_reason ? this.mapFinishReason(choice.finish_reason) : undefined,
              };
            }
          } catch {
            // Skip malformed chunks
          }
        }
      }
    }
  }

  private buildRequest(params: LLMChatParams): OpenAIRequest {
    const request: OpenAIRequest = {
      model: params.model,
      messages: params.messages.map(m => ({
        role: m.role,
        content: m.content,
        ...(m.name && { name: m.name }),
        ...(m.toolCallId && { tool_call_id: m.toolCallId }),
      })),
    };

    if (params.temperature !== undefined) request.temperature = params.temperature;
    if (params.maxTokens !== undefined) request.max_tokens = params.maxTokens;
    if (params.topP !== undefined) request.top_p = params.topP;
    
    if (params.responseFormat) {
      request.response_format = { type: params.responseFormat.type };
    }

    if (params.tools && params.tools.length > 0) {
      request.tools = params.tools;
    }

    return request;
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
          
          // Don't retry on auth errors
          if (response.status === 401 || response.status === 403) {
            throw new Error(`OpenAI authentication failed: ${JSON.stringify(error)}`);
          }
          
          // Retry on rate limits and server errors
          if (response.status === 429 || response.status >= 500) {
            lastError = new Error(`OpenAI API error: ${response.status}`);
            await this.delay(Math.pow(2, attempt) * 1000);
            continue;
          }
          
          throw new Error(`OpenAI API error: ${response.status} - ${JSON.stringify(error)}`);
        }

        return await response.json() as T;
      } catch (error) {
        lastError = error as Error;
        if ((error as Error).name === 'AbortError') {
          throw new Error('OpenAI request timed out');
        }
        if (attempt < maxRetries - 1) {
          await this.delay(Math.pow(2, attempt) * 1000);
        }
      }
    }

    throw lastError || new Error('OpenAI request failed');
  }

  private getHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${this.config.apiKey}`,
    };
    
    if (this.config.organization) {
      headers['OpenAI-Organization'] = this.config.organization;
    }
    
    return headers;
  }

  private parseResponse(response: OpenAIResponse): LLMChatResponse {
    const choice = response.choices[0];
    
    const result: LLMChatResponse = {
      content: choice.message.content || '',
      finishReason: this.mapFinishReason(choice.finish_reason),
    };

    if (response.usage) {
      result.usage = {
        promptTokens: response.usage.prompt_tokens,
        completionTokens: response.usage.completion_tokens,
        totalTokens: response.usage.total_tokens,
      };
    }

    if (choice.message.tool_calls) {
      result.toolCalls = choice.message.tool_calls.map(tc => ({
        id: tc.id,
        type: 'function' as const,
        function: {
          name: tc.function.name,
          arguments: tc.function.arguments,
        },
      }));
    }

    return result;
  }

  private mapFinishReason(reason: string): LLMChatResponse['finishReason'] {
    switch (reason) {
      case 'stop': return 'stop';
      case 'length': return 'length';
      case 'tool_calls': return 'tool_calls';
      case 'content_filter': return 'content_filter';
      default: return 'stop';
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

/**
 * Create an OpenAI client with minimal configuration
 */
export function createOpenAIClient(config: OpenAIClientConfig): OpenAIClient {
  return new OpenAIClient(config);
}
