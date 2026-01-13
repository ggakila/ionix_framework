/**
 * Auto-Configuration for LLM Providers
 * Zero-config quick start with environment variable detection
 * 
 * Requirements: 7.1, 7.2, 7.3, 7.4
 */

import { LLMProvider } from '../types/llm';
import { ValidationError, ErrorCodes } from '../types/error';
import {
  OpenAIProvider,
  AnthropicProvider,
  LocalModelProvider,
  OpenAICompatibleProvider,
  LLMProviderConfig,
} from './LLMProvider';

/**
 * Provider configuration with environment variable mapping
 */
interface ProviderEnvConfig {
  name: string;
  envVar: string;
  defaultModel: string;
  modelEnvVar?: string;
  baseUrl?: string;
  createProvider: (config: LLMProviderConfig) => LLMProvider;
}

/**
 * Supported providers with their environment variable mappings
 */
const PROVIDER_CONFIGS: ProviderEnvConfig[] = [
  {
    name: 'openai',
    envVar: 'OPENAI_API_KEY',
    defaultModel: 'gpt-4o',
    modelEnvVar: 'OPENAI_DEFAULT_MODEL',
    createProvider: (config) => new OpenAIProvider(config),
  },
  {
    name: 'anthropic',
    envVar: 'ANTHROPIC_API_KEY',
    defaultModel: 'claude-3-5-sonnet-20241022',
    modelEnvVar: 'ANTHROPIC_DEFAULT_MODEL',
    createProvider: (config) => new AnthropicProvider(config),
  },
  {
    name: 'openrouter',
    envVar: 'OPENROUTER_API_KEY',
    defaultModel: 'anthropic/claude-3.5-sonnet',
    modelEnvVar: 'OPENROUTER_DEFAULT_MODEL',
    baseUrl: 'https://openrouter.ai/api/v1',
    createProvider: (config) => new OpenAICompatibleProvider({
      ...config,
      baseUrl: config.baseUrl || 'https://openrouter.ai/api/v1',
    }),
  },
  {
    name: 'together',
    envVar: 'TOGETHER_API_KEY',
    defaultModel: 'meta-llama/Llama-3.2-90B-Vision-Instruct-Turbo',
    modelEnvVar: 'TOGETHER_DEFAULT_MODEL',
    baseUrl: 'https://api.together.xyz/v1',
    createProvider: (config) => new OpenAICompatibleProvider({
      ...config,
      baseUrl: config.baseUrl || 'https://api.together.xyz/v1',
    }),
  },
  {
    name: 'groq',
    envVar: 'GROQ_API_KEY',
    defaultModel: 'llama-3.2-90b-vision-preview',
    modelEnvVar: 'GROQ_DEFAULT_MODEL',
    baseUrl: 'https://api.groq.com/openai/v1',
    createProvider: (config) => new OpenAICompatibleProvider({
      ...config,
      baseUrl: config.baseUrl || 'https://api.groq.com/openai/v1',
    }),
  },
  {
    name: 'fireworks',
    envVar: 'FIREWORKS_API_KEY',
    defaultModel: 'accounts/fireworks/models/llama-v3p2-90b-vision-instruct',
    modelEnvVar: 'FIREWORKS_DEFAULT_MODEL',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    createProvider: (config) => new OpenAICompatibleProvider({
      ...config,
      baseUrl: config.baseUrl || 'https://api.fireworks.ai/inference/v1',
    }),
  },
  {
    name: 'perplexity',
    envVar: 'PERPLEXITY_API_KEY',
    defaultModel: 'llama-3.1-sonar-large-128k-online',
    modelEnvVar: 'PERPLEXITY_DEFAULT_MODEL',
    baseUrl: 'https://api.perplexity.ai',
    createProvider: (config) => new OpenAICompatibleProvider({
      ...config,
      baseUrl: config.baseUrl || 'https://api.perplexity.ai',
    }),
  },
  {
    name: 'ollama',
    envVar: 'OLLAMA_HOST', // Ollama uses OLLAMA_HOST for base URL
    defaultModel: 'llama3.2',
    modelEnvVar: 'OLLAMA_DEFAULT_MODEL',
    baseUrl: 'http://localhost:11434',
    createProvider: (config) => new LocalModelProvider(config),
  },
];

/**
 * API key format patterns for validation
 */
const API_KEY_PATTERNS: Record<string, RegExp> = {
  openai: /^sk-[a-zA-Z0-9]{20,}$/,
  anthropic: /^sk-ant-[a-zA-Z0-9-]{20,}$/,
  openrouter: /^sk-or-[a-zA-Z0-9-]{20,}$/,
  together: /^[a-f0-9]{64}$/,
  groq: /^gsk_[a-zA-Z0-9]{20,}$/,
};

/**
 * Detects available providers based on environment variables
 * @returns Array of provider names that have API keys configured
 */
export function detectAvailableProviders(): string[] {
  const available: string[] = [];
  
  for (const config of PROVIDER_CONFIGS) {
    const apiKey = process.env[config.envVar];
    
    // For Ollama, check if OLLAMA_HOST is set or assume localhost
    if (config.name === 'ollama') {
      // Ollama is always "available" as it can run locally
      available.push(config.name);
      continue;
    }
    
    if (apiKey) {
      available.push(config.name);
    }
  }
  
  return available;
}

/**
 * Gets the default model for a provider
 * Checks environment variable first, then falls back to hardcoded default
 */
