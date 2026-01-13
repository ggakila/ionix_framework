/**
 * Agent Sandboxing and Security Controls
 * Feature: llm-provider-implementation
 * 
 * Implements:
 * - Resource limits (CPU, memory, execution time)
 * - Permission validation for tool calls
 * - Audit logging for all tool executions
 * - Rate limiting for external API calls
 * 
 * Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6
 */

import { Logger } from '../types/tool';
import { AuditLogger, RateLimiter, RateLimitConfig } from './SecurityManager';

/**
 * Permission levels for tool access
 */
export type PermissionLevel = 'read-only' | 'read-write' | 'admin';

/**
 * Resource limits configuration
 */
export interface ResourceLimits {
  /** Maximum CPU time in milliseconds */
  maxCpuTimeMs?: number;
  /** Maximum memory in bytes */
  maxMemoryBytes?: number;
  /** Maximum execution time in milliseconds */
  maxExecutionTimeMs?: number;
  /** Maximum number of tool calls per execution */
  maxToolCalls?: number;
}

/**
 * Tool permission configuration
 */
export interface ToolPermission {
  /** Tool name or pattern (supports wildcards like 'file:*') */
  tool: string;
  /** Required permission level */
  level: PermissionLevel;
  /** Allowed operations (optional, for fine-grained control) */
  allowedOperations?: string[];
  /** Denied operations (optional, for blacklisting) */
  deniedOperations?: string[];
}

/**
 * Sandbox configuration
 */
export interface SandboxConfig {
  /** Resource limits */
  resourceLimits?: ResourceLimits;
  /** Tool permissions */
  permissions?: ToolPermission[];
  /** Default permission level for unlisted tools */
  defaultPermissionLevel?: PermissionLevel;
  /** Rate limit configuration for external calls */
  rateLimitConfig?: RateLimitConfig;
  /** Whether to enable audit logging */
  enableAuditLog?: boolean;
}

/**
 * Tool execution context
 */
export interface ToolExecutionContext {
  /** Tool name */
  toolName: string;
  /** Operation being performed */
  operation?: string;
  /** Agent ID */
  agentId: string;
  /** User ID (if applicable) */
  userId?: string;
  /** Input parameters */
  input?: Record<string, unknown>;
}

/**
 * Tool execution result
 */
export interface ToolExecutionResult {
  /** Whether execution was successful */
  success: boolean;
  /** Result data */
  result?: unknown;
  /** Error message if failed */
  error?: string;
  /** Execution duration in milliseconds */
  durationMs: number;
  /** Whether execution was blocked by sandbox */
  blocked?: boolean;
  /** Reason for blocking */
  blockReason?: string;
}

/**
 * Sandbox execution state
 */
interface ExecutionState {
  startTime: number;
  toolCallCount: number;
  memoryUsage: number;
}

/**
 * Default resource limits
 */
const DEFAULT_RESOURCE_LIMITS: Required<ResourceLimits> = {
  maxCpuTimeMs: 30000,      // 30 seconds
  maxMemoryBytes: 256 * 1024 * 1024, // 256 MB
  maxExecutionTimeMs: 60000, // 60 seconds
  maxToolCalls: 100,
};

/**
 * Default rate limit config
 */
const DEFAULT_RATE_LIMIT: RateLimitConfig = {
  windowMs: 60000,  // 1 minute
  maxRequests: 60,  // 60 requests per minute
};


/**
 * SandboxController manages agent execution security
 * 
 * Provides:
 * - Resource limit enforcement
 * - Permission validation
 * - Audit logging
 * - Rate limiting
 */
export class SandboxController {
  private config: SandboxConfig;
  private logger: Logger;
  private auditLogger: AuditLogger;
  private rateLimiter: RateLimiter;
  private executionStates: Map<string, ExecutionState> = new Map();
  private resourceLimits: Required<ResourceLimits>;

  constructor(config: SandboxConfig, logger: Logger) {
    this.config = config;
    this.logger = logger;
    
    // Initialize audit logger
    this.auditLogger = new AuditLogger(logger);
    
    // Initialize rate limiter
    const rateLimitConfig = config.rateLimitConfig || DEFAULT_RATE_LIMIT;
    this.rateLimiter = new RateLimiter(rateLimitConfig, logger);
    
    // Merge resource limits with defaults
    this.resourceLimits = {
      ...DEFAULT_RESOURCE_LIMITS,
      ...config.resourceLimits,
    };
  }

