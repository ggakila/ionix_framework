/**
 * LLM Provider Implementations
 * Real HTTP integrations for OpenAI, Anthropic, and Ollama
 * 
 * Requirements: 1.x, 2.x, 3.x, 5.x, 6.x, 7.x
 */

import {
  LLMProvider,
  ChatInput,
  ChatOutput,
  ChatChunk,
} from '../types/llm';
import { ChatMessage, TokenUsage, ToolCall } from '../types/agent';
import { ToolSpec } from '../types/tool';
import { ExecutionError, ValidationError, TransportError, ErrorCodes } from '../types/error';
import { HTTPClient, LLMError, createHTTPClient } from './HTTPClient';
import { GoogleGenerativeAI } from '@google/generative-ai';

export interface LLMProviderConfig {
  name: string;
  apiKey?: string;
  baseUrl?: string;
  defaultModel?: string;
  timeout?: number;
  maxRetries?: number;
  headers?: Record<string, string>;
}

export abstract class BaseLLMProvider implements LLMProvider {
  abstract name: string;
  protected config: LLMProviderConfig;
  protected httpClient: HTTPClient;

  constructor(config: LLMProviderConfig) {
    this.config = config;
    this.httpClient = createHTTPClient({
      baseUrl: config.baseUrl || '',
      timeout: config.timeout ?? 30000,
      maxRetries: config.maxRetries ?? 3,
      headers: config.headers,
    });
  }

  abstract chat(input: ChatInput): Promise<ChatOutput>;
  
  stream?(input: ChatInput): AsyncIterable<ChatChunk>;
  
  embed?(input: string): Promise<number[]>;

  supportsToolCalling(): boolean {
    return false;
  }

  supportsStreaming(): boolean {
    return false;
  }

  supportsEmbedding(): boolean {
    return false;
  }

  protected validateInput(input: ChatInput): void {
    if (!input.messages || input.messages.length === 0) {
      throw new ValidationError('Messages are required', ErrorCodes.MISSING_REQUIRED_FIELD);
    }

    for (const message of input.messages) {
      if (!message.role || !['system', 'user', 'assistant', 'tool'].includes(message.role)) {
        throw new ValidationError(`Invalid message role: ${message.role}`, ErrorCodes.INVALID_FORMAT);
      }
    }
  }

  protected formatToolsForProvider(tools?: ToolSpec[]): unknown[] {
    if (!tools) return [];
    
    return tools.map(tool => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description || '',
        parameters: tool.inputSchema || { type: 'object', properties: {} },
      },
    }));
  }

  /**
   * Handles API errors and converts them to appropriate error types
   */
  protected handleApiError(error: unknown, provider: string): never {
    if (error instanceof TransportError) {
      // Check for specific error types
      const metadata = error.context?.metadata as Record<string, unknown> | undefined;
      const status = metadata?.status as number | undefined;
      const body = metadata?.body as Record<string, unknown> | undefined;
      
      if (status === 401 || status === 403) {
        throw new LLMError(
          `Authentication failed: Invalid or missing API key`,
          'AUTH_ERROR',
          provider,
          status,
          undefined,
          { originalError: body }
        );
      }
      
      if (status === 429) {
        const retryAfter = metadata?.retryAfter as number | undefined;
        throw new LLMError(
          `Rate limit exceeded`,
          'RATE_LIMIT',
          provider,
          status,
          retryAfter,
          { originalError: body }
        );
      }
      
      if (status === 404) {
        throw new LLMError(
          `Model not found`,
          'MODEL_NOT_FOUND',
          provider,
          status,
          undefined,
          { originalError: body }
        );
      }
      
      throw error;
    }
    
    if (error instanceof ExecutionError || error instanceof ValidationError) {
      throw error;
    }
    
    throw new ExecutionError(
      `${provider} API error: ${(error as Error).message}`,
      'LLM_API_ERROR',
      true
    );
  }
}

// ============================================================================
// OpenAI Provider
// ============================================================================

/**
 * OpenAI API request types
 */
interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
}

interface OpenAIToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

interface OpenAIChatRequest {
  model: string;
  messages: OpenAIMessage[];
  temperature?: number;
  max_tokens?: number;
  tools?: OpenAITool[];
  tool_choice?: 'auto' | 'none' | { type: 'function'; function: { name: string } };
  stream?: boolean;
}

