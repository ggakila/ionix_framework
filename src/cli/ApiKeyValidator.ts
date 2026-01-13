/**
 * API Key Validator for CLI Setup Wizard
 * Validates API keys by making test requests to provider APIs
 * 
 * Requirements: 12.3
 */

import { HTTPClient, createHTTPClient } from '../llm/HTTPClient';
import { validateApiKeyFormat, getApiKeyFormatError } from '../llm/AutoConfig';

export interface ValidationResult {
  valid: boolean;
  error?: string;
  details?: {
    provider: string;
    model?: string;
    organization?: string;
  };
}

/**
 * Validates an API key by making a test request to the provider
 */
export async function validateApiKey(
  provider: string,
  apiKey: string,
  options?: { timeout?: number; baseUrl?: string }
): Promise<ValidationResult> {
  // First, validate format
  const formatValid = validateApiKeyFormat(provider, apiKey);
  if (formatValid === false) {
    return {
      valid: false,
      error: getApiKeyFormatError(provider),
    };
  }

  const timeout = options?.timeout || 10000;

  try {
    switch (provider.toLowerCase()) {
      case 'openai':
        return await validateOpenAI(apiKey, timeout);
      case 'anthropic':
        return await validateAnthropic(apiKey, timeout);
      case 'openrouter':
        return await validateOpenRouter(apiKey, timeout);
      case 'together':
        return await validateTogether(apiKey, timeout, options?.baseUrl);
      case 'groq':
        return await validateGroq(apiKey, timeout);
      case 'fireworks':
        return await validateFireworks(apiKey, timeout);
      case 'perplexity':
        return await validatePerplexity(apiKey, timeout);
      case 'ollama':
      case 'local':
        return await validateOllama(timeout, options?.baseUrl);
      default:
        return {
          valid: true,
          details: { provider },
        };
    }
  } catch (error) {
    return {
      valid: false,
      error: `Failed to validate API key: ${(error as Error).message}`,
    };
  }
}

async function validateOpenAI(apiKey: string, timeout: number): Promise<ValidationResult> {
  const client = createHTTPClient({
    baseUrl: 'https://api.openai.com',
    timeout,
    maxRetries: 1,
    headers: {
      'Authorization': `Bearer ${apiKey}`,
    },
  });

  try {
    const response = await client.get<{ data: unknown[] }>('/v1/models');
    
    return {
      valid: true,
      details: {
        provider: 'openai',
      },
    };
  } catch (error) {
    const message = (error as Error).message;
    if (message.includes('401') || message.includes('Authentication')) {
      return {
        valid: false,
        error: 'Invalid OpenAI API key. Please check your key and try again.',
      };
    }
    return {
      valid: false,
      error: `Failed to connect to OpenAI: ${message}`,
    };
  }
}

async function validateAnthropic(apiKey: string, timeout: number): Promise<ValidationResult> {
  const client = createHTTPClient({
    baseUrl: 'https://api.anthropic.com',
    timeout,
    maxRetries: 1,
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
  });

  try {
    // Anthropic doesn't have a models endpoint, so we make a minimal chat request
    await client.post<unknown>('/v1/messages', {
      model: 'claude-3-haiku-20240307',
      max_tokens: 1,
      messages: [{ role: 'user', content: 'Hi' }],
    });

    return {
      valid: true,
      details: {
        provider: 'anthropic',
      },
    };
  } catch (error) {
    const message = (error as Error).message;
    if (message.includes('401') || message.includes('Authentication') || message.includes('invalid_api_key')) {
      return {
        valid: false,
        error: 'Invalid Anthropic API key. Please check your key and try again.',
      };
    }
    return {
      valid: false,
      error: `Failed to connect to Anthropic: ${message}`,
    };
  }
}

async function validateOpenRouter(apiKey: string, timeout: number): Promise<ValidationResult> {
  const client = createHTTPClient({
    baseUrl: 'https://openrouter.ai/api',
    timeout,
    maxRetries: 1,
    headers: {
      'Authorization': `Bearer ${apiKey}`,
    },
  });

  try {
    await client.get<unknown>('/v1/models');
    
    return {
      valid: true,
      details: {
        provider: 'openrouter',
      },
    };
  } catch (error) {
    const message = (error as Error).message;
    if (message.includes('401') || message.includes('Authentication')) {
      return {
        valid: false,
        error: 'Invalid OpenRouter API key. Please check your key and try again.',
      };
    }
    return {
      valid: false,
      error: `Failed to connect to OpenRouter: ${message}`,
    };
  }
}

async function validateTogether(
  apiKey: string,
  timeout: number,
  baseUrl?: string
): Promise<ValidationResult> {
  const client = createHTTPClient({
    baseUrl: baseUrl || 'https://api.together.xyz',
    timeout,
    maxRetries: 1,
    headers: {
      'Authorization': `Bearer ${apiKey}`,
    },
  });

  try {
    await client.get<unknown>('/v1/models');
    
    return {
      valid: true,
      details: {
        provider: 'together',
      },
    };
  } catch (error) {
    const message = (error as Error).message;
    if (message.includes('401') || message.includes('Authentication')) {
      return {
        valid: false,
        error: 'Invalid Together AI API key. Please check your key and try again.',
      };
    }
    return {
      valid: false,
      error: `Failed to connect to Together AI: ${message}`,
    };
  }
}

async function validateGroq(apiKey: string, timeout: number): Promise<ValidationResult> {
  const client = createHTTPClient({
    baseUrl: 'https://api.groq.com/openai',
    timeout,
    maxRetries: 1,
    headers: {
      'Authorization': `Bearer ${apiKey}`,
    },
  });

  try {
    await client.get<unknown>('/v1/models');
    
    return {
      valid: true,
      details: {
        provider: 'groq',
      },
    };
  } catch (error) {
    const message = (error as Error).message;
    if (message.includes('401') || message.includes('Authentication')) {
      return {
        valid: false,
        error: 'Invalid Groq API key. Please check your key and try again.',
      };
    }
    return {
      valid: false,
      error: `Failed to connect to Groq: ${message}`,
    };
  }
}

async function validateFireworks(apiKey: string, timeout: number): Promise<ValidationResult> {
  const client = createHTTPClient({
    baseUrl: 'https://api.fireworks.ai/inference',
    timeout,
    maxRetries: 1,
    headers: {
      'Authorization': `Bearer ${apiKey}`,
    },
  });

  try {
    await client.get<unknown>('/v1/models');
    
    return {
      valid: true,
      details: {
        provider: 'fireworks',
      },
    };
  } catch (error) {
    const message = (error as Error).message;
    if (message.includes('401') || message.includes('Authentication')) {
      return {
        valid: false,
        error: 'Invalid Fireworks API key. Please check your key and try again.',
      };
    }
    return {
      valid: false,
      error: `Failed to connect to Fireworks: ${message}`,
    };
  }
}

async function validatePerplexity(apiKey: string, timeout: number): Promise<ValidationResult> {
  const client = createHTTPClient({
    baseUrl: 'https://api.perplexity.ai',
    timeout,
    maxRetries: 1,
    headers: {
      'Authorization': `Bearer ${apiKey}`,
    },
  });

  try {
    // Perplexity doesn't have a models endpoint, make a minimal chat request
    await client.post<unknown>('/chat/completions', {
      model: 'llama-3.1-sonar-small-128k-online',
      max_tokens: 1,
      messages: [{ role: 'user', content: 'Hi' }],
    });

    return {
      valid: true,
      details: {
        provider: 'perplexity',
      },
    };
  } catch (error) {
    const message = (error as Error).message;
    if (message.includes('401') || message.includes('Authentication')) {
      return {
        valid: false,
        error: 'Invalid Perplexity API key. Please check your key and try again.',
      };
    }
    return {
      valid: false,
      error: `Failed to connect to Perplexity: ${message}`,
    };
  }
}

async function validateOllama(timeout: number, baseUrl?: string): Promise<ValidationResult> {
  const url = baseUrl || 'http://localhost:11434';
  const client = createHTTPClient({
    baseUrl: url,
    timeout,
    maxRetries: 1,
  });

  try {
    const response = await client.get<{ models?: Array<{ name: string }> }>('/api/tags');
    const models = response.data.models || [];
    
    return {
      valid: true,
      details: {
        provider: 'ollama',
        model: models.length > 0 ? models[0].name : undefined,
      },
    };
  } catch (error) {
    return {
      valid: false,
      error: `Failed to connect to Ollama at ${url}. Is Ollama running?`,
    };
  }
}

/**
 * Get provider display name
 */
export function getProviderDisplayName(provider: string): string {
  const names: Record<string, string> = {
    openai: 'OpenAI',
    anthropic: 'Anthropic',
    openrouter: 'OpenRouter',
    together: 'Together AI',
    groq: 'Groq',
    fireworks: 'Fireworks',
    perplexity: 'Perplexity',
    ollama: 'Ollama',
    local: 'Local Model',
  };
  return names[provider.toLowerCase()] || provider;
}

/**
 * Get environment variable name for a provider
 */
export function getProviderEnvVar(provider: string): string {
  const envVars: Record<string, string> = {
    openai: 'OPENAI_API_KEY',
    anthropic: 'ANTHROPIC_API_KEY',
    openrouter: 'OPENROUTER_API_KEY',
    together: 'TOGETHER_API_KEY',
    groq: 'GROQ_API_KEY',
    fireworks: 'FIREWORKS_API_KEY',
    perplexity: 'PERPLEXITY_API_KEY',
    ollama: 'OLLAMA_HOST',
    local: 'OLLAMA_HOST',
  };
  return envVars[provider.toLowerCase()] || `${provider.toUpperCase()}_API_KEY`;
}