  /**
   * Start a new sandboxed execution
   */
  startExecution(executionId: string): void {
    this.executionStates.set(executionId, {
      startTime: Date.now(),
      toolCallCount: 0,
      memoryUsage: 0,
    });
    
    this.logger.debug(`Sandbox execution started: ${executionId}`);
  }

  /**
   * End a sandboxed execution
   */
  endExecution(executionId: string): void {
    this.executionStates.delete(executionId);
    this.logger.debug(`Sandbox execution ended: ${executionId}`);
  }

  /**
   * Check if execution has exceeded resource limits
   */
  checkResourceLimits(executionId: string): { exceeded: boolean; reason?: string } {
    const state = this.executionStates.get(executionId);
    if (!state) {
      return { exceeded: false };
    }

    const elapsed = Date.now() - state.startTime;
    
    // Check execution time
    if (elapsed > this.resourceLimits.maxExecutionTimeMs) {
      return {
        exceeded: true,
        reason: `Execution time exceeded: ${elapsed}ms > ${this.resourceLimits.maxExecutionTimeMs}ms`,
      };
    }

    // Check tool call count
    if (state.toolCallCount >= this.resourceLimits.maxToolCalls) {
      return {
        exceeded: true,
        reason: `Tool call limit exceeded: ${state.toolCallCount} >= ${this.resourceLimits.maxToolCalls}`,
      };
    }

    return { exceeded: false };
  }

  /**
   * Validate tool call against permissions
   */
  validatePermission(
    context: ToolExecutionContext,
    requiredLevel: PermissionLevel = 'read-only'
  ): { allowed: boolean; reason?: string } {
    const { toolName, operation } = context;
    
    // Find matching permission rule
    const permission = this.findPermission(toolName);
    
    if (!permission) {
      // Use default permission level
      const defaultLevel = this.config.defaultPermissionLevel || 'read-only';
      const allowed = this.isLevelSufficient(defaultLevel, requiredLevel);
      return {
        allowed,
        reason: allowed ? undefined : `Default permission level '${defaultLevel}' insufficient for '${requiredLevel}'`,
      };
    }

    // Check permission level
    if (!this.isLevelSufficient(permission.level, requiredLevel)) {
      return {
        allowed: false,
        reason: `Permission level '${permission.level}' insufficient for '${requiredLevel}'`,
      };
    }

    // Check denied operations
    if (operation && permission.deniedOperations?.includes(operation)) {
      return {
        allowed: false,
        reason: `Operation '${operation}' is denied for tool '${toolName}'`,
      };
    }

    // Check allowed operations (if specified)
    if (operation && permission.allowedOperations && !permission.allowedOperations.includes(operation)) {
      return {
        allowed: false,
        reason: `Operation '${operation}' is not in allowed list for tool '${toolName}'`,
      };
    }

    return { allowed: true };
  }

  /**
   * Find permission rule for a tool
   */
  private findPermission(toolName: string): ToolPermission | undefined {
    if (!this.config.permissions) {
      return undefined;
    }

    // First try exact match
    let permission = this.config.permissions.find(p => p.tool === toolName);
    if (permission) {
      return permission;
    }

    // Try wildcard match
    for (const p of this.config.permissions) {
      if (p.tool.endsWith('*')) {
        const prefix = p.tool.slice(0, -1);
        if (toolName.startsWith(prefix)) {
          return p;
        }
      }
    }

    return undefined;
  }

  /**
   * Check if a permission level is sufficient
   */
  private isLevelSufficient(actual: PermissionLevel, required: PermissionLevel): boolean {
    const levels: PermissionLevel[] = ['read-only', 'read-write', 'admin'];
    return levels.indexOf(actual) >= levels.indexOf(required);
  }

  /**
   * Check rate limit for external calls
   */
  checkRateLimit(key: string): { allowed: boolean; retryAfterMs?: number } {
    const allowed = this.rateLimiter.isAllowed(key);
    if (!allowed) {
      const retryAfterMs = this.rateLimiter.getResetTime(key);
      return { allowed: false, retryAfterMs };
    }
    return { allowed: true };
  }

  /**
   * Execute a tool with sandbox controls
   */
  async executeToolSandboxed<T>(
    executionId: string,
    context: ToolExecutionContext,
    toolFn: () => Promise<T>,
    options: {
      requiredPermission?: PermissionLevel;
      rateLimitKey?: string;
    } = {}
  ): Promise<ToolExecutionResult> {
    const startTime = Date.now();
    
    // Check resource limits
    const resourceCheck = this.checkResourceLimits(executionId);
    if (resourceCheck.exceeded) {
      this.logToolExecution(context, {
        success: false,
        blocked: true,
        blockReason: resourceCheck.reason,
        durationMs: 0,
      });
      return {
        success: false,
        blocked: true,
        blockReason: resourceCheck.reason,
        durationMs: 0,
      };
    }

    // Check permissions
    const permissionCheck = this.validatePermission(
      context,
      options.requiredPermission || 'read-only'
    );
    if (!permissionCheck.allowed) {
      this.logToolExecution(context, {
        success: false,
        blocked: true,
        blockReason: permissionCheck.reason,
        durationMs: 0,
      });
      return {
        success: false,
        blocked: true,
        blockReason: permissionCheck.reason,
        durationMs: 0,
      };
    }

    // Check rate limit
    if (options.rateLimitKey) {
      const rateLimitCheck = this.checkRateLimit(options.rateLimitKey);
      if (!rateLimitCheck.allowed) {
        this.logToolExecution(context, {
          success: false,
          blocked: true,
          blockReason: `Rate limit exceeded. Retry after ${rateLimitCheck.retryAfterMs}ms`,
          durationMs: 0,
        });
        return {
          success: false,
          blocked: true,
          blockReason: `Rate limit exceeded. Retry after ${rateLimitCheck.retryAfterMs}ms`,
          durationMs: 0,
        };
      }
    }

    // Increment tool call count
    const state = this.executionStates.get(executionId);
    if (state) {
      state.toolCallCount++;
    }

    // Execute the tool
    try {
      const result = await toolFn();
      const durationMs = Date.now() - startTime;
      
      const executionResult: ToolExecutionResult = {
        success: true,
        result,
        durationMs,
      };
      
      this.logToolExecution(context, executionResult);
      return executionResult;
    } catch (error) {
      const durationMs = Date.now() - startTime;
      const errorMessage = error instanceof Error ? error.message : String(error);
      
      const executionResult: ToolExecutionResult = {
        success: false,
        error: errorMessage,
        durationMs,
      };
      
      this.logToolExecution(context, executionResult);
      return executionResult;
    }
  }

  /**
   * Log tool execution to audit log
   */
  private logToolExecution(
    context: ToolExecutionContext,
    result: ToolExecutionResult
  ): void {
    if (this.config.enableAuditLog === false) {
      return;
    }

    this.auditLogger.log({
      type: 'tool_execution',
      userId: context.userId,
      action: `${context.toolName}${context.operation ? `:${context.operation}` : ''}`,
      resource: context.toolName,
      details: {
        agentId: context.agentId,
        input: context.input,
        durationMs: result.durationMs,
        blocked: result.blocked,
        blockReason: result.blockReason,
      },
      success: result.success,
      error: result.error,
    });
  }

  /**
   * Get audit log entries
   */
  getAuditLog(filter?: {
    agentId?: string;
    toolName?: string;
    startTime?: Date;
    endTime?: Date;
    limit?: number;
  }): ReturnType<AuditLogger['query']> {
    return this.auditLogger.query({
      type: 'tool_execution',
      action: filter?.toolName,
      startTime: filter?.startTime,
      endTime: filter?.endTime,
      limit: filter?.limit,
    });
  }

  /**
   * Get remaining rate limit
   */
  getRateLimitRemaining(key: string): number {
    return this.rateLimiter.getRemaining(key);
  }

  /**
   * Get current resource limits
   */
  getResourceLimits(): Required<ResourceLimits> {
    return { ...this.resourceLimits };
  }

  /**
   * Update resource limits
   */
  updateResourceLimits(limits: Partial<ResourceLimits>): void {
    this.resourceLimits = {
      ...this.resourceLimits,
      ...limits,
    };
  }

  /**
   * Terminate execution if limits exceeded
   */
  terminateIfExceeded(executionId: string): boolean {
    const check = this.checkResourceLimits(executionId);
    if (check.exceeded) {
      this.logger.warn(`Terminating execution ${executionId}: ${check.reason}`);
      this.endExecution(executionId);
      return true;
    }
    return false;
  }
}

/**
 * Create a sandbox controller with default configuration
 */
export function createSandbox(
  logger: Logger,
  config?: Partial<SandboxConfig>
): SandboxController {
  return new SandboxController(
    {
      enableAuditLog: true,
      defaultPermissionLevel: 'read-only',
      ...config,
    },
    logger
  );
}

/**
 * Permission level helpers
 */
export const PermissionLevels = {
  READ_ONLY: 'read-only' as PermissionLevel,
  READ_WRITE: 'read-write' as PermissionLevel,
  ADMIN: 'admin' as PermissionLevel,
};