interface OpenAITool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

interface OpenAIChatResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: OpenAIChoice[];
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

interface OpenAIChoice {
  index: number;
  message: OpenAIMessage;
  finish_reason: string;
}

interface OpenAIStreamChunk {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: {
    index: number;
    delta: {
      role?: string;
      content?: string;
      tool_calls?: Array<{
        index: number;
        id?: string;
        type?: string;
        function?: {
          name?: string;
          arguments?: string;
        };
      }>;
    };
    finish_reason: string | null;
  }[];
}

export class OpenAIProvider extends BaseLLMProvider {
  name = 'openai';

  constructor(config: LLMProviderConfig) {
    super({
      ...config,
      baseUrl: config.baseUrl || 'https://api.openai.com/v1',
      defaultModel: config.defaultModel || 'gpt-4o',
    });
    
    // Set up authorization header
    if (config.apiKey) {
      this.httpClient.setHeaders({
        'Authorization': `Bearer ${config.apiKey}`,
      });
    }
  }

  async chat(input: ChatInput): Promise<ChatOutput> {
    this.validateInput(input);

    const model = input.model || this.config.defaultModel || 'gpt-4o';
    const tools = this.formatOpenAITools(input.tools);

    const requestBody: OpenAIChatRequest = {
      model,
      messages: this.formatMessages(input.messages),
      ...(input.temperature !== undefined && { temperature: input.temperature }),
      ...(input.maxTokens && { max_tokens: input.maxTokens }),
      ...(tools.length > 0 && { tools }),
      ...(input.toolChoice && { tool_choice: this.formatToolChoice(input.toolChoice) }),
    };

    try {
      const response = await this.httpClient.post<OpenAIChatResponse>(
        '/chat/completions',
        requestBody
      );
      return this.parseResponse(response.data);
    } catch (error) {
      this.handleApiError(error, 'OpenAI');
    }
  }

  async *stream(input: ChatInput): AsyncIterable<ChatChunk> {
    this.validateInput(input);

    const model = input.model || this.config.defaultModel || 'gpt-4o';
    const tools = this.formatOpenAITools(input.tools);

    const requestBody: OpenAIChatRequest = {
      model,
      messages: this.formatMessages(input.messages),
      stream: true,
      ...(input.temperature !== undefined && { temperature: input.temperature }),
      ...(input.maxTokens && { max_tokens: input.maxTokens }),
      ...(tools.length > 0 && { tools }),
    };

    try {
      const stream = this.httpClient.streamSSE('/chat/completions', requestBody, {
        headers: {
          'Authorization': `Bearer ${this.config.apiKey}`,
        },
      });

      for await (const chunk of stream) {
        try {
          const parsed = JSON.parse(chunk) as OpenAIStreamChunk;
          const choice = parsed.choices[0];
          
          if (choice) {
            yield {
              delta: choice.delta.content || '',
              finishReason: choice.finish_reason 
                ? this.mapFinishReason(choice.finish_reason)
                : undefined,
            };
          }
        } catch {
          // Skip malformed chunks
        }
      }
    } catch (error) {
      this.handleApiError(error, 'OpenAI');
    }
  }

  async embed(input: string): Promise<number[]> {
    const requestBody = {
      model: 'text-embedding-ada-002',
      input,
    };

    try {
      const response = await this.httpClient.post<{
        data: Array<{ embedding: number[] }>;
      }>('/embeddings', requestBody);
      return response.data.data[0].embedding;
    } catch (error) {
      this.handleApiError(error, 'OpenAI');
    }
  }

  supportsToolCalling(): boolean {
    return true;
  }

  supportsStreaming(): boolean {
    return true;
  }

  supportsEmbedding(): boolean {
    return true;
  }

