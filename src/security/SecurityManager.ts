import * as crypto from 'crypto';
import { Logger } from '../types/tool';

export class InputValidator {
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  sanitizeString(input: string, options: {
    maxLength?: number;
    allowHtml?: boolean;
    allowNewlines?: boolean;
  } = {}): string {
    let sanitized = input;

    // Trim whitespace
    sanitized = sanitized.trim();

    // Limit length
    if (options.maxLength && sanitized.length > options.maxLength) {
      sanitized = sanitized.slice(0, options.maxLength);
    }

    // Remove HTML tags unless allowed
    if (!options.allowHtml) {
      sanitized = sanitized.replace(/<[^>]*>/g, '');
    }

    // Remove newlines unless allowed
    if (!options.allowNewlines) {
      sanitized = sanitized.replace(/[\r\n]/g, ' ');
    }

    // Remove null bytes
    sanitized = sanitized.replace(/\0/g, '');

    return sanitized;
  }

  isValidEmail(email: string): boolean {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }

  isValidUrl(url: string, options: {
    allowedProtocols?: string[];
    requireHttps?: boolean;
  } = {}): boolean {
    try {
      const parsed = new URL(url);
      
      if (options.requireHttps && parsed.protocol !== 'https:') {
        return false;
      }

      if (options.allowedProtocols && !options.allowedProtocols.includes(parsed.protocol)) {
        return false;
      }

      return true;
    } catch {
      return false;
    }
  }

  validateSchema(data: unknown, schema: Record<string, unknown>): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (typeof schema !== 'object' || schema === null) {
      return { valid: false, errors: ['Invalid schema'] };
    }

    // Basic type validation
    const schemaType = schema.type as string;
    if (schemaType) {
      const actualType = Array.isArray(data) ? 'array' : typeof data;
      if (actualType !== schemaType) {
        errors.push(`Expected type ${schemaType}, got ${actualType}`);
      }
    }

    // Required fields
    if (schema.required && Array.isArray(schema.required) && typeof data === 'object' && data !== null) {
      for (const field of schema.required) {
        if (!(field in data)) {
          errors.push(`Missing required field: ${field}`);
        }
      }
    }