export function getDefaultModel(providerName: string): string {
  const config = PROVIDER_CONFIGS.find(c => c.name === providerName.toLowerCase());
  
  if (!config) {
    throw new ValidationError(
      `Unknown provider: ${providerName}`,
      ErrorCodes.PROVIDER_NOT_FOUND
    );
  }
  
  // Check environment variable first
  if (config.modelEnvVar) {
    const envModel = process.env[config.modelEnvVar];
    if (envModel) {
      return envModel;
    }
  }
  
  return config.defaultModel;
}

/**
 * Validates API key format for a provider
 * @returns true if valid, false if invalid format, undefined if no pattern defined
 */
export function validateApiKeyFormat(providerName: string, apiKey: string): boolean | undefined {
  const pattern = API_KEY_PATTERNS[providerName.toLowerCase()];
  
  if (!pattern) {
    // No pattern defined, can't validate format
    return undefined;
  }
  
  return pattern.test(apiKey);
}

/**
 * Gets a clear error message for invalid API key format
 */
export function getApiKeyFormatError(providerName: string): string {
  const provider = providerName.toLowerCase();
  
  switch (provider) {
    case 'openai':
      return 'OpenAI API keys should start with "sk-" followed by alphanumeric characters';
    case 'anthropic':
      return 'Anthropic API keys should start with "sk-ant-" followed by alphanumeric characters';
    case 'openrouter':
      return 'OpenRouter API keys should start with "sk-or-" followed by alphanumeric characters';
    case 'groq':
      return 'Groq API keys should start with "gsk_" followed by alphanumeric characters';
    case 'together':
      return 'Together AI API keys should be 64 hexadecimal characters';
    default:
      return `Invalid API key format for ${providerName}`;
  }
}

/**
 * Auto-configures a provider based on environment variables
 * @param providerName Optional provider name. If not specified, uses first available.
 * @returns Configured LLM provider
 */
export function autoConfigureProvider(providerName?: string): LLMProvider {
  // If provider specified, use it
  if (providerName) {
    return configureProvider(providerName);
  }
  
  // Auto-detect first available provider
  const available = detectAvailableProviders();
  
  // Filter out ollama from auto-detection (prefer cloud providers)
  const cloudProviders = available.filter(p => p !== 'ollama');
  
  if (cloudProviders.length > 0) {
    return configureProvider(cloudProviders[0]);
  }
  
  // Fall back to ollama if no cloud providers available
  if (available.includes('ollama')) {
    return configureProvider('ollama');
  }
  
  throw new ValidationError(
    'No LLM provider configured. Set one of: OPENAI_API_KEY, ANTHROPIC_API_KEY, ' +
    'OPENROUTER_API_KEY, TOGETHER_API_KEY, GROQ_API_KEY, or run Ollama locally.',
    ErrorCodes.MISSING_CONFIG
  );
}

/**
 * Configures a specific provider
 */
function configureProvider(providerName: string): LLMProvider {
  const config = PROVIDER_CONFIGS.find(c => c.name === providerName.toLowerCase());
  
  if (!config) {
    throw new ValidationError(
      `Unknown provider: ${providerName}`,
      ErrorCodes.PROVIDER_NOT_FOUND
    );
  }
  
  const apiKey = process.env[config.envVar];
  
  // Validate API key for non-Ollama providers
  if (config.name !== 'ollama') {
    if (!apiKey) {
      throw new ValidationError(
        `API key not found. Set ${config.envVar} environment variable.`,
        ErrorCodes.MISSING_CONFIG
      );
    }
    
    // Validate format if pattern exists
    const isValid = validateApiKeyFormat(config.name, apiKey);
    if (isValid === false) {
      throw new ValidationError(
        getApiKeyFormatError(config.name),
        ErrorCodes.INVALID_FORMAT
      );
    }
  }
  
  const defaultModel = getDefaultModel(config.name);
  
  const providerConfig: LLMProviderConfig = {
    name: config.name,
    apiKey,
    baseUrl: config.baseUrl,
    defaultModel,
  };
  
  return config.createProvider(providerConfig);
}

/**
 * Creates a provider with minimal configuration
 * Uses environment variables for API key and model selection
 */
export function createAutoProvider(options?: {
  provider?: string;
  model?: string;
  timeout?: number;
  maxRetries?: number;
}): LLMProvider {
  const providerName = options?.provider;
  const provider = autoConfigureProvider(providerName);
  
  // If model specified, we need to create a new provider with that model
  if (options?.model) {
    const config = PROVIDER_CONFIGS.find(c => c.name === provider.name);
    if (config) {
      const apiKey = process.env[config.envVar];
      return config.createProvider({
        name: config.name,
        apiKey,
        baseUrl: config.baseUrl,
        defaultModel: options.model,
        timeout: options.timeout,
        maxRetries: options.maxRetries,
      });
    }
  }
  
  return provider;
}

/**
 * Gets provider info for display
 */
export function getProviderInfo(providerName: string): {
  name: string;
  envVar: string;
  defaultModel: string;
  isConfigured: boolean;
} | undefined {
  const config = PROVIDER_CONFIGS.find(c => c.name === providerName.toLowerCase());
  
  if (!config) return undefined;
  
  const apiKey = process.env[config.envVar];
  
  return {
    name: config.name,
    envVar: config.envVar,
    defaultModel: getDefaultModel(config.name),
    isConfigured: config.name === 'ollama' || !!apiKey,
  };
}

/**
 * Lists all supported providers with their configuration status
 */
export function listProviders(): Array<{
  name: string;
  envVar: string;
  defaultModel: string;
  isConfigured: boolean;
}> {
  return PROVIDER_CONFIGS.map(config => ({
    name: config.name,
    envVar: config.envVar,
    defaultModel: getDefaultModel(config.name),
    isConfigured: config.name === 'ollama' || !!process.env[config.envVar],
  }));
}
