/**
 * Provider Adapter for Atomic Agents
 * 
 * Bridges existing Ionix LLM providers to the LLMClient interface.
 * Use this if you already have configured LLM providers from the main Ionix framework.
 * 
 * @example
 * ```typescript
 * import { OpenAIProvider } from '@ggakila/ionix-framework';
 * import { createProviderAdapter, AtomicAgent } from '@ggakila/ionix-framework/atomic';
 * 
 * const provider = new OpenAIProvider({ apiKey: process.env.OPENAI_API_KEY, name: 'openai' });
 * const client = createProviderAdapter(provider);
 * const agent = new AtomicAgent({ client, model: 'gpt-4' });
 * ```
 */

import { LLMClient, LLMChatParams, LLMChatResponse, LLMChatChunk } from '../agent/AgentConfig';

/**
 * Interface matching the existing Ionix LLMProvider
 */
export interface LegacyLLMProvider {
  name: string;
  chat(input: LegacyChatInput): Promise<LegacyChatOutput>;
  stream?(input: LegacyChatInput): AsyncIterable<LegacyChatChunk>;
  supportsStreaming(): boolean;
}

export interface LegacyChatInput {
  messages: Array<{
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string;
    toolCalls?: Array<{
      id: string;
      name: string;
      arguments: Record<string, unknown>;
    }>;
    toolCallId?: string;
  }>;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  tools?: Array<{
    name: string;
    description?: string;
    inputSchema?: Record<string, unknown>;
  }>;
  toolChoice?: 'auto' | 'none' | string;
}

export interface LegacyChatOutput {
  message: {
    role: 'assistant';
    content: string;
    toolCalls?: Array<{
      id: string;
      name: string;
      arguments: Record<string, unknown>;
    }>;
  };
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  finishReason: 'stop' | 'length' | 'tool_calls';
}

export interface LegacyChatChunk {
  delta: string;
  finishReason?: 'stop' | 'length' | 'tool_calls';
}

/**
 * Adapter that wraps existing Ionix LLM providers for use with AtomicAgent
 */
export class ProviderAdapter implements LLMClient {
  private provider: LegacyLLMProvider;

  constructor(provider: LegacyLLMProvider) {
    this.provider = provider;
  }

  async chat(params: LLMChatParams): Promise<LLMChatResponse> {
    const input = this.convertParams(params);
    const output = await this.provider.chat(input);
    return this.convertResponse(output);
  }

  async *chatStream(params: LLMChatParams): AsyncIterable<LLMChatChunk> {
    if (!this.provider.stream || !this.provider.supportsStreaming()) {
      // Fallback to non-streaming
      const response = await this.chat(params);
      yield { content: response.content, finishReason: response.finishReason };
      return;
    }

    const input = this.convertParams(params);
    
    for await (const chunk of this.provider.stream(input)) {
      yield {
        content: chunk.delta,
        finishReason: chunk.finishReason,
      };
    }
  }

  private convertParams(params: LLMChatParams): LegacyChatInput {
    const input: LegacyChatInput = {
      messages: params.messages.map(m => ({
        role: m.role,
        content: m.content,
        ...(m.toolCallId && { toolCallId: m.toolCallId }),
      })),
      model: params.model,
    };

    if (params.temperature !== undefined) input.temperature = params.temperature;
    if (params.maxTokens !== undefined) input.maxTokens = params.maxTokens;

    if (params.tools && params.tools.length > 0) {
      input.tools = params.tools.map(t => ({
        name: t.function.name,
        description: t.function.description,
        inputSchema: t.function.parameters,
      }));
    }

    return input;
  }

  private convertResponse(output: LegacyChatOutput): LLMChatResponse {
    const response: LLMChatResponse = {
      content: output.message.content,
      finishReason: output.finishReason,
    };

    if (output.usage) {
      response.usage = output.usage;
    }

    if (output.message.toolCalls) {
      response.toolCalls = output.message.toolCalls.map(tc => ({
        id: tc.id,
        type: 'function' as const,
        function: {
          name: tc.name,
          arguments: JSON.stringify(tc.arguments),
        },
      }));
    }

    return response;
  }
}

/**
 * Create an adapter for an existing Ionix LLM provider
 */
export function createProviderAdapter(provider: LegacyLLMProvider): ProviderAdapter {
  return new ProviderAdapter(provider);
}
