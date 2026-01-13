/**
 * HTTP Client with Retry Logic for LLM Providers
 * Implements exponential backoff, retry-after header support, and streaming
 * 
 * Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 1.6, 2.5, 3.4
 */

import { ExecutionError, TransportError, ErrorCodes } from '../types/error';

/**
 * Configuration for the HTTP client
 */
export interface HTTPClientConfig {
  baseUrl: string;
  timeout?: number;        // Default: 30000ms
  maxRetries?: number;     // Default: 3
  retryDelay?: number;     // Base delay in ms, default: 1000
  headers?: Record<string, string>;
}

/**
 * Options for individual requests
 */
export interface RequestOptions {
  timeout?: number;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/**
 * Response from HTTP requests
 */
export interface HTTPResponse<T = unknown> {
  data: T;
  status: number;
  headers: Record<string, string>;
}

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
  }
}

/**
 * Determines if an HTTP status code is retryable
 */
export function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status < 600);
}

/**
 * Calculates exponential backoff delay
 * @param attempt Current attempt number (0-indexed)
 * @param baseDelay Base delay in milliseconds
 * @param retryAfter Optional retry-after value from server (in seconds)
 * @returns Delay in milliseconds
 */
export function calculateBackoffDelay(
  attempt: number,
  baseDelay: number,
  retryAfter?: number
): number {
  // If retry-after is provided, use it (convert from seconds to ms)
  if (retryAfter !== undefined && retryAfter > 0) {
    return retryAfter * 1000;
  }
  
  // Exponential backoff: baseDelay * 2^attempt
  // With jitter to prevent thundering herd
  const exponentialDelay = baseDelay * Math.pow(2, attempt);
  const jitter = Math.random() * 0.1 * exponentialDelay; // 10% jitter
  return Math.floor(exponentialDelay + jitter);
}

/**
 * Parses retry-after header value
 * @param headerValue The retry-after header value (seconds or HTTP date)
 * @returns Delay in seconds, or undefined if invalid
 */
export function parseRetryAfterHeader(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  
  // Try parsing as number (seconds)
  const seconds = parseInt(headerValue, 10);
  if (!isNaN(seconds) && seconds > 0) {
    return seconds;
  }
  
  // Try parsing as HTTP date
  const date = new Date(headerValue);
  if (!isNaN(date.getTime())) {
    const delayMs = date.getTime() - Date.now();
    if (delayMs > 0) {
      return Math.ceil(delayMs / 1000);
    }
  }
  
  return undefined;
}

/**
 * Sleep utility for delays
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * HTTP Client with retry logic for LLM provider APIs
 */
export class HTTPClient {
  private baseUrl: string;
  private timeout: number;
  private maxRetries: number;
  private retryDelay: number;
  private defaultHeaders: Record<string, string>;

