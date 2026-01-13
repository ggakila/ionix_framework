import { ToolSpec, Logger } from './tool';

export interface Agent {
  id: string;
  name: string;
  config: AgentConfig;
  
  execute(goal: string, context: AgentContext): Promise<AgentResult>;
  chat(messages: ChatMessage[], context: AgentContext): Promise<ChatResponse>;
  
  // Memory management
  saveMemory(key: string, value: unknown): Promise<void>;
  getMemory(key: string): Promise<unknown>;
  clearMemory(): Promise<void>;
}

export interface AgentConfig {
  name: string;
  description?: string;
  llmProvider: string;
  model: string;
  systemPrompt?: string;
  allowedTools: string[];
  maxIterations?: number;
  temperature?: number;
  memoryConfig?: MemoryConfig;
}

export interface AgentContext {
  executionId: string;
  workflowId: string;
  stepId: string;
  availableTools: ToolSpec[];
  credentials: Record<string, unknown>;
  logger: Logger;
}

export interface AgentResult {
  success: boolean;
  result?: unknown;
  reasoning?: string;
  toolCalls?: ToolCall[];
  error?: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
}

export interface ChatResponse {
  message: ChatMessage;
  usage?: TokenUsage;
  finishReason: 'stop' | 'length' | 'tool_calls';
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface MemoryConfig {
  type: 'in_memory' | 'file' | 'database';
  config: Record<string, unknown>;
}