  /**
   * Formats messages for OpenAI API
   */
  formatMessages(messages: ChatMessage[]): OpenAIMessage[] {
    return messages.map(m => ({
      role: m.role,
      content: m.content,
      ...(m.toolCalls && {
        tool_calls: m.toolCalls.map(tc => ({
          id: tc.id,
          type: 'function' as const,
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.arguments),
          },
        })),
      }),
      ...(m.toolCallId && { tool_call_id: m.toolCallId }),
    }));
  }

  /**
   * Formats tools for OpenAI API
   */
  formatOpenAITools(tools?: ToolSpec[]): OpenAITool[] {
    if (!tools) return [];
    
    return tools.map(tool => ({
      type: 'function' as const,
      function: {
        name: tool.name,
        description: tool.description || '',
        parameters: (tool.inputSchema || { type: 'object', properties: {} }) as Record<string, unknown>,
      },
    }));
  }

  /**
   * Formats tool choice for OpenAI API
   */
  private formatToolChoice(choice: string): OpenAIChatRequest['tool_choice'] {
    if (choice === 'auto' || choice === 'none') {
      return choice;
    }
    return { type: 'function', function: { name: choice } };
  }

  /**
   * Parses OpenAI response to ChatOutput
   */
  parseResponse(response: OpenAIChatResponse): ChatOutput {
    const choice = response.choices[0];

    const message: ChatMessage = {
      role: choice.message.role as 'assistant',
      content: choice.message.content || '',
    };

    if (choice.message.tool_calls) {
      message.toolCalls = this.parseToolCalls(choice.message.tool_calls);
    }

    const usage: TokenUsage | undefined = response.usage ? {
      promptTokens: response.usage.prompt_tokens,
      completionTokens: response.usage.completion_tokens,
      totalTokens: response.usage.total_tokens,
    } : undefined;

    return {
      message,
      usage,
      finishReason: this.mapFinishReason(choice.finish_reason),
    };
  }

  /**
   * Parses tool calls from OpenAI response
   */
  parseToolCalls(toolCalls: OpenAIToolCall[]): ToolCall[] {
    return toolCalls.map(tc => ({
      id: tc.id,
      name: tc.function.name,
      arguments: JSON.parse(tc.function.arguments),
    }));
  }

  private mapFinishReason(reason: string): 'stop' | 'length' | 'tool_calls' {
    switch (reason) {
      case 'stop': return 'stop';
      case 'length': return 'length';
      case 'tool_calls': return 'tool_calls';
      default: return 'stop';
    }
  }
}


// ============================================================================
// Anthropic Provider
// ============================================================================

/**
 * Anthropic API types
 */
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

interface AnthropicMessageRequest {
  model: string;
  messages: AnthropicMessage[];
  system?: string;
  max_tokens: number;
  temperature?: number;
  tools?: AnthropicTool[];
  stream?: boolean;
}

interface AnthropicTool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

interface AnthropicMessageResponse {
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

interface AnthropicStreamEvent {
  type: string;
  index?: number;
  delta?: {
    type?: string;
    text?: string;
    stop_reason?: string;
  };
  content_block?: AnthropicContentBlock;
  message?: AnthropicMessageResponse;
}

export class AnthropicProvider extends BaseLLMProvider {
  name = 'anthropic';
  private anthropicVersion: string;

  constructor(config: LLMProviderConfig) {
    super({
      ...config,
      baseUrl: config.baseUrl || 'https://api.anthropic.com/v1',
      defaultModel: config.defaultModel || 'claude-3-5-sonnet-20241022',
    });
    
    this.anthropicVersion = '2023-06-01';
    
    // Set up Anthropic-specific headers
    if (config.apiKey) {
      this.httpClient.setHeaders({
        'x-api-key': config.apiKey,
        'anthropic-version': this.anthropicVersion,
      });
    }
  }

  async chat(input: ChatInput): Promise<ChatOutput> {
    this.validateInput(input);

    const model = input.model || this.config.defaultModel || 'claude-3-5-sonnet-20241022';
    
    // Extract system message and convert other messages
    const { systemMessage, messages } = this.extractSystemMessage(input.messages);
    const tools = this.formatAnthropicTools(input.tools);

    const requestBody: AnthropicMessageRequest = {
      model,
      messages: this.formatMessages(messages),
      max_tokens: input.maxTokens || 4096,
      ...(systemMessage && { system: systemMessage }),
      ...(input.temperature !== undefined && { temperature: input.temperature }),
      ...(tools.length > 0 && { tools }),
    };

    try {
      const response = await this.httpClient.post<AnthropicMessageResponse>(
        '/messages',
        requestBody
      );
      return this.parseResponse(response.data);
    } catch (error) {
      this.handleApiError(error, 'Anthropic');
    }
  }

