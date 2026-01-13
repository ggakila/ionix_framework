/**
 * LLM Clients for Atomic Agents
 * 
 * Production-ready LLM client implementations that work out of the box.
 * 
 * @example
 * ```typescript
 * import { 
 *   createOpenAIClient, 
 *   createAnthropicClient, 
 *   createOllamaClient,
 *   createGeminiClient,
 *   AtomicAgent 
 * } from '@ggakila/ionix-framework/atomic';
 * 
 * // OpenAI
 * const openai = createOpenAIClient({ apiKey: process.env.OPENAI_API_KEY });
 * const gptAgent = new AtomicAgent({ client: openai, model: 'gpt-4' });
 * 
 * // Anthropic
 * const anthropic = createAnthropicClient({ apiKey: process.env.ANTHROPIC_API_KEY });
 * const claudeAgent = new AtomicAgent({ client: anthropic, model: 'claude-3-5-sonnet-20241022' });
 * 
 * // Ollama (local)
 * const ollama = createOllamaClient();
 * const localAgent = new AtomicAgent({ client: ollama, model: 'llama3.2' });
 * 
 * // Gemini
 * const gemini = createGeminiClient({ apiKey: process.env.GOOGLE_API_KEY });
 * const geminiAgent = new AtomicAgent({ client: gemini, model: 'gemini-pro' });
 * ```
 */

// OpenAI
export {
  OpenAIClient,
  OpenAIClientConfig,
  createOpenAIClient,
} from './OpenAIClient';

// Anthropic
export {
  AnthropicClient,
  AnthropicClientConfig,
  createAnthropicClient,
} from './AnthropicClient';

// Ollama (local models)
export {
  OllamaClient,
  OllamaClientConfig,
  createOllamaClient,
} from './OllamaClient';

// Gemini
export {
  GeminiClient,
  GeminiClientConfig,
  createGeminiClient,
} from './GeminiClient';

// Provider adapter (for existing Ionix providers)
export {
  ProviderAdapter,
  LegacyLLMProvider,
  LegacyChatInput,
  LegacyChatOutput,
  LegacyChatChunk,
  createProviderAdapter,
} from './ProviderAdapter';

// Quick-start factory functions
export {
  createChatAgent,
  createOpenAIAgent,
  createAnthropicAgent,
  createOllamaAgent,
  createGeminiAgent,
  QuickAgentConfig,
  LLMProviderType,
} from './quickstart';

// Re-export LLMClient interface for convenience
export type { LLMClient, LLMChatParams, LLMChatResponse, LLMChatChunk } from '../agent/AgentConfig';