  constructor(config: HTTPClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, ''); // Remove trailing slash
    this.timeout = config.timeout ?? 30000;
    this.maxRetries = config.maxRetries ?? 3;
    this.retryDelay = config.retryDelay ?? 1000;
    this.defaultHeaders = {
      'User-Agent': 'Ionix/1.0',
      'Content-Type': 'application/json',
      ...config.headers,
    };
  }

  /**
   * Makes a POST request with retry logic
   */
  async post<T>(
    endpoint: string,
    body: unknown,
    options?: RequestOptions
  ): Promise<HTTPResponse<T>> {
    return this.request<T>('POST', endpoint, body, options);
  }

  /**
   * Makes a GET request with retry logic
   */
  async get<T>(
    endpoint: string,
    options?: RequestOptions
  ): Promise<HTTPResponse<T>> {
    return this.request<T>('GET', endpoint, undefined, options);
  }

  /**
   * Core request method with retry logic
   */
  private async request<T>(
    method: string,
    endpoint: string,
    body?: unknown,
    options?: RequestOptions
  ): Promise<HTTPResponse<T>> {
    const url = `${this.baseUrl}${endpoint}`;
    const timeout = options?.timeout ?? this.timeout;
    const headers = {
      ...this.defaultHeaders,
      ...options?.headers,
    };

    let lastError: Error | undefined;
    let lastStatus: number | undefined;
    let lastRetryAfter: number | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      // Create abort controller for timeout
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeout);
      
      // Combine with external signal if provided
      const signal = options?.signal 
        ? this.combineSignals(options.signal, controller.signal)
        : controller.signal;

      try {
        const fetchOptions: RequestInit = {
          method,
          headers,
          signal,
        };

        if (body !== undefined) {
          fetchOptions.body = JSON.stringify(body);
        }

        const response = await fetch(url, fetchOptions);
        clearTimeout(timeoutId);

        // Parse response headers
        const responseHeaders: Record<string, string> = {};
        response.headers.forEach((value, key) => {
          responseHeaders[key.toLowerCase()] = value;
        });

        // Check for retryable errors
        if (isRetryableStatus(response.status)) {
          lastStatus = response.status;
          lastRetryAfter = parseRetryAfterHeader(
            response.headers.get('retry-after')
          );

          // If we have more retries, wait and continue
          if (attempt < this.maxRetries) {
            const delay = calculateBackoffDelay(
              attempt,
              this.retryDelay,
              lastRetryAfter
            );
            await sleep(delay);
            continue;
          }

          // Max retries exceeded
          const errorBody = await this.safeParseJson(response);
          throw new TransportError(
            `Request failed after ${this.maxRetries + 1} attempts: HTTP ${response.status}`,
            ErrorCodes.MAX_RETRIES_EXCEEDED,
            false,
            undefined,
            {
              metadata: {
                status: response.status,
                retryAfter: lastRetryAfter,
                lastError: errorBody,
              },
            }
          );
        }

        // Non-retryable error
        if (!response.ok) {
          const errorBody = await this.safeParseJson(response);
          throw this.createErrorFromResponse(response.status, errorBody, responseHeaders);
        }

        // Success - parse response
        const data = await response.json() as T;
        return {
          data,
          status: response.status,
          headers: responseHeaders,
        };

      } catch (error) {
        clearTimeout(timeoutId);
        lastError = error as Error;

        // Handle abort/timeout
        if (error instanceof Error && error.name === 'AbortError') {
          if (attempt < this.maxRetries) {
            const delay = calculateBackoffDelay(attempt, this.retryDelay);
            await sleep(delay);
            continue;
          }
          throw new TransportError(
            'Request timed out',
            ErrorCodes.REQUEST_TIMEOUT,
            true
          );
        }

        // Handle network errors (retryable)
        if (error instanceof TypeError && error.message.includes('fetch')) {
          if (attempt < this.maxRetries) {
            const delay = calculateBackoffDelay(attempt, this.retryDelay);
            await sleep(delay);
            continue;
          }
          throw new TransportError(
            `Network error: ${error.message}`,
            ErrorCodes.CONNECTION_FAILED,
            true
          );
        }

        // Re-throw non-retryable errors
        if (error instanceof TransportError || error instanceof ExecutionError) {
          throw error;
        }

        // Unknown error - wrap and throw
        throw new ExecutionError(
          `HTTP request failed: ${(error as Error).message}`,
          'HTTP_ERROR',
          false
        );
      }
    }

    // Should not reach here, but handle just in case
    throw new TransportError(
      `Request failed after ${this.maxRetries + 1} attempts`,
      ErrorCodes.MAX_RETRIES_EXCEEDED,
      false,
      undefined,
      {
        metadata: {
          lastStatus,
          lastRetryAfter,
          lastError: lastError?.message,
        },
      }
    );
  }


  /**
   * Streams a POST request, yielding chunks as they arrive
   * Supports SSE (Server-Sent Events) format for OpenAI/Anthropic
   */
  async *streamSSE(
    endpoint: string,
    body: unknown,
    options?: RequestOptions
  ): AsyncIterable<string> {
    const url = `${this.baseUrl}${endpoint}`;
    const timeout = options?.timeout ?? this.timeout;
    const headers = {
      ...this.defaultHeaders,
      'Accept': 'text/event-stream',
      ...options?.headers,
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    
    const signal = options?.signal 
      ? this.combineSignals(options.signal, controller.signal)
      : controller.signal;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorBody = await this.safeParseJson(response);
        const responseHeaders: Record<string, string> = {};
        response.headers.forEach((value, key) => {
          responseHeaders[key.toLowerCase()] = value;
        });
        throw this.createErrorFromResponse(response.status, errorBody, responseHeaders);
      }

      if (!response.body) {
        throw new TransportError(
          'Response body is null',
          ErrorCodes.RESPONSE_ERROR,
          false
        );
      }

      // Parse SSE stream
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        
        // Process complete SSE events
        const lines = buffer.split('\n');
        buffer = lines.pop() || ''; // Keep incomplete line in buffer

        for (const line of lines) {
          const trimmed = line.trim();
          
          // Skip empty lines and comments
          if (!trimmed || trimmed.startsWith(':')) continue;
          
          // Parse data lines
          if (trimmed.startsWith('data: ')) {
            const data = trimmed.slice(6);
            
            // Check for stream end marker
            if (data === '[DONE]') {
              return;
            }
            
            yield data;
          }
        }
      }

      // Process any remaining data in buffer
      if (buffer.trim()) {
        const trimmed = buffer.trim();
        if (trimmed.startsWith('data: ')) {
          const data = trimmed.slice(6);
          if (data !== '[DONE]') {
            yield data;
          }
        }
      }

    } catch (error) {
      clearTimeout(timeoutId);
      
      if (error instanceof Error && error.name === 'AbortError') {
        throw new TransportError(
          'Stream timed out',
          ErrorCodes.REQUEST_TIMEOUT,
          true
        );
      }
      
      if (error instanceof TransportError || error instanceof ExecutionError) {
        throw error;
      }
      
      throw new TransportError(
        `Stream error: ${(error as Error).message}`,
        ErrorCodes.RESPONSE_ERROR,
        false
      );
    }
  }

  /**
   * Streams a POST request, yielding NDJSON (newline-delimited JSON) chunks
   * Used for Ollama API
   */
  async *streamNDJSON(
    endpoint: string,
    body: unknown,
    options?: RequestOptions
  ): AsyncIterable<string> {
    const url = `${this.baseUrl}${endpoint}`;
    const timeout = options?.timeout ?? this.timeout;
    const headers = {
      ...this.defaultHeaders,
      ...options?.headers,
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    
    const signal = options?.signal 
      ? this.combineSignals(options.signal, controller.signal)
      : controller.signal;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorBody = await this.safeParseJson(response);
        const responseHeaders: Record<string, string> = {};
        response.headers.forEach((value, key) => {
          responseHeaders[key.toLowerCase()] = value;
        });
        throw this.createErrorFromResponse(response.status, errorBody, responseHeaders);
      }

      if (!response.body) {
        throw new TransportError(
          'Response body is null',
          ErrorCodes.RESPONSE_ERROR,
          false
        );
      }

      // Parse NDJSON stream
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        
        // Process complete JSON lines
        const lines = buffer.split('\n');
        buffer = lines.pop() || ''; // Keep incomplete line in buffer

        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed) {
            yield trimmed;
          }
        }
      }

      // Process any remaining data in buffer
      if (buffer.trim()) {
        yield buffer.trim();
      }

    } catch (error) {
      clearTimeout(timeoutId);
      
      if (error instanceof Error && error.name === 'AbortError') {
        throw new TransportError(
          'Stream timed out',
          ErrorCodes.REQUEST_TIMEOUT,
          true
        );
      }
      
      if (error instanceof TransportError || error instanceof ExecutionError) {
        throw error;
      }
      
      throw new TransportError(
        `Stream error: ${(error as Error).message}`,
        ErrorCodes.RESPONSE_ERROR,
        false
      );
    }
  }

  /**
   * Safely parse JSON from response, returning null on failure
   */
  private async safeParseJson(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  /**
   * Creates an appropriate error from HTTP response
   */
  private createErrorFromResponse(
    status: number,
    body: unknown,
    headers: Record<string, string>
  ): Error {
    const message = this.extractErrorMessage(body);
    const retryAfter = parseRetryAfterHeader(headers['retry-after']);

    switch (status) {
      case 401:
      case 403:
        return new TransportError(
          `Authentication failed: ${message}`,
          ErrorCodes.UNAUTHORIZED,
          false,
          undefined,
          { metadata: { status, body } }
        );
      
      case 404:
        return new TransportError(
          `Not found: ${message}`,
          ErrorCodes.RESPONSE_ERROR,
          false,
          undefined,
          { metadata: { status, body } }
        );
      
      case 429:
        return new TransportError(
          `Rate limit exceeded: ${message}`,
          ErrorCodes.MAX_RETRIES_EXCEEDED,
          true,
          undefined,
          { metadata: { status, retryAfter, body } }
        );
      
      default:
        return new TransportError(
          `HTTP ${status}: ${message}`,
          ErrorCodes.RESPONSE_ERROR,
          status >= 500,
          undefined,
          { metadata: { status, body } }
        );
    }
  }

  /**
   * Extracts error message from response body
   */
  private extractErrorMessage(body: unknown): string {
    if (!body) return 'Unknown error';
    
    if (typeof body === 'string') return body;
    
    if (typeof body === 'object') {
      const obj = body as Record<string, unknown>;
      
      // Common error message locations
      if (typeof obj.error === 'string') return obj.error;
      if (typeof obj.message === 'string') return obj.message;
      if (obj.error && typeof obj.error === 'object') {
        const errorObj = obj.error as Record<string, unknown>;
        if (typeof errorObj.message === 'string') return errorObj.message;
      }
      
      return JSON.stringify(body);
    }
    
    return String(body);
  }

  /**
   * Combines multiple abort signals into one
   */
  private combineSignals(signal1: AbortSignal, signal2: AbortSignal): AbortSignal {
    const controller = new AbortController();
    
    const abort = () => controller.abort();
    
    signal1.addEventListener('abort', abort);
    signal2.addEventListener('abort', abort);
    
    // If either is already aborted, abort immediately
    if (signal1.aborted || signal2.aborted) {
      controller.abort();
    }
    
    return controller.signal;
  }

  /**
   * Updates the base URL
   */
  setBaseUrl(baseUrl: string): void {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  /**
   * Updates default headers
   */
  setHeaders(headers: Record<string, string>): void {
    this.defaultHeaders = {
      ...this.defaultHeaders,
      ...headers,
    };
  }

  /**
   * Gets the current configuration
   */
  getConfig(): HTTPClientConfig {
    return {
      baseUrl: this.baseUrl,
      timeout: this.timeout,
      maxRetries: this.maxRetries,
      retryDelay: this.retryDelay,
      headers: { ...this.defaultHeaders },
    };
  }
}

/**
 * Creates an HTTP client with the given configuration
 */
export function createHTTPClient(config: HTTPClientConfig): HTTPClient {
  return new HTTPClient(config);
}