  async *stream(input: ChatInput): AsyncIterable<ChatChunk> {
    this.validateInput(input);

    const model = input.model || this.config.defaultModel || 'claude-3-5-sonnet-20241022';
    const { systemMessage, messages } = this.extractSystemMessage(input.messages);
    const tools = this.formatAnthropicTools(input.tools);

    const requestBody: AnthropicMessageRequest = {
      model,
      messages: this.formatMessages(messages),
      max_tokens: input.maxTokens || 4096,
      stream: true,
      ...(systemMessage && { system: systemMessage }),
      ...(input.temperature !== undefined && { temperature: input.temperature }),
      ...(tools.length > 0 && { tools }),
    };

    try {
      const stream = this.httpClient.streamSSE('/messages', requestBody, {
        headers: {
          'x-api-key': this.config.apiKey || '',
          'anthropic-version': this.anthropicVersion,
        },
      });

      for await (const chunk of stream) {
        try {
          const event = JSON.parse(chunk) as AnthropicStreamEvent;
          
          if (event.type === 'content_block_delta' && event.delta?.text) {
            yield {
              delta: event.delta.text,
              finishReason: undefined,
            };
          } else if (event.type === 'message_delta' && event.delta?.stop_reason) {
            yield {
              delta: '',
              finishReason: this.mapStopReason(event.delta.stop_reason),
            };
          }
        } catch {
          // Skip malformed chunks
        }
      }
    } catch (error) {
      this.handleApiError(error, 'Anthropic');
    }
  }

  supportsToolCalling(): boolean {
    return true;
  }

  supportsStreaming(): boolean {
    return true;
  }

  /**
   * Extracts system message from messages array
   */
  private extractSystemMessage(messages: ChatMessage[]): {
    systemMessage: string | undefined;
    messages: ChatMessage[];
  } {
    const systemMsg = messages.find(m => m.role === 'system');
    const otherMessages = messages.filter(m => m.role !== 'system');
    
    return {
      systemMessage: systemMsg?.content,
      messages: otherMessages,
    };
  }

  /**
   * Formats messages for Anthropic API
   */
  formatMessages(messages: ChatMessage[]): AnthropicMessage[] {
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
      
      // Handle assistant messages with tool calls
      if (m.role === 'assistant' && m.toolCalls) {
        const content: AnthropicContentBlock[] = [];
        
        if (m.content) {
          content.push({ type: 'text', text: m.content });
        }
        
        for (const tc of m.toolCalls) {
          content.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.name,
            input: tc.arguments,
          });
        }
        
        return {
          role: 'assistant' as const,
          content,
        };
      }
      
      // Regular messages
      return {
        role: m.role === 'assistant' ? 'assistant' as const : 'user' as const,
        content: m.content,
      };
    });
  }

  /**
   * Formats tools for Anthropic API
   */
  formatAnthropicTools(tools?: ToolSpec[]): AnthropicTool[] {
    if (!tools) return [];
    
    return tools.map(tool => ({
      name: tool.name,
      description: tool.description || '',
      input_schema: (tool.inputSchema || { type: 'object', properties: {} }) as Record<string, unknown>,
    }));
  }

  /**
   * Parses Anthropic response to ChatOutput
   */
  parseResponse(response: AnthropicMessageResponse): ChatOutput {
    const textContent = response.content
      .filter((c): c is AnthropicContentBlock & { type: 'text'; text: string } => 
        c.type === 'text' && typeof c.text === 'string'
      )
      .map(c => c.text)
      .join('');

    const message: ChatMessage = {
      role: 'assistant',
      content: textContent,
    };

    // Parse tool use blocks
    const toolUseBlocks = response.content.filter(
      (c): c is AnthropicContentBlock & { type: 'tool_use' } => c.type === 'tool_use'
    );
    
    if (toolUseBlocks.length > 0) {
      message.toolCalls = this.parseToolUseBlocks(toolUseBlocks);
    }

    const usage: TokenUsage = {
      promptTokens: response.usage.input_tokens,
      completionTokens: response.usage.output_tokens,
      totalTokens: response.usage.input_tokens + response.usage.output_tokens,
    };

    return {
      message,
      usage,
      finishReason: this.mapStopReason(response.stop_reason),
    };
  }

  /**
   * Parses tool use blocks from Anthropic response
   */
  parseToolUseBlocks(blocks: AnthropicContentBlock[]): ToolCall[] {
    return blocks.map(block => ({
      id: block.id || '',
      name: block.name || '',
      arguments: block.input || {},
    }));
  }

  private mapStopReason(reason: string): 'stop' | 'length' | 'tool_calls' {
    switch (reason) {
      case 'end_turn': return 'stop';
      case 'max_tokens': return 'length';
      case 'tool_use': return 'tool_calls';
      default: return 'stop';
    }
  }
}


