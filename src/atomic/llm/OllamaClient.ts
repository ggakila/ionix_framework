/**
 * Ollama Client for Atomic Agents
 * 
 * Provides a simple, production-ready LLM client for local Ollama models.
 * 
 * @example
 * ```typescript
 * import { createOllamaClient, AtomicAgent } from '@ggakila/ionix-framework/atomic';
 * 
 * const client = createOllamaClient(); // Uses localhost:11434 by default
 * const agent = new AtomicAgent({ client, model: 'llama3.2' });
 * ```
 */

import { LLMClient, LLMChatParams, LLMChatResponse, LLMChatChunk } from '../agent/AgentConfig';

export interface OllamaClientConfig {
  baseUrl?: string;
  timeout?: number;
}

interface OllamaMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface OllamaRequest {
  model: string;
  messages: OllamaMessage[];
  stream?: boolean;
  format?: 'json';
  options?: {
    temperature?: number;
    num_predict?: number;
    top_p?: number;
  };
}

interface OllamaResponse {
  model: string;
  message: OllamaMessage;
  done: boolean;
  total_duration?: number;
  prompt_eval_count?: number;
  eval_count?: number;
}

/**
 * Ollama LLM Client implementation
 */
export class OllamaClient implements LLMClient {
  private config: OllamaClientConfig;
  private baseUrl: string;

  constructor(config: OllamaClientConfig = {}) {
    this.config = config;
    this.baseUrl = config.baseUrl || 'http://localhost:11434';
  }

  async chat(params: LLMChatParams): Promise<LLMChatResponse> {
    const request = this.buildRequest(params);
    
    const response = await this.makeRequest<OllamaResponse>('/api/chat', request);
    
    return this.parseResponse(response);
  }

  async *chatStream(params: LLMChatParams): AsyncIterable<LLMChatChunk> {
    const request = this.buildRequest(params);
    request.stream = true;

    const response = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });

    if (!response.ok) {
      const error = await response.text().catch(() => '');
      throw new Error(`Ollama API error: ${response.status} - ${error}`);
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
        if (!line.trim()) continue;

        try {
          const chunk = JSON.parse(line) as OllamaResponse;
          
          yield {
            content: chunk.message?.content || '',
            finishReason: chunk.done ? 'stop' : undefined,
          };
        } catch {
          // Skip malformed chunks
        }
      }
    }
  }

  /**
   * List available models from Ollama
   */
  async listModels(): Promise<string[]> {
    const response = await fetch(`${this.baseUrl}/api/tags`);
    
    if (!response.ok) {
      throw new Error(`Failed to list Ollama models: ${response.status}`);
    }
    
    const data = await response.json() as { models?: Array<{ name: string }> };
    return data.models?.map(m => m.name) || [];
  }

  /**
   * Check if Ollama server is running
   */
  async isAvailable(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`, {
        signal: AbortSignal.timeout(5000),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  private buildRequest(params: LLMChatParams): OllamaRequest {
    const request: OllamaRequest = {
      model: params.model,
      messages: params.messages.map(m => ({
        role: m.role === 'tool' ? 'user' : m.role as OllamaMessage['role'],
        content: m.content,
      })),
      stream: false,
    };

    // Enable JSON mode if requested
    if (params.responseFormat?.type === 'json_object') {
      request.format = 'json';
    }

    const options: OllamaRequest['options'] = {};
    if (params.temperature !== undefined) options.temperature = params.temperature;
    if (params.maxTokens !== undefined) options.num_predict = params.maxTokens;
    if (params.topP !== undefined) options.top_p = params.topP;
    
    if (Object.keys(options).length > 0) {
      request.options = options;
    }

    return request;
  }

  private async makeRequest<T>(endpoint: string, body: unknown): Promise<T> {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.config.timeout ?? 120000);

      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (!response.ok) {
        const error = await response.text().catch(() => '');
        throw new Error(`Ollama API error: ${response.status} - ${error}`);
      }

      return await response.json() as T;
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        throw new Error('Ollama request timed out');
      }
      
      // Check for connection errors
      if ((error as Error).message?.includes('fetch failed') || 
          (error as Error).message?.includes('ECONNREFUSED')) {
        throw new Error(
          `Cannot connect to Ollama server at ${this.baseUrl}. ` +
          `Make sure Ollama is running (try 'ollama serve').`
        );
      }
      
      throw error;
    }
  }

  private parseResponse(response: OllamaResponse): LLMChatResponse {
    const result: LLMChatResponse = {
      content: response.message.content,
      finishReason: 'stop',
    };

    if (response.prompt_eval_count !== undefined) {
      result.usage = {
        promptTokens: response.prompt_eval_count || 0,
        completionTokens: response.eval_count || 0,
        totalTokens: (response.prompt_eval_count || 0) + (response.eval_count || 0),
      };
    }

    return result;
  }
}

/**
 * Create an Ollama client with minimal configuration
 */
export function createOllamaClient(config: OllamaClientConfig = {}): OllamaClient {
  return new OllamaClient(config);
}
