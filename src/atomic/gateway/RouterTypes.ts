/**
 * Types for the AgentRouter (API Gateway)
 */

/**
 * Authentication configuration
 */
export interface AuthConfig {
  type: 'apiKey' | 'jwt' | 'custom' | 'none';
  apiKeys?: string[];
  jwtSecret?: string;
  customValidator?: (request: RouterRequest) => Promise<boolean>;
}

/**
 * CORS configuration
 */
export interface CorsConfig {
  origins?: string[];
  methods?: string[];
  headers?: string[];
  credentials?: boolean;
}

/**
 * Rate limiting configuration
 */
export interface RateLimitConfig {
  windowMs?: number;
  maxRequests?: number;
  keyGenerator?: (request: RouterRequest) => string;
}

/**
 * Router configuration
 */
export interface RouterConfig {
  port?: number;
  basePath?: string;
  auth?: AuthConfig;
  cors?: CorsConfig;
  rateLimit?: RateLimitConfig;
}

/**
 * Incoming request to the router
 */
export interface RouterRequest {
  agentId: string;
  input: unknown;
  headers?: Record<string, string>;
  metadata?: Record<string, unknown>;
}

/**
 * Response from the router
 */
export interface RouterResponse {
  success: boolean;
  output?: unknown;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
  metadata?: {
    agentId: string;
    duration: number;
    timestamp: string;
  };
}

/**
 * Hook context for pre-request
 */
export interface PreRequestContext {
  agentId: string;
  input: unknown;
  headers?: Record<string, string>;
}

/**
 * Hook context for post-request
 */
export interface PostRequestContext {
  agentId: string;
  input: unknown;
  output: unknown;
  duration: number;
}

/**
 * Hook handler types
 */
export type PreRequestHook = (ctx: PreRequestContext) => Promise<unknown | void>;
export type PostRequestHook = (ctx: PostRequestContext) => Promise<unknown | void>;

/**
 * WebSocket message types
 */
export interface WebSocketMessage {
  type: 'input' | 'chunk' | 'complete' | 'error';
  agentId?: string;
  data?: unknown;
  error?: string;
}

/**
 * Authentication error
 */
export class AuthenticationError extends Error {
  constructor(message: string = 'Authentication failed') {
    super(message);
    this.name = 'AuthenticationError';
  }
}

/**
 * Rate limit error
 */
export class RateLimitError extends Error {
  constructor(
    message: string = 'Rate limit exceeded',
    public readonly retryAfter?: number
  ) {
    super(message);
    this.name = 'RateLimitError';
  }
}

/**
 * Agent not found error
 */
export class AgentNotFoundError extends Error {
  constructor(agentId: string) {
    super(`Agent not found: ${agentId}`);
    this.name = 'AgentNotFoundError';
  }
}

/**
 * Validation error for router requests
 */
export class RouterValidationError extends Error {
  constructor(
    message: string,
    public readonly field?: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'RouterValidationError';
  }
}