    return { valid: errors.length === 0, errors };
  }

  escapeSql(input: string): string {
    return input
      .replace(/'/g, "''")
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"');
  }

  escapeShell(input: string): string {
    return input.replace(/[;&|`$(){}[\]<>\\!#*?~^'"]/g, '\\$&');
  }
}

export interface Role {
  name: string;
  permissions: string[];
  inherits?: string[];
}

export interface User {
  id: string;
  roles: string[];
  metadata?: Record<string, unknown>;
}

export class RBACManager {
  private roles: Map<string, Role> = new Map();
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  defineRole(role: Role): void {
    this.roles.set(role.name, role);
    this.logger.debug(`Role defined: ${role.name}`, { permissions: role.permissions });
  }

  getRolePermissions(roleName: string, visited: Set<string> = new Set()): string[] {
    if (visited.has(roleName)) {
      return []; // Prevent circular inheritance
    }
    visited.add(roleName);

    const role = this.roles.get(roleName);
    if (!role) {
      return [];
    }

    const permissions = new Set(role.permissions);

    // Add inherited permissions
    if (role.inherits) {
      for (const inheritedRole of role.inherits) {
        const inheritedPermissions = this.getRolePermissions(inheritedRole, visited);
        for (const perm of inheritedPermissions) {
          permissions.add(perm);
        }
      }
    }

    return Array.from(permissions);
  }

  hasPermission(user: User, permission: string): boolean {
    for (const roleName of user.roles) {
      const permissions = this.getRolePermissions(roleName);
      if (permissions.includes(permission) || permissions.includes('*')) {
        return true;
      }

      // Check wildcard patterns
      for (const perm of permissions) {
        if (perm.endsWith('*')) {
          const prefix = perm.slice(0, -1);
          if (permission.startsWith(prefix)) {
            return true;
          }
        }
      }
    }

    return false;
  }

  getUserPermissions(user: User): string[] {
    const permissions = new Set<string>();

    for (const roleName of user.roles) {
      const rolePermissions = this.getRolePermissions(roleName);
      for (const perm of rolePermissions) {
        permissions.add(perm);
      }
    }

    return Array.from(permissions);
  }

  listRoles(): Role[] {
    return Array.from(this.roles.values());
  }
}

export interface AuditEvent {
  id: string;
  timestamp: Date;
  type: string;
  userId?: string;
  action: string;
  resource?: string;
  details?: Record<string, unknown>;
  ip?: string;
  userAgent?: string;
  success: boolean;
  error?: string;
}

export class AuditLogger {
  private events: AuditEvent[] = [];
  private logger: Logger;
  private maxEvents: number;

  constructor(logger: Logger, maxEvents = 10000) {
    this.logger = logger;
    this.maxEvents = maxEvents;
  }

  log(event: Omit<AuditEvent, 'id' | 'timestamp'>): void {
    const auditEvent: AuditEvent = {
      ...event,
      id: crypto.randomUUID(),
      timestamp: new Date(),
    };

    this.events.push(auditEvent);

    // Trim old events
    if (this.events.length > this.maxEvents) {
      this.events = this.events.slice(-this.maxEvents);
    }

    // Log to main logger
    const level = event.success ? 'info' : 'warn';
    this.logger[level](`Audit: ${event.action}`, {
      type: event.type,
      userId: event.userId,
      resource: event.resource,
      success: event.success,
    });
  }

  query(filter: {
    type?: string;
    userId?: string;
    action?: string;
    startTime?: Date;
    endTime?: Date;
    success?: boolean;
    limit?: number;
  }): AuditEvent[] {
    let results = this.events;

    if (filter.type) {
      results = results.filter(e => e.type === filter.type);
    }

    if (filter.userId) {
      results = results.filter(e => e.userId === filter.userId);
    }

    if (filter.action) {
      results = results.filter(e => e.action === filter.action);
    }

    if (filter.startTime) {
      results = results.filter(e => e.timestamp >= filter.startTime!);
    }

    if (filter.endTime) {
      results = results.filter(e => e.timestamp <= filter.endTime!);
    }

    if (filter.success !== undefined) {
      results = results.filter(e => e.success === filter.success);
    }

    if (filter.limit) {
      results = results.slice(-filter.limit);
    }

    return results;
  }

  getRecent(count = 100): AuditEvent[] {
    return this.events.slice(-count);
  }

  clear(): void {
    this.events = [];
  }
}

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
}

export class RateLimiter {
  private requests: Map<string, number[]> = new Map();
  private config: RateLimitConfig;
  private logger: Logger;

  constructor(config: RateLimitConfig, logger: Logger) {
    this.config = config;
    this.logger = logger;
  }

  isAllowed(key: string): boolean {
    const now = Date.now();
    const windowStart = now - this.config.windowMs;

    // Get existing requests for this key
    let timestamps = this.requests.get(key) || [];

    // Filter to only requests within the window
    timestamps = timestamps.filter(t => t > windowStart);

    // Check if under limit
    if (timestamps.length >= this.config.maxRequests) {
      this.logger.debug(`Rate limit exceeded for ${key}`, {
        requests: timestamps.length,
        limit: this.config.maxRequests,
      });
      return false;
    }

    // Add current request
    timestamps.push(now);
    this.requests.set(key, timestamps);

    return true;
  }

  getRemaining(key: string): number {
    const now = Date.now();
    const windowStart = now - this.config.windowMs;
    const timestamps = this.requests.get(key) || [];
    const validRequests = timestamps.filter(t => t > windowStart);
    return Math.max(0, this.config.maxRequests - validRequests.length);
  }

  getResetTime(key: string): number {
    const timestamps = this.requests.get(key) || [];
    if (timestamps.length === 0) {
      return 0;
    }
    const oldestInWindow = Math.min(...timestamps);
    return Math.max(0, oldestInWindow + this.config.windowMs - Date.now());
  }

  reset(key: string): void {
    this.requests.delete(key);
  }

  clear(): void {
    this.requests.clear();
  }
}

export interface CircuitBreakerConfig {
  failureThreshold: number;
  resetTimeout: number;
  halfOpenRequests: number;
}

export type CircuitState = 'closed' | 'open' | 'half-open';

export class CircuitBreaker {
  private state: CircuitState = 'closed';
  private failures = 0;
  private successes = 0;
  private lastFailureTime?: Date;
  private config: CircuitBreakerConfig;
  private logger: Logger;

  constructor(config: CircuitBreakerConfig, logger: Logger) {
    this.config = config;
    this.logger = logger;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    if (this.state === 'open') {
      // Check if we should transition to half-open
      if (this.lastFailureTime && 
          Date.now() - this.lastFailureTime.getTime() > this.config.resetTimeout) {
        this.state = 'half-open';
        this.successes = 0;
        this.logger.info('Circuit breaker transitioning to half-open');
      } else {
        throw new Error('Circuit breaker is open');
      }
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  private onSuccess(): void {
    this.failures = 0;

    if (this.state === 'half-open') {
      this.successes++;
      if (this.successes >= this.config.halfOpenRequests) {
        this.state = 'closed';
        this.logger.info('Circuit breaker closed');
      }
    }
  }

  private onFailure(): void {
    this.failures++;
    this.lastFailureTime = new Date();

    if (this.state === 'half-open') {
      this.state = 'open';
      this.logger.warn('Circuit breaker opened (half-open failure)');
    } else if (this.failures >= this.config.failureThreshold) {
      this.state = 'open';
      this.logger.warn('Circuit breaker opened', { failures: this.failures });
    }
  }

  getState(): CircuitState {
    return this.state;
  }

  reset(): void {
    this.state = 'closed';
    this.failures = 0;
    this.successes = 0;
    this.lastFailureTime = undefined;
  }
}

export interface HealthCheck {
  name: string;
  check: () => Promise<boolean>;
  critical?: boolean;
}

export interface HealthStatus {
  healthy: boolean;
  checks: Record<string, { healthy: boolean; latency: number; error?: string }>;
  timestamp: Date;
}

export class HealthCheckManager {
  private checks: Map<string, HealthCheck> = new Map();
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  register(check: HealthCheck): void {
    this.checks.set(check.name, check);
  }

  unregister(name: string): void {
    this.checks.delete(name);
  }

  async check(): Promise<HealthStatus> {
    const results: HealthStatus['checks'] = {};
    let allHealthy = true;

    for (const [name, check] of this.checks) {
      const start = Date.now();
      try {
        const healthy = await check.check();
        results[name] = {
          healthy,
          latency: Date.now() - start,
        };

        if (!healthy && check.critical) {
          allHealthy = false;
        }
      } catch (error) {
        results[name] = {
          healthy: false,
          latency: Date.now() - start,
          error: (error as Error).message,
        };

        if (check.critical) {
          allHealthy = false;
        }
      }
    }

    const status: HealthStatus = {
      healthy: allHealthy,
      checks: results,
      timestamp: new Date(),
    };

    this.logger.debug('Health check completed', { healthy: allHealthy });

    return status;
  }

  async isReady(): Promise<boolean> {
    const status = await this.check();
    return status.healthy;
  }

  isAlive(): boolean {
    return true;
  }
}
