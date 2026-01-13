// Export core types
export type {
  // Core types
  ToolSpec,
  ToolResult,
  Logger,
  
  // Agent types
  AgentConfig,
  
  // Workflow types
  WorkflowStep,
  
  // Payment types
  PaymentProvider,
  PaymentRequest,
  PaymentResult,
  
  // Transport types
  Transport,
  TransportConfig,
} from './types';

// Export core runtime
export { IonixRuntime } from './runtime/IonixRuntime';

// Export managers
export { WorkflowManager } from './workflow/WorkflowManager';
export { ToolManager } from './tool/ToolManager';
export { AgentManager } from './agent/AgentManager';
export { StorageManager } from './storage/StorageManager';

// Export tool system
export { ToolRegistry } from './tool/ToolRegistry';
export { ToolValidator } from './tool/ToolValidator';

// Export transport system
export * from './transport';

// Export workflow system
export { WorkflowValidator } from './workflow/WorkflowDefinition';
export { WorkflowExecutor } from './workflow/WorkflowExecutor';
export { StateManager } from './workflow/StateManager';

// Export credential system
export { 
  CredentialManager, 
  InMemoryCredentialStore,
  CredentialScopeResolver 
} from './credential/CredentialManager';
export {
  OAuth2Manager,
  OAuth2Providers,
  OAuth2AutoRefresher,
  DefaultOAuth2HttpClient,
} from './credential/OAuth2Manager';
export type {
  OAuth2ProviderConfig,
  OAuth2TokenResponse,
  OAuth2State,
  OAuth2HttpClient,
  OAuth2ManagerConfig,
} from './credential/OAuth2Manager';

// Export LLM system
export { 
  BaseLLMProvider,
  OpenAIProvider, 
  AnthropicProvider, 
  LocalModelProvider, 
  LLMProviderRegistry 
} from './llm';

// Export agent system
export { AIAgent, InMemoryStore, MemoryStore } from './agent/Agent';

// Export CLI
export { CLI, Command, CommandContext, CommandResult } from './cli/CLI';
export { ProjectCommands } from './cli/commands/ProjectCommands';
export { 
  InteractivePrompt, 
  SetupWizard, 
  ProjectGenerator,
  LLM_PROVIDERS,
  INTEGRATIONS,
  FEATURES,
  AGENT_PERSONALITIES,
  DEPLOYMENT_OPTIONS,
  SECURITY_OPTIONS,
} from './cli/InteractiveSetup';
export type { SetupOptions, PromptChoice } from './cli/InteractiveSetup';

// Export integrations
export * from './integrations';

// Export payment system
export {
  BasePaymentProvider,
  StripeProvider,
  PayPalProvider,
  MPesaProvider,
  PaymentProviderRegistry,
  createPaymentProvider,
} from './payment';

// Export security system
export {
  RateLimiter,
  CircuitBreaker,
  HealthCheck,
  AuditLogger,
} from './security';

// Export plugin system
export * from './plugin';

// Export utilities
export { createRuntime, createDevelopmentRuntime, createProductionRuntime } from './utils/factory';
export { ConfigValidator, configValidator } from './utils/ConfigValidator';

// ============================================================================
// Atomic Framework (New Architecture)
// ============================================================================
// The atomic module provides a developer-centric, lightweight framework
// based on structured Input → Processing → Output patterns.
// Import from '@ggakila/ionix-framework/atomic' for the full atomic API.
export * as atomic from './atomic';

// Re-export commonly used atomic components at top level for convenience
export {
  // Schema system
  BaseIOSchema,
  Schema,
  BasicChatInputSchema,
  BasicChatOutputSchema,
  
  // Agent system
  AtomicAgent,
  createAgent,
  
  // Tool system
  AtomicTool,
  AtomicToolRegistry,
  createTool,
  
  // Context system
  ChatHistory,
  SystemPromptGenerator,
  BaseContextProvider,
  
  // Gateway
  AgentRouter,
  createRouter,
  
  // Pipeline
  Pipeline,
  createPipeline,
  
  // Web tools
  WebSearchTool,
  WebFetchTool,
  WebScrapeTool,
  createWebSearchTool,
  createWebFetchTool,
  createWebScrapeTool,
  
  // Platform adapters
  WhatsAppAdapter,
  TelegramAdapter,
  SlackAdapter,
  
  // Errors
  AtomicError,
  SchemaValidationError,
} from './atomic';

// Version information
export const VERSION = '0.2.0-beta.1';