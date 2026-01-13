/**
 * AgentRouter - API Gateway for exposing agents via REST and WebSocket
 */

import { AtomicAgent } from '../agent/AtomicAgent';
import { BaseIOSchema } from '../schema/BaseIOSchema';
import {
  RouterConfig,
  RouterRequest,
  RouterResponse,
  AuthConfig,
  PreRequestHook,
  PostRequestHook,
  PreRequestContext,
  PostRequestContext,
  WebSocketMessage,
  AuthenticationError,
  RateLimitError,
  AgentNotFoundError,
  RouterValidationError,
} from './RouterTypes';

/**
 * Simple event emitter for hooks
 */
class HookEmitter {
  private preRequestHooks: PreRequestHook[] = [];
  private postRequestHooks: PostRequestHook[] = [];

  onPreRequest(handler: PreRequestHook): void {
    this.preRequestHooks.push(handler);
  }

  onPostRequest(handler: PostRequestHook): void {
    this.postRequestHooks.push(handler);
  }

  async emitPreRequest(ctx: PreRequestContext): Promise<unknown | void> {
    let result: unknown = ctx.input;
    for (const hook of this.preRequestHooks) {
      const hookResult = await hook({ ...ctx, input: result });
      if (hookResult !== undefined) {
        result = hookResult;
      }
    }
    return result;
  }

  async emitPostRequest(ctx: PostRequestContext): Promise<unknown | void> {
    let result: unknown = ctx.output;
    for (const hook of this.postRequestHooks) {
      const hookResult = await hook({ ...ctx, output: result });
      if (hookResult !== undefined) {
        result = hookResult;
      }
    }
    return result;
  }

  removePreRequestHook(handler: PreRequestHook): boolean {
    const index = this.preRequestHooks.indexOf(handler);
    if (index > -1) {
      this.preRequestHooks.splice(index, 1);
      return true;
    }
    return false;
  }

  removePostRequestHook(handler: PostRequestHook): boolean {
    const index = this.postRequestHooks.indexOf(handler);
    if (index > -1) {
      this.postRequestHooks.splice(index, 1);
      return true;
    }
    return false;
  }
}

/**
 * Rate limiter implementation
 */
class RateLimiter {
  private requests: Map<string, number[]> = new Map();
  private windowMs: number;
  private maxRequests: number;

  constructor(windowMs: number = 60000, maxRequests: number = 100) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
  }

  check(key: string): boolean {
    const now = Date.now();
    const windowStart = now - this.windowMs;
    
    let timestamps = this.requests.get(key) || [];
    timestamps = timestamps.filter(t => t > windowStart);
    
    if (timestamps.length >= this.maxRequests) {
      return false;
    }
    
    timestamps.push(now);
    this.requests.set(key, timestamps);
    return true;
  }

  getRetryAfter(key: string): number {
    const timestamps = this.requests.get(key) || [];
    if (timestamps.length === 0) return 0;
    
    const oldestInWindow = Math.min(...timestamps);
    return Math.max(0, oldestInWindow + this.windowMs - Date.now());
  }
}

/**
 * AgentRouter class - API Gateway for agents
 */
export class AgentRouter {
  private agents: Map<string, AtomicAgent<any, any>> = new Map();
  private config: RouterConfig;
  private hooks: HookEmitter;
  private rateLimiter?: RateLimiter;

  constructor(config: RouterConfig = {}) {
    this.config = {
      port: 3000,
      basePath: '/api/agents',
      ...config,
    };
    this.hooks = new HookEmitter();
    
    if (config.rateLimit) {
      this.rateLimiter = new RateLimiter(
        config.rateLimit.windowMs,
        config.rateLimit.maxRequests
      );
    }
  }

  /**
   * Register an agent with the router
   */
  registerAgent(id: string, agent: AtomicAgent<any, any>): void {
    this.agents.set(id, agent);
  }

  /**
   * Unregister an agent
   */
  unregisterAgent(id: string): boolean {
    return this.agents.delete(id);
  }

  /**
   * Get a registered agent
   */
  getAgent(id: string): AtomicAgent<any, any> | undefined {
    return this.agents.get(id);
  }

  /**
   * List all registered agent IDs
   */
  listAgents(): string[] {
    return Array.from(this.agents.keys());
  }

  /**
   * Validate authentication
   */
  async authenticate(request: RouterRequest): Promise<boolean> {
    const auth = this.config.auth;
    if (!auth || auth.type === 'none') {
      return true;
    }

    const authHeader = request.headers?.['authorization'] || request.headers?.['Authorization'];

    switch (auth.type) {
      case 'apiKey': {
        const apiKey = authHeader?.replace('Bearer ', '') || 
                       request.headers?.['x-api-key'] ||
                       request.headers?.['X-API-Key'];
        return auth.apiKeys?.includes(apiKey || '') ?? false;
      }
      
      case 'jwt': {
        if (!authHeader?.startsWith('Bearer ')) {
          return false;
        }
        const token = authHeader.slice(7);
        // Basic JWT validation - in production, use a proper JWT library
        try {
          const parts = token.split('.');
          if (parts.length !== 3) return false;
          // Verify signature would go here with auth.jwtSecret
          return true;
        } catch {
          return false;
        }
      }
      
      case 'custom': {
        if (auth.customValidator) {
          return auth.customValidator(request);
        }
        return false;
      }
      
      default:
        return false;
    }
  }

