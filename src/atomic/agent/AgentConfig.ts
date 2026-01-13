import { BaseIOSchema } from '../schema/BaseIOSchema';
import { BasicChatInputSchema, BasicChatOutputSchema } from '../schema/ChatSchemas';
import { ChatHistory } from '../context/ChatHistory';
import { SystemPromptGenerator } from '../context/SystemPromptGenerator';
import { BaseContextProvider } from '../context/ContextProvider';

/**
 * LLM client interface for atomic agents.
 * Abstracts the underlying LLM provider.
 */
export interface LLMClient {
  /**
   * Send a chat completion request
   */
  chat(params: LLMChatParams): Promise<LLMChatResponse>;

  /**
   * Send a streaming chat completion request
   */
  chatStream?(params: LLMChatParams): AsyncIterable<LLMChatChunk>;
}

/**
 * Parameters for LLM chat requests
 */
export interface LLMChatParams {
  messages: Array<{
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string;
    name?: string;
    toolCallId?: string;
  }>;
  model: string;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  responseFormat?: {
    type: 'json_object' | 'text';
    schema?: Record<string, unknown>;
  };
  tools?: Array<{
    type: 'function';
    function: {
      name: string;
      description: string;
      parameters: Record<string, unknown>;
    };
  }>;
  [key: string]: unknown;
}

/**
 * Response from LLM chat request
 */
export interface LLMChatResponse {
  content: string;
  finishReason: 'stop' | 'length' | 'tool_calls' | 'content_filter';
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  toolCalls?: Array<{
    id: string;
    type: 'function';
    function: {
      name: string;
      arguments: string;
    };
  }>;
}

/**
 * Streaming chunk from LLM
 */
export interface LLMChatChunk {
  content: string;
  finishReason?: 'stop' | 'length' | 'tool_calls' | 'content_filter';
}

/**
 * Configuration for AtomicAgent
 */
export interface AgentConfig<
  TInput extends BaseIOSchema = BasicChatInputSchema,
  TOutput extends BaseIOSchema = BasicChatOutputSchema
> {
  /**
   * LLM client for making requests
   */
  client: LLMClient;

  /**
   * Model identifier (e.g., 'gpt-4', 'claude-3-opus')
   */
  model: string;

  /**
   * Input schema class (defaults to BasicChatInputSchema)
   */
  inputSchema?: new (data: any) => TInput;

  /**
   * Output schema class (defaults to BasicChatOutputSchema)
   */
  outputSchema?: new (data: any) => TOutput;

  /**
   * System prompt generator
   */
  systemPromptGenerator?: SystemPromptGenerator;

  /**
   * Chat history instance
   */
  history?: ChatHistory;

  /**
   * Initial context providers
   */
  contextProviders?: Map<string, BaseContextProvider>;

  /**
   * Model API parameters
   */
  modelApiParameters?: {
    temperature?: number;
    maxTokens?: number;
    topP?: number;
    [key: string]: unknown;
  };

  /**
   * Whether to use JSON mode for structured output
   */
  useJsonMode?: boolean;

  /**
   * Maximum retries for failed requests
   */
  maxRetries?: number;

  /**
   * Timeout in milliseconds
   */
  timeout?: number;
}

/**
 * Result of an agent run
 */
export interface AgentRunResult<TOutput extends BaseIOSchema> {
  output: TOutput;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  finishReason: string;
}

/**
 * Error thrown when agent execution fails
 */
export class AgentExecutionError extends Error {
  readonly agentId?: string;
  readonly input: unknown;
  readonly step: 'validation' | 'prompt' | 'llm' | 'output';
  readonly cause?: Error;

  constructor(
    message: string,
    step: AgentExecutionError['step'],
    input: unknown,
    cause?: Error,
    agentId?: string
  ) {
    super(message);
    this.name = 'AgentExecutionError';
    this.step = step;
    this.input = input;
    this.cause = cause;
    this.agentId = agentId;
  }
}
