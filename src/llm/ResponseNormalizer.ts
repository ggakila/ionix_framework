/**
 * Response Normalizer for LLM Providers
 * Normalizes responses from different providers to a standard ChatOutput format
 * 
 * Requirements: 5.1, 5.2, 5.3, 5.4
 */

import { ChatOutput, ChatChunk } from '../types/llm';
import { ChatMessage, TokenUsage, ToolCall } from '../types/agent';

/**
 * OpenAI response format
 */
export interface OpenAIResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: Array<{
    index: number;
    message: {
      role: string;
      content: string | null;
      tool_calls?: Array<{
        id: string;
        type: string;
        function: {
          name: string;
          arguments: string;
        };
      }>;
    };
    finish_reason: string;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

/**
 * Anthropic response format
 */
export interface AnthropicResponse {
  id: string;
  type: string;
  role: string;
  content: Array<{
    type: 'text' | 'tool_use';
    text?: string;
    id?: string;
    name?: string;
    input?: Record<string, unknown>;
  }>;
  model: string;
  stop_reason: string;
  usage: {
    input_tokens: number;
    output_tokens: number;
  };
}

/**
 * Ollama response format
 */
export interface OllamaResponse {
  model: string;
  message: {
    role: string;
    content: string;
  };
  done: boolean;
  total_duration?: number;
  prompt_eval_count?: number;
  eval_count?: number;
}

/**
 * Normalizes OpenAI response to ChatOutput
 */
export function normalizeOpenAIResponse(response: OpenAIResponse): ChatOutput {
  const choice = response.choices[0];
  
  const message: ChatMessage = {
    role: 'assistant',
    content: choice.message.content || '',
  };

  if (choice.message.tool_calls && choice.message.tool_calls.length > 0) {
    message.toolCalls = choice.message.tool_calls.map(tc => ({
      id: tc.id,
      name: tc.function.name,
      arguments: JSON.parse(tc.function.arguments),
    }));
  }

  const usage: TokenUsage | undefined = response.usage ? {
    promptTokens: response.usage.prompt_tokens,
    completionTokens: response.usage.completion_tokens,
    totalTokens: response.usage.total_tokens,
  } : undefined;

  return {
    message,
    usage,
    finishReason: mapOpenAIFinishReason(choice.finish_reason),
  };
}

/**
 * Normalizes Anthropic response to ChatOutput
 */
export function normalizeAnthropicResponse(response: AnthropicResponse): ChatOutput {
  const textContent = response.content
    .filter(c => c.type === 'text' && c.text)
    .map(c => c.text!)
    .join('');

  const message: ChatMessage = {
    role: 'assistant',
    content: textContent,
  };

  const toolUseBlocks = response.content.filter(c => c.type === 'tool_use');
  if (toolUseBlocks.length > 0) {
    message.toolCalls = toolUseBlocks.map(block => ({
      id: block.id || '',
      name: block.name || '',
      arguments: block.input || {},
    }));
  }

  const usage: TokenUsage = {
    promptTokens: response.usage.input_tokens,
    completionTokens: response.usage.output_tokens,
    totalTokens: response.usage.input_tokens + response.usage.output_tokens,
  };

  return {
    message,
    usage,
    finishReason: mapAnthropicStopReason(response.stop_reason),
  };
}

/**
 * Normalizes Ollama response to ChatOutput
 */
export function normalizeOllamaResponse(response: OllamaResponse): ChatOutput {
  const message: ChatMessage = {
    role: 'assistant',
    content: response.message.content,
  };

  const usage: TokenUsage | undefined = 
    response.prompt_eval_count !== undefined ? {
      promptTokens: response.prompt_eval_count || 0,
      completionTokens: response.eval_count || 0,
      totalTokens: (response.prompt_eval_count || 0) + (response.eval_count || 0),
    } : undefined;

  return {
    message,
    usage,
    finishReason: 'stop',
  };
}

/**
 * Maps OpenAI finish_reason to normalized finishReason
 */
function mapOpenAIFinishReason(reason: string): 'stop' | 'length' | 'tool_calls' {
  switch (reason) {
    case 'stop': return 'stop';
    case 'length': return 'length';
    case 'tool_calls': return 'tool_calls';
    default: return 'stop';
  }
}

/**
 * Maps Anthropic stop_reason to normalized finishReason
 */
function mapAnthropicStopReason(reason: string): 'stop' | 'length' | 'tool_calls' {
  switch (reason) {
    case 'end_turn': return 'stop';
    case 'max_tokens': return 'length';
    case 'tool_use': return 'tool_calls';
    default: return 'stop';
  }
}

/**
 * Validates that a ChatOutput is properly normalized
 */
export function validateChatOutput(output: ChatOutput): boolean {
  // Message must exist with role 'assistant'
  if (!output.message || output.message.role !== 'assistant') {
    return false;
  }

  // Content must be a string
  if (typeof output.message.content !== 'string') {
    return false;
  }

  // finishReason must be valid
  if (!['stop', 'length', 'tool_calls'].includes(output.finishReason)) {
    return false;
  }

  // If toolCalls exist, they must be valid
  if (output.message.toolCalls) {
    for (const tc of output.message.toolCalls) {
      if (!tc.id || !tc.name || typeof tc.arguments !== 'object') {
        return false;
      }
    }
  }

  // If usage exists, it must have all required fields
  if (output.usage) {
    if (typeof output.usage.promptTokens !== 'number' ||
        typeof output.usage.completionTokens !== 'number' ||
        typeof output.usage.totalTokens !== 'number') {
      return false;
    }
  }

  return true;
}

/**
 * Normalizes token usage from any provider format
 */
export function normalizeTokenUsage(usage: {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  input_tokens?: number;
  output_tokens?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}): TokenUsage {
  const promptTokens = usage.promptTokens ?? usage.prompt_tokens ?? usage.input_tokens ?? 0;
  const completionTokens = usage.completionTokens ?? usage.completion_tokens ?? usage.output_tokens ?? 0;
  const totalTokens = usage.totalTokens ?? usage.total_tokens ?? (promptTokens + completionTokens);

  return {
    promptTokens,
    completionTokens,
    totalTokens,
  };
}
