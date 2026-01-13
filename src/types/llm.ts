import { ChatMessage, ToolCall, TokenUsage } from './agent';
import { ToolSpec } from './tool';

export interface LLMProvider {
  name: string;
  
  chat(input: ChatInput): Promise<ChatOutput>;
  stream?(input: ChatInput): AsyncIterable<ChatChunk>;
  embed?(input: string): Promise<number[]>;
  
  // Provider-specific capabilities
  supportsToolCalling(): boolean;
  supportsStreaming(): boolean;
  supportsEmbedding(): boolean;
}

export interface ChatInput {
  messages: ChatMessage[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
  tools?: ToolSpec[];
  toolChoice?: 'auto' | 'none' | string;
}

export interface ChatOutput {
  message: ChatMessage;
  usage?: TokenUsage;
  finishReason: 'stop' | 'length' | 'tool_calls';
}

export interface ChatChunk {
  delta: string;
  usage?: TokenUsage;
  finishReason?: 'stop' | 'length' | 'tool_calls';
}

export interface LLMProviderConfig {
  name: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  timeout?: number;
  retries?: number;
}