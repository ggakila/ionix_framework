/**
 * Gemini Client for Atomic Agents
 * 
 * Provides a simple, production-ready LLM client for Google Gemini models.
 * 
 * @example
 * ```typescript
 * import { createGeminiClient, AtomicAgent } from '@ggakila/ionix-framework/atomic';
 * 
 * const client = createGeminiClient({ apiKey: process.env.GOOGLE_API_KEY });
 * const agent = new AtomicAgent({ client, model: 'gemini-pro' });
 * ```
 */

import { LLMClient, LLMChatParams, LLMChatResponse, LLMChatChunk } from '../agent/AgentConfig';

export interface GeminiClientConfig {
  apiKey: string;
  baseUrl?: string;
  timeout?: number;
  maxRetries?: number;
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
}

interface GeminiRequest {
  contents: GeminiContent[];
  systemInstruction?: { parts: Array<{ text: string }> };
  generationConfig?: {
    temperature?: number;
    maxOutputTokens?: number;
    topP?: number;
    responseMimeType?: string;
  };
}

interface GeminiResponse {
  candidates: Array<{
    content: { parts: Array<{ text: string }> };
    finishReason: string;
  }>;
  usageMetadata?: {
    promptTokenCount: number;
    candidatesTokenCount: number;
    totalTokenCount: number;
  };
}

/**
 * Gemini LLM Client implementation
 */
export class GeminiClient implements LLMClient {
  private config: GeminiClientConfig;
  private baseUrl: string;

  constructor(config: GeminiClientConfig) {
    if (!config.apiKey) {
      throw new Error('Gemini API key is required');
    }
    this.config = config;
    this.baseUrl = config.baseUrl || 'https://generativelanguage.googleapis.com/v1beta';
  }

  async chat(params: LLMChatParams): Promise<LLMChatResponse> {
    const request = this.buildRequest(params);
    const endpoint = `/models/${params.model}:generateContent?key=${this.config.apiKey}`;
    
    const response = await this.makeRequest<GeminiResponse>(endpoint, request);
    
    return this.parseResponse(response);
  }

  async *chatStream(params: LLMChatParams): AsyncIterable<LLMChatChunk> {
    const request = this.buildRequest(params);
    const endpoint = `/models/${params.model}:streamGenerateContent?key=${this.config.apiKey}&alt=sse`;

    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(`Gemini API error: ${response.status} - ${JSON.stringify(error)}`);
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
            const chunk = JSON.parse(data) as GeminiResponse;
            const text = chunk.candidates?.[0]?.content?.parts?.[0]?.text;
            const finishReason = chunk.candidates?.[0]?.finishReason;
            
            if (text) {
              yield {
                content: text,
                finishReason: finishReason ? this.mapFinishReason(finishReason) : undefined,
              };
            }
          } catch {
            // Skip malformed chunks
          }
        }
      }
    }
  }

  private buildRequest(params: LLMChatParams): GeminiRequest {
    // Extract system message
    const systemMessage = params.messages.find(m => m.role === 'system');
    const otherMessages = params.messages.filter(m => m.role !== 'system');

    const request: GeminiRequest = {
      contents: this.convertMessages(otherMessages),
    };

    if (systemMessage) {
      request.systemInstruction = {
        parts: [{ text: systemMessage.content }],
      };
    }

    const generationConfig: GeminiRequest['generationConfig'] = {};
    if (params.temperature !== undefined) generationConfig.temperature = params.temperature;
    if (params.maxTokens !== undefined) generationConfig.maxOutputTokens = params.maxTokens;
    if (params.topP !== undefined) generationConfig.topP = params.topP;
    
    if (params.responseFormat?.type === 'json_object') {
      generationConfig.responseMimeType = 'application/json';
    }

    if (Object.keys(generationConfig).length > 0) {
      request.generationConfig = generationConfig;
    }

    return request;
  }

  private convertMessages(messages: LLMChatParams['messages']): GeminiContent[] {
    return messages.map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));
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
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        clearTimeout(timeout);

        if (!response.ok) {
          const error = await response.json().catch(() => ({}));
          
          if (response.status === 401 || response.status === 403) {
            throw new Error(`Gemini authentication failed: ${JSON.stringify(error)}`);
          }
          
          if (response.status === 429 || response.status >= 500) {
            lastError = new Error(`Gemini API error: ${response.status}`);
            await this.delay(Math.pow(2, attempt) * 1000);
            continue;
          }
          
          throw new Error(`Gemini API error: ${response.status} - ${JSON.stringify(error)}`);
        }

        return await response.json() as T;
      } catch (error) {
        lastError = error as Error;
        if ((error as Error).name === 'AbortError') {
          throw new Error('Gemini request timed out');
        }
        if (attempt < maxRetries - 1) {
          await this.delay(Math.pow(2, attempt) * 1000);
        }
      }
    }

    throw lastError || new Error('Gemini request failed');
  }

  private parseResponse(response: GeminiResponse): LLMChatResponse {
    const candidate = response.candidates[0];
    const text = candidate.content.parts.map(p => p.text).join('');
    
    const result: LLMChatResponse = {
      content: text,
      finishReason: this.mapFinishReason(candidate.finishReason),
    };

    if (response.usageMetadata) {
      result.usage = {
        promptTokens: response.usageMetadata.promptTokenCount,
        completionTokens: response.usageMetadata.candidatesTokenCount,
        totalTokens: response.usageMetadata.totalTokenCount,
      };
    }

    return result;
  }

  private mapFinishReason(reason: string): LLMChatResponse['finishReason'] {
    switch (reason) {
      case 'STOP': return 'stop';
      case 'MAX_TOKENS': return 'length';
      case 'SAFETY': return 'content_filter';
      default: return 'stop';
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

/**
 * Create a Gemini client with minimal configuration
 */
export function createGeminiClient(config: GeminiClientConfig): GeminiClient {
  return new GeminiClient(config);
}
