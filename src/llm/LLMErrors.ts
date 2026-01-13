/**
 * LLM Error Handling
 * Comprehensive error types and utilities for LLM providers
 * 
 * Requirements: 6.1, 6.2, 6.3, 6.4, 6.5
 */

/**
 * Error codes specific to LLM API errors
 */
export type LLMErrorCode =
  | 'AUTH_ERROR'           // Invalid or missing API key
  | 'RATE_LIMIT'           // Rate limit exceeded
  | 'MODEL_NOT_FOUND'      // Requested model doesn't exist
  | 'CONTEXT_LENGTH'       // Input too long
  | 'CONTENT_FILTER'       // Content blocked by safety filter
  | 'SERVER_ERROR'         // Provider server error
  | 'NETWORK_ERROR'        // Connection failed
  | 'TIMEOUT'              // Request timed out
  | 'INVALID_REQUEST';     // Malformed request

/**
 * LLM-specific error with additional context
 */
export class LLMError extends Error {
  constructor(
    message: string,
    public code: LLMErrorCode,
    public provider: string,
    public statusCode?: number,
    public retryAfter?: number,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'LLMError';
    Error.captureStackTrace?.(this, this.constructor);
  }

  /**
   * Creates an authentication error
   */
  static authError(provider: string, message?: string, statusCode?: number): LLMError {
    return new LLMError(
      message || 'Invalid or missing API key',
      'AUTH_ERROR',
      provider,
      statusCode || 401
    );
  }

  /**
   * Creates a rate limit error
   */
  static rateLimitError(
    provider: string,
    retryAfter?: number,
    message?: string,
    statusCode?: number
  ): LLMError {
    return new LLMError(
      message || 'Rate limit exceeded',
      'RATE_LIMIT',
      provider,
      statusCode || 429,
      retryAfter
    );
  }

  /**
   * Creates a model not found error
   */
  static modelNotFoundError(
    provider: string,
    model: string,
    availableModels?: string[]
  ): LLMError {
    let message = `Model '${model}' not found`;
    if (availableModels && availableModels.length > 0) {
      message += `. Available models: ${availableModels.slice(0, 5).join(', ')}`;
      if (availableModels.length > 5) {
        message += ` and ${availableModels.length - 5} more`;
      }
    }
    return new LLMError(
      message,
      'MODEL_NOT_FOUND',
      provider,
      404,
      undefined,
      { requestedModel: model, availableModels }
    );
  }

  /**
   * Creates a context length error
   */
  static contextLengthError(
    provider: string,
    tokenCount: number,
    tokenLimit: number
  ): LLMError {
    return new LLMError(
      `Context length exceeded: ${tokenCount} tokens used, limit is ${tokenLimit}`,
      'CONTEXT_LENGTH',
      provider,
      400,
      undefined,
      { tokenCount, tokenLimit }
    );
  }

  /**
   * Creates a content filter error
   */
  static contentFilterError(provider: string, reason?: string): LLMError {
    return new LLMError(
      reason || 'Content blocked by safety filter',
      'CONTENT_FILTER',
      provider,
      400
    );
  }

  /**
   * Creates a server error
   */
  static serverError(provider: string, message?: string, statusCode?: number): LLMError {
    return new LLMError(
      message || 'Provider server error',
      'SERVER_ERROR',
      provider,
      statusCode || 500
    );
  }

  /**
   * Creates a network error
   */
  static networkError(provider: string, message?: string): LLMError {
    return new LLMError(
      message || 'Network connection failed',
      'NETWORK_ERROR',
      provider
    );
  }

  /**
   * Creates a timeout error
   */
  static timeoutError(provider: string, timeoutMs?: number): LLMError {
    const message = timeoutMs 
      ? `Request timed out after ${timeoutMs}ms`
      : 'Request timed out';
    return new LLMError(message, 'TIMEOUT', provider);
  }

  /**
   * Creates an invalid request error
   */
  static invalidRequestError(provider: string, message: string): LLMError {
    return new LLMError(message, 'INVALID_REQUEST', provider, 400);
  }

