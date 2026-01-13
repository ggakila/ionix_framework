/**
 * Ionix Atomic Framework
 * 
 * A developer-centric, lightweight framework based on structured Input → Processing → Output patterns.
 * Everything is hyper self-consistent: agents & tools are all just Input -> Processing -> Output.
 * 
 * @example
 * ```typescript
 * import { AtomicAgent, BasicChatInputSchema, BasicChatOutputSchema, createTool } from '@ggakila/ionix-framework/atomic';
 * 
 * // Create an agent
 * const agent = new AtomicAgent({
 *   client: myLLMClient,
 *   model: 'gpt-4',
 *   inputSchema: BasicChatInputSchema,
 *   outputSchema: BasicChatOutputSchema,
 * });
 * 
 * // Run the agent
 * const output = await agent.runAsync(new BasicChatInputSchema({ chat_message: 'Hello!' }));
 * ```
 */

// ============================================================================
// Schema System
// ============================================================================
export {
  BaseIOSchema,
  Schema,
} from './schema/BaseIOSchema';

export {
  BasicChatInputSchema,
  BasicChatInputSchemaZ,
  BasicChatOutputSchema,
  BasicChatOutputSchemaZ,
} from './schema/ChatSchemas';

export {
  WebSearchInputSchema,
  WebSearchInputSchemaZ,
  WebSearchOutputSchema,
  WebSearchOutputSchemaZ,
  WebFetchInputSchema,
  WebFetchInputSchemaZ,
  WebFetchOutputSchema,
  WebFetchOutputSchemaZ,
} from './schema/WebSchemas';

// ============================================================================
// Context System
// ============================================================================
export {
  ChatHistory,
  ChatMessage,
  ChatHistoryOptions,
} from './context/ChatHistory';

export {
  BaseContextProvider,
  CurrentTimeProvider,
  SearchResultsProvider,
  DataContextProvider,
  CompositeContextProvider,
} from './context/ContextProvider';

export {
  SystemPromptGenerator,
  SystemPromptConfig,
} from './context/SystemPromptGenerator';

// ============================================================================
// Agent System
// ============================================================================
export {
  AgentConfig,
  AgentRunResult,
  AgentExecutionError as AgentExecError,
  LLMClient,
  LLMChatParams,
  LLMChatResponse,
  LLMChatChunk,
} from './agent/AgentConfig';

export {
  AtomicAgent,
  createAgent,
} from './agent/AtomicAgent';

// ============================================================================
// Tool System
// ============================================================================
export {
  ToolConfig,
  ToolDescription,
  ToolExecutionError as ToolExecError,
  ToolExecutionResult,
} from './tool/ToolTypes';

export {
  AtomicTool,
  FunctionTool,
  createTool,
} from './tool/AtomicTool';

export {
  AtomicToolRegistry,
  globalToolRegistry,
} from './tool/ToolRegistry';

// ============================================================================
// Orchestration
// ============================================================================
export {
  Pipeline,
  PipelineSchemaError,
  PipelineStep,
  PipelineStepConfig,
  PipelineResult,
  createPipeline,
} from './orchestration/Pipeline';

// ============================================================================
// Gateway (API Router)
// ============================================================================
export {
  AgentRouter,
  createRouter,
  RouterConfig,
  RouterRequest,
  RouterResponse,
  AuthConfig,
  CorsConfig,
  RateLimitConfig,
  PreRequestHook,
  PostRequestHook,
  PreRequestContext,
  PostRequestContext,
  WebSocketMessage,
  AuthenticationError,
  RateLimitError,
  AgentNotFoundError,
  RouterValidationError,
} from './gateway';

// ============================================================================
// Platform Adapters
// ============================================================================
export {
  BasePlatformAdapter,
  PlatformMessage,
  SessionData,
  WhatsAppAdapter,
  WhatsAppAdapterConfig,
  WhatsAppIncomingMessage,
  WhatsAppOutgoingMessage,
  TelegramAdapter,
  TelegramAdapterConfig,
  TelegramUpdate,
  TelegramMessage,
  TelegramOutgoingMessage,
  SlackAdapter,
  SlackAdapterConfig,
  SlackEvent,
  SlackMessageEvent,
  SlackOutgoingMessage,
} from './gateway/adapters';

// ============================================================================
// Web Tools
// ============================================================================
export {
  WebSearchTool,
  WebSearchConfig,
  SearchProvider,
  SearchOptions,
  SearchResult,
  createWebSearchTool,
  WebFetchTool,
  WebFetchConfig,
  createWebFetchTool,
  WebScrapeTool,
  WebScrapeConfig,
  createWebScrapeTool,
} from './tools';

// ============================================================================
// Errors
// ============================================================================
export {
  AtomicError,
  SchemaValidationError,
  AgentExecutionError,
  ToolExecutionError,
  PipelineExecutionError,
  ContextProviderError,
  ConfigurationError,
  NetworkError,
  isAtomicError,
  wrapError,
} from './errors';

// ============================================================================
// LLM Clients (Production-Ready)
// ============================================================================
export {
  // OpenAI
  OpenAIClient,
  OpenAIClientConfig,
  createOpenAIClient,
  
  // Anthropic
  AnthropicClient,
  AnthropicClientConfig,
  createAnthropicClient,
  
  // Ollama (local models)
  OllamaClient,
  OllamaClientConfig,
  createOllamaClient,
  
  // Gemini
  GeminiClient,
  GeminiClientConfig,
  createGeminiClient,
  
  // Provider adapter (for existing Ionix providers)
  ProviderAdapter,
  LegacyLLMProvider,
  LegacyChatInput,
  LegacyChatOutput,
  LegacyChatChunk,
  createProviderAdapter,
  
  // Quick-start factory functions
  createChatAgent,
  createOpenAIAgent,
  createAnthropicAgent,
  createOllamaAgent,
  createGeminiAgent,
  QuickAgentConfig,
  LLMProviderType,
} from './llm';