// ============================================================================
// Ollama (Local Model) Provider
// ============================================================================

/**
 * Ollama API types
 */
interface OllamaMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface OllamaChatRequest {
  model: string;
  messages: OllamaMessage[];
  stream?: boolean;
  options?: {
    temperature?: number;
    num_predict?: number;
  };
}

interface OllamaChatResponse {
  model: string;
  message: OllamaMessage;
  done: boolean;
  total_duration?: number;
  prompt_eval_count?: number;
  eval_count?: number;
}

interface OllamaTagsResponse {
  models: Array<{
    name: string;
    modified_at: string;
    size: number;
  }>;
}

export class LocalModelProvider extends BaseLLMProvider {
  name = 'local';

  constructor(config: LLMProviderConfig) {
    super({
      ...config,
      baseUrl: config.baseUrl || 'http://localhost:11434',
      defaultModel: config.defaultModel || 'llama3.2',
    });
  }

  async chat(input: ChatInput): Promise<ChatOutput> {
    this.validateInput(input);

    const model = input.model || this.config.defaultModel || 'llama3.2';

    const requestBody: OllamaChatRequest = {
      model,
      messages: this.formatMessages(input.messages),
      stream: false,
      ...(input.temperature !== undefined && {
        options: { temperature: input.temperature },
      }),
      ...(input.maxTokens && {
        options: { 
          ...(input.temperature !== undefined && { temperature: input.temperature }),
          num_predict: input.maxTokens,
        },
      }),
    };

    try {
      const response = await this.httpClient.post<OllamaChatResponse>(
        '/api/chat',
        requestBody
      );
      return this.parseResponse(response.data);
    } catch (error) {
      // Check for connection errors
      if (error instanceof TransportError && error.code === ErrorCodes.CONNECTION_FAILED) {
        throw new LLMError(
          `Cannot connect to Ollama server at ${this.config.baseUrl}. ` +
          `Make sure Ollama is running (try 'ollama serve' or check if the service is started).`,
          'NETWORK_ERROR',
          'ollama',
          undefined,
          undefined,
          { baseUrl: this.config.baseUrl }
        );
      }
      this.handleApiError(error, 'Ollama');
    }
  }

  async *stream(input: ChatInput): AsyncIterable<ChatChunk> {
    this.validateInput(input);

    const model = input.model || this.config.defaultModel || 'llama3.2';

    const requestBody: OllamaChatRequest = {
      model,
      messages: this.formatMessages(input.messages),
      stream: true,
      ...(input.temperature !== undefined && {
        options: { temperature: input.temperature },
      }),
    };

    try {
      const stream = this.httpClient.streamNDJSON('/api/chat', requestBody);

      for await (const chunk of stream) {
        try {
          const parsed = JSON.parse(chunk) as OllamaChatResponse;
          
          yield {
            delta: parsed.message?.content || '',
            finishReason: parsed.done ? 'stop' : undefined,
          };
        } catch {
          // Skip malformed chunks
        }
      }
    } catch (error) {
      if (error instanceof TransportError && error.code === ErrorCodes.CONNECTION_FAILED) {
        throw new LLMError(
          `Cannot connect to Ollama server at ${this.config.baseUrl}. ` +
          `Make sure Ollama is running.`,
          'NETWORK_ERROR',
          'ollama'
        );
      }
      this.handleApiError(error, 'Ollama');
    }
  }