  /**
   * Converts error to JSON for logging/serialization
   */
  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      message: this.message,
      code: this.code,
      provider: this.provider,
      statusCode: this.statusCode,
      retryAfter: this.retryAfter,
      details: this.details,
      stack: this.stack,
    };
  }

  /**
   * Checks if error is retryable
   */
  isRetryable(): boolean {
    return ['RATE_LIMIT', 'SERVER_ERROR', 'NETWORK_ERROR', 'TIMEOUT'].includes(this.code);
  }
}

/**
 * Parses provider-specific error responses into LLMError
 */
export function parseProviderError(
  provider: string,
  statusCode: number,
  body: unknown,
  headers?: Record<string, string>
): LLMError {
  const errorBody = body as Record<string, unknown> | null;
  const errorMessage = extractErrorMessage(errorBody);
  const retryAfter = headers?.['retry-after'] 
    ? parseInt(headers['retry-after'], 10) 
    : undefined;

  // Parse based on status code
  switch (statusCode) {
    case 401:
    case 403:
      return LLMError.authError(provider, errorMessage, statusCode);
    
    case 404:
      return new LLMError(
        errorMessage || 'Resource not found',
        'MODEL_NOT_FOUND',
        provider,
        statusCode,
        undefined,
        { originalError: errorBody }
      );
    
    case 429:
      return LLMError.rateLimitError(provider, retryAfter, errorMessage, statusCode);
    
    case 400:
      // Check for specific error types
      if (isContextLengthError(errorBody)) {
        const { tokenCount, tokenLimit } = extractTokenInfo(errorBody);
        return LLMError.contextLengthError(provider, tokenCount, tokenLimit);
      }
      if (isContentFilterError(errorBody)) {
        return LLMError.contentFilterError(provider, errorMessage);
      }
      return LLMError.invalidRequestError(provider, errorMessage || 'Invalid request');
    
    default:
      if (statusCode >= 500) {
        return LLMError.serverError(provider, errorMessage, statusCode);
      }
      return new LLMError(
        errorMessage || `HTTP ${statusCode} error`,
        'INVALID_REQUEST',
        provider,
        statusCode,
        undefined,
        { originalError: errorBody }
      );
  }
}

/**
 * Extracts error message from various error response formats
 */
function extractErrorMessage(body: unknown): string {
  if (!body) return 'Unknown error';
  if (typeof body === 'string') return body;
  
  const obj = body as Record<string, unknown>;
  
  // OpenAI format
  if (obj.error && typeof obj.error === 'object') {
    const error = obj.error as Record<string, unknown>;
    if (typeof error.message === 'string') return error.message;
  }
  
  // Anthropic format
  if (typeof obj.error === 'string') return obj.error;
  if (typeof obj.message === 'string') return obj.message;
  
  // Generic
  if (obj.detail && typeof obj.detail === 'string') return obj.detail;
  
  return JSON.stringify(body);
}

/**
 * Checks if error is a context length error
 */
function isContextLengthError(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  
  const obj = body as Record<string, unknown>;
  const message = extractErrorMessage(body).toLowerCase();
  
  return message.includes('context length') ||
         message.includes('token') ||
         message.includes('too long') ||
         obj.code === 'context_length_exceeded';
}

/**
 * Checks if error is a content filter error
 */
function isContentFilterError(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  
  const obj = body as Record<string, unknown>;
  const message = extractErrorMessage(body).toLowerCase();
  
  return message.includes('content filter') ||
         message.includes('safety') ||
         message.includes('blocked') ||
         obj.code === 'content_filter';
}

/**
 * Extracts token count and limit from error response
 */
function extractTokenInfo(body: unknown): { tokenCount: number; tokenLimit: number } {
  const obj = body as Record<string, unknown>;
  
  // Try to extract from error details
  if (obj.error && typeof obj.error === 'object') {
    const error = obj.error as Record<string, unknown>;
    if (typeof error.param === 'string' && error.param.includes('token')) {
      // Parse from message
      const message = extractErrorMessage(body);
      const match = message.match(/(\d+)\s*tokens?.*?(\d+)/i);
      if (match) {
        return {
          tokenCount: parseInt(match[1], 10),
          tokenLimit: parseInt(match[2], 10),
        };
      }
    }
  }
  
  return { tokenCount: 0, tokenLimit: 0 };
}