  /**
   * Check rate limit
   */
  checkRateLimit(request: RouterRequest): void {
    if (!this.rateLimiter) return;

    const key = this.config.rateLimit?.keyGenerator?.(request) || 
                request.headers?.['x-forwarded-for'] ||
                'default';

    if (!this.rateLimiter.check(key)) {
      throw new RateLimitError(
        'Rate limit exceeded',
        this.rateLimiter.getRetryAfter(key)
      );
    }
  }

  /**
   * Handle a REST request
   */
  async handleRequest(request: RouterRequest): Promise<RouterResponse> {
    const startTime = Date.now();
    
    try {
      // Check rate limit
      this.checkRateLimit(request);

      // Authenticate
      const isAuthenticated = await this.authenticate(request);
      if (!isAuthenticated) {
        throw new AuthenticationError();
      }

      // Get agent
      const agent = this.agents.get(request.agentId);
      if (!agent) {
        throw new AgentNotFoundError(request.agentId);
      }

      // Pre-request hook
      const modifiedInput = await this.hooks.emitPreRequest({
        agentId: request.agentId,
        input: request.input,
        headers: request.headers,
      });

      const inputToUse = modifiedInput !== undefined ? modifiedInput : request.input;

      // Validate input
      const inputSchema = agent.inputSchema;
      if (inputSchema && (inputSchema as any)._zodSchema) {
        const result = (inputSchema as any)._zodSchema.safeParse(inputToUse);
        if (!result.success) {
          throw new RouterValidationError(
            'Input validation failed',
            undefined,
            result.error.errors
          );
        }
      }

      // Run agent
      const output = await agent.runAsync(inputToUse as any);

      // Post-request hook
      const duration = Date.now() - startTime;
      const modifiedOutput = await this.hooks.emitPostRequest({
        agentId: request.agentId,
        input: inputToUse,
        output,
        duration,
      });

      return {
        success: true,
        output: modifiedOutput !== undefined ? modifiedOutput : output,
        metadata: {
          agentId: request.agentId,
          duration,
          timestamp: new Date().toISOString(),
        },
      };
    } catch (error) {
      const duration = Date.now() - startTime;
      
      if (error instanceof AuthenticationError) {
        return {
          success: false,
          error: {
            code: 'AUTHENTICATION_ERROR',
            message: error.message,
          },
          metadata: {
            agentId: request.agentId,
            duration,
            timestamp: new Date().toISOString(),
          },
        };
      }
      
      if (error instanceof RateLimitError) {
        return {
          success: false,
          error: {
            code: 'RATE_LIMIT_ERROR',
            message: error.message,
            details: { retryAfter: error.retryAfter },
          },
          metadata: {
            agentId: request.agentId,
            duration,
            timestamp: new Date().toISOString(),
          },
        };
      }
      
      if (error instanceof AgentNotFoundError) {
        return {
          success: false,
          error: {
            code: 'AGENT_NOT_FOUND',
            message: error.message,
          },
          metadata: {
            agentId: request.agentId,
            duration,
            timestamp: new Date().toISOString(),
          },
        };
      }
      
      if (error instanceof RouterValidationError) {
        return {
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: error.message,
            details: error.details,
          },
          metadata: {
            agentId: request.agentId,
            duration,
            timestamp: new Date().toISOString(),
          },
        };
      }

      return {
        success: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: (error as Error).message,
        },
        metadata: {
          agentId: request.agentId,
          duration,
          timestamp: new Date().toISOString(),
        },
      };
    }
  }

  /**
   * Handle WebSocket streaming
   */
  async handleWebSocket(
    agentId: string,
    input: unknown,
    send: (message: WebSocketMessage) => void,
    headers?: Record<string, string>
  ): Promise<void> {
    try {
      // Authenticate
      const isAuthenticated = await this.authenticate({ agentId, input, headers });
      if (!isAuthenticated) {
        send({ type: 'error', error: 'Authentication failed' });
        return;
      }

      // Get agent
      const agent = this.agents.get(agentId);
      if (!agent) {
        send({ type: 'error', error: `Agent not found: ${agentId}` });
        return;
      }

      // Pre-request hook
      const modifiedInput = await this.hooks.emitPreRequest({
        agentId,
        input,
        headers,
      });

      const inputToUse = modifiedInput !== undefined ? modifiedInput : input;

      // Stream response
      for await (const chunk of agent.runAsyncStream(inputToUse as any)) {
        send({ type: 'chunk', agentId, data: chunk });
      }

      send({ type: 'complete', agentId });
    } catch (error) {
      send({ type: 'error', agentId, error: (error as Error).message });
    }
  }

  /**
   * Register pre-request hook
   */
  onPreRequest(handler: PreRequestHook): void {
    this.hooks.onPreRequest(handler);
  }

  /**
   * Register post-request hook
   */
  onPostRequest(handler: PostRequestHook): void {
    this.hooks.onPostRequest(handler);
  }

  /**
   * Get router configuration
   */
  getConfig(): RouterConfig {
    return { ...this.config };
  }
}

/**
 * Create a new router instance
 */
export function createRouter(config?: RouterConfig): AgentRouter {
  return new AgentRouter(config);
}