  /**
   * Lists available models from Ollama
   */
  async listModels(): Promise<string[]> {
    try {
      const response = await this.httpClient.get<OllamaTagsResponse>('/api/tags');
      return response.data.models.map(m => m.name);
    } catch (error) {
      if (error instanceof TransportError && error.code === ErrorCodes.CONNECTION_FAILED) {
        throw new LLMError(
          `Cannot connect to Ollama server at ${this.config.baseUrl}`,
          'NETWORK_ERROR',
          'ollama'
        );
      }
      this.handleApiError(error, 'Ollama');
    }
  }

  supportsStreaming(): boolean {
    return true;
  }

  /**
   * Formats messages for Ollama API
   */
  formatMessages(messages: ChatMessage[]): OllamaMessage[] {
    return messages.map(m => ({
      role: m.role === 'tool' ? 'user' : m.role as OllamaMessage['role'],
      content: m.content,
    }));
  }

  /**
   * Parses Ollama response to ChatOutput
   */
  parseResponse(response: OllamaChatResponse): ChatOutput {
    const usage: TokenUsage | undefined = response.prompt_eval_count !== undefined ? {
      promptTokens: response.prompt_eval_count || 0,
      completionTokens: response.eval_count || 0,
      totalTokens: (response.prompt_eval_count || 0) + (response.eval_count || 0),
    } : undefined;

    return {
      message: {
        role: 'assistant',
        content: response.message.content,
      },
      usage,
      finishReason: 'stop',
    };
  }
}

// ============================================================================
// Gemini Provider (using Google SDK)
// ============================================================================

export class GeminiProvider extends BaseLLMProvider {
  name = 'gemini';
  private genAI: GoogleGenerativeAI;

  constructor(config: LLMProviderConfig) {
    super({
      ...config,
      defaultModel: config.defaultModel || 'gemini-pro',
    });
    
    if (!config.apiKey) {
      throw new ValidationError('Gemini API key is required', ErrorCodes.MISSING_CONFIG);
    }
    
    this.genAI = new GoogleGenerativeAI(config.apiKey);
  }

  async chat(input: ChatInput): Promise<ChatOutput> {
    this.validateInput(input);

    const modelName = input.model || this.config.defaultModel || 'gemini-pro';
    const model = this.genAI.getGenerativeModel({ model: modelName });
    
    try {
      const { history, prompt } = this.convertMessagesToGeminiFormat(input.messages);
      
      const chat = model.startChat({
        history,
        generationConfig: {
          ...(input.temperature !== undefined && { temperature: input.temperature }),
          ...(input.maxTokens && { maxOutputTokens: input.maxTokens }),
        },
      });

      const result = await chat.sendMessage(prompt);
      const response = await result.response;
      
      return this.parseResponse(response);
    } catch (error) {
      throw new ExecutionError(
        `Gemini API error: ${(error as Error).message}`,
        'LLM_API_ERROR',
        true
      );
    }
  }

  async *stream(input: ChatInput): AsyncIterable<ChatChunk> {
    this.validateInput(input);

    const modelName = input.model || this.config.defaultModel || 'gemini-pro';
    const model = this.genAI.getGenerativeModel({ model: modelName });
    
    try {
      const { history, prompt } = this.convertMessagesToGeminiFormat(input.messages);
      
      const chat = model.startChat({
        history,
        generationConfig: {
          ...(input.temperature !== undefined && { temperature: input.temperature }),
          ...(input.maxTokens && { maxOutputTokens: input.maxTokens }),
        },
      });

      const result = await chat.sendMessageStream(prompt);
      
      for await (const chunk of result.stream) {
        const chunkText = chunk.text();
        if (chunkText) {
          yield {
            delta: chunkText,
            finishReason: undefined,
          };
        }
      }
      
      const finalResponse = await result.response;
      yield {
        delta: '',
        finishReason: this.mapGeminiFinishReason(finalResponse.candidates?.[0]?.finishReason || 'STOP'),
      };
    } catch (error) {
      throw new ExecutionError(
        `Gemini streaming error: ${(error as Error).message}`,
        'LLM_API_ERROR',
        true
      );
    }
  }

  supportsToolCalling(): boolean {
    return true;
  }

  supportsStreaming(): boolean {
    return true;
  }

