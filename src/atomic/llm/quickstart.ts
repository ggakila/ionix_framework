/**
 * Quick-Start Factory Functions
 * 
 * Create fully configured agents with minimal setup.
 * 
 * @example
 * ```typescript
 * import { createChatAgent } from '@ggakila/ionix-framework/atomic';
 * 
 * // One-liner to create a working agent
 * const agent = createChatAgent({
 *   provider: 'openai',
 *   apiKey: process.env.OPENAI_API_KEY,
 *   model: 'gpt-4',
 * });
 * 
 * const response = await agent.runAsync(
 *   BasicChatInputSchema.parse({ chat_message: 'Hello!' })
 * );
 * ```
 */

import { AtomicAgent, createAgent } from '../agent/AtomicAgent';
import { AgentConfig, LLMClient } from '../agent/AgentConfig';
import { BaseIOSchema } from '../schema/BaseIOSchema';
import { BasicChatInputSchema, BasicChatOutputSchema } from '../schema/ChatSchemas';
import { SystemPromptGenerator, SystemPromptConfig } from '../context/SystemPromptGenerator';
import { ChatHistory } from '../context/ChatHistory';
import { createOpenAIClient, OpenAIClientConfig } from './OpenAIClient';
import { createAnthropicClient, AnthropicClientConfig } from './AnthropicClient';
import { createOllamaClient, OllamaClientConfig } from './OllamaClient';
import { createGeminiClient, GeminiClientConfig } from './GeminiClient';

export type LLMProviderType = 'openai' | 'anthropic' | 'ollama' | 'gemini';

export interface QuickAgentConfig<
  TInput extends BaseIOSchema = BasicChatInputSchema,
  TOutput extends BaseIOSchema = BasicChatOutputSchema
> {
  /** LLM provider to use */
  provider: LLMProviderType;
  
  /** API key (not required for Ollama) */
  apiKey?: string;
  
  /** Model identifier */
  model?: string;
  
  /** System prompt or configuration */
  systemPrompt?: string | SystemPromptConfig;
  
  /** Input schema class */
  inputSchema?: new (data: any) => TInput;
  
  /** Output schema class */
  outputSchema?: new (data: any) => TOutput;
  
  /** Temperature (0-1) */
  temperature?: number;
  
  /** Max tokens for response */
  maxTokens?: number;
  
  /** Enable JSON mode for structured output */
  useJsonMode?: boolean;
  
  /** Provider-specific configuration */
  providerConfig?: Partial<OpenAIClientConfig | AnthropicClientConfig | OllamaClientConfig | GeminiClientConfig>;
}

/**
 * Default models for each provider
 */
const DEFAULT_MODELS: Record<LLMProviderType, string> = {
  openai: 'gpt-4o',
  anthropic: 'claude-3-5-sonnet-20241022',
  ollama: 'llama3.2',
  gemini: 'gemini-pro',
};

/**
 * Create a chat agent with minimal configuration
 * 
 * @example
 * ```typescript
 * // OpenAI
 * const agent = createChatAgent({
 *   provider: 'openai',
 *   apiKey: process.env.OPENAI_API_KEY,
 * });
 * 
 * // Anthropic with custom system prompt
 * const agent = createChatAgent({
 *   provider: 'anthropic',
 *   apiKey: process.env.ANTHROPIC_API_KEY,
 *   systemPrompt: 'You are a helpful coding assistant.',
 * });
 * 
 * // Local Ollama (no API key needed)
 * const agent = createChatAgent({
 *   provider: 'ollama',
 *   model: 'codellama',
 * });
 * ```
 */
export function createChatAgent<
  TInput extends BaseIOSchema = BasicChatInputSchema,
  TOutput extends BaseIOSchema = BasicChatOutputSchema
>(config: QuickAgentConfig<TInput, TOutput>): AtomicAgent<TInput, TOutput> {
  const client = createClientForProvider(config);
  const model = config.model || DEFAULT_MODELS[config.provider];
  
  const agentConfig: AgentConfig<TInput, TOutput> = {
    client,
    model,
    inputSchema: config.inputSchema,
    outputSchema: config.outputSchema,
    useJsonMode: config.useJsonMode,
    modelApiParameters: {
      ...(config.temperature !== undefined && { temperature: config.temperature }),
      ...(config.maxTokens !== undefined && { maxTokens: config.maxTokens }),
    },
  };

  // Set up system prompt
  if (config.systemPrompt) {
    if (typeof config.systemPrompt === 'string') {
      agentConfig.systemPromptGenerator = new SystemPromptGenerator({
        background: [config.systemPrompt],
      });
    } else {
      agentConfig.systemPromptGenerator = new SystemPromptGenerator(config.systemPrompt);
    }
  }

  return createAgent(agentConfig);
}

/**
 * Create an LLM client for the specified provider
 */
function createClientForProvider<
  TInput extends BaseIOSchema,
  TOutput extends BaseIOSchema
>(config: QuickAgentConfig<TInput, TOutput>): LLMClient {
  const { provider, apiKey, providerConfig } = config;

  switch (provider) {
    case 'openai':
      if (!apiKey) throw new Error('OpenAI API key is required');
      return createOpenAIClient({ apiKey, ...providerConfig });
      
    case 'anthropic':
      if (!apiKey) throw new Error('Anthropic API key is required');
      return createAnthropicClient({ apiKey, ...providerConfig });
      
    case 'ollama':
      return createOllamaClient(providerConfig as OllamaClientConfig);
      
    case 'gemini':
      if (!apiKey) throw new Error('Gemini API key is required');
      return createGeminiClient({ apiKey, ...providerConfig });
      
    default:
      throw new Error(`Unknown provider: ${provider}`);
  }
}

/**
 * Create an OpenAI-powered agent with one line
 */
export function createOpenAIAgent(
  apiKey: string,
  options: Omit<QuickAgentConfig, 'provider' | 'apiKey'> = {}
): AtomicAgent {
  return createChatAgent({ provider: 'openai', apiKey, ...options });
}

/**
 * Create an Anthropic-powered agent with one line
 */
export function createAnthropicAgent(
  apiKey: string,
  options: Omit<QuickAgentConfig, 'provider' | 'apiKey'> = {}
): AtomicAgent {
  return createChatAgent({ provider: 'anthropic', apiKey, ...options });
}

/**
 * Create an Ollama-powered agent with one line (no API key needed)
 */
export function createOllamaAgent(
  options: Omit<QuickAgentConfig, 'provider' | 'apiKey'> = {}
): AtomicAgent {
  return createChatAgent({ provider: 'ollama', ...options });
}

/**
 * Create a Gemini-powered agent with one line
 */
export function createGeminiAgent(
  apiKey: string,
  options: Omit<QuickAgentConfig, 'provider' | 'apiKey'> = {}
): AtomicAgent {
  return createChatAgent({ provider: 'gemini', apiKey, ...options });
}