  private convertMessagesToGeminiFormat(messages: ChatMessage[]): { history: any[], prompt: string } {
    const history: any[] = [];
    let prompt = '';
    
    for (let i = 0; i < messages.length; i++) {
      const message = messages[i];
      
      if (message.role === 'system') {
        const nextUserMessage = messages.find((m, idx) => idx > i && m.role === 'user');
        if (nextUserMessage) {
          prompt = `System: ${message.content}\n\nUser: ${nextUserMessage.content}`;
          i = messages.indexOf(nextUserMessage);
        } else {
          prompt = message.content;
        }
      } else if (message.role === 'user') {
        if (i === messages.length - 1) {
          prompt = message.content;
        } else {
          history.push({
            role: 'user',
            parts: [{ text: message.content }],
          });
        }
      } else if (message.role === 'assistant') {
        const parts: any[] = [];
        
        if (message.content) {
          parts.push({ text: message.content });
        }
        
        if (message.toolCalls) {
          for (const toolCall of message.toolCalls) {
            parts.push({
              functionCall: {
                name: toolCall.name,
                args: toolCall.arguments,
              },
            });
          }
        }
        
        history.push({
          role: 'model',
          parts,
        });
      }
    }
    
    return { history, prompt };
  }

  private parseResponse(response: any): ChatOutput {
    const candidate = response.candidates?.[0];
    
    if (!candidate) {
      throw new ExecutionError('No candidates in Gemini response', 'LLM_API_ERROR');
    }

    const text = response.text() || '';
    const toolCalls: ToolCall[] = [];

    if (candidate.content?.parts) {
      for (const part of candidate.content.parts) {
        if (part.functionCall) {
          toolCalls.push({
            id: `call_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            name: part.functionCall.name,
            arguments: part.functionCall.args,
          });
        }
      }
    }

    const message: ChatMessage = {
      role: 'assistant',
      content: text,
    };

    if (toolCalls.length > 0) {
      message.toolCalls = toolCalls;
    }

    const usage: TokenUsage | undefined = response.usageMetadata ? {
      promptTokens: response.usageMetadata.promptTokenCount || 0,
      completionTokens: response.usageMetadata.candidatesTokenCount || 0,
      totalTokens: response.usageMetadata.totalTokenCount || 0,
    } : undefined;

    return {
      message,
      usage,
      finishReason: this.mapGeminiFinishReason(candidate.finishReason || 'STOP'),
    };
  }

  private mapGeminiFinishReason(reason: string): 'stop' | 'length' | 'tool_calls' {
    switch (reason) {
      case 'STOP': return 'stop';
      case 'MAX_TOKENS': return 'length';
      case 'FUNCTION_CALL': return 'tool_calls';
      default: return 'stop';
    }
  }
}

// ============================================================================
// OpenAI-Compatible Provider (for Together AI, Groq, etc.)
// ============================================================================

export class OpenAICompatibleProvider extends OpenAIProvider {
  constructor(config: LLMProviderConfig) {
    super(config);
    // Override the name
    this.name = config.name || 'openai-compatible';
  }
}

// ============================================================================
// Provider Registry and Factory
// ============================================================================

export class LLMProviderRegistry {
  private providers: Map<string, LLMProvider> = new Map();

  register(provider: LLMProvider): void {
    this.providers.set(provider.name, provider);
  }

  get(name: string): LLMProvider | undefined {
    return this.providers.get(name);
  }

  list(): string[] {
    return Array.from(this.providers.keys());
  }

  has(name: string): boolean {
    return this.providers.has(name);
  }
}

export function createLLMProvider(config: LLMProviderConfig): LLMProvider {
  switch (config.name.toLowerCase()) {
    case 'openai':
      return new OpenAIProvider(config);
    case 'anthropic':
      return new AnthropicProvider(config);
    case 'gemini':
    case 'google':
      return new GeminiProvider(config);
    case 'local':
    case 'ollama':
      return new LocalModelProvider(config);
    case 'openai-compatible':
    case 'together':
    case 'groq':
    case 'fireworks':
    case 'perplexity':
    case 'openrouter':
      return new OpenAICompatibleProvider(config);
    default:
      throw new ValidationError(`Unknown LLM provider: ${config.name}`, ErrorCodes.PROVIDER_NOT_FOUND);
  }
}
