/**
 * Configuration Validator
 * Validates Ionix configuration using JSON Schema
 */

import Ajv, { JSONSchemaType } from 'ajv';
import addFormats from 'ajv-formats';
import { 
  IonixConfig, 
  ConfigValidationError, 
  ENV_MAPPINGS 
} from '../types/config';

export class ConfigValidator {
  private ajv: Ajv;
  private schema: JSONSchemaType<IonixConfig>;

  constructor() {
    this.ajv = new Ajv({ allErrors: true, removeAdditional: true });
    addFormats(this.ajv);
    this.schema = this.createSchema();
  }

  /**
   * Validate configuration object
   */
  validate(config: unknown): IonixConfig {
    // Simple validation for now - in production, use full JSON schema
    if (!config || typeof config !== 'object') {
      throw new ConfigValidationError('Configuration must be an object', 'root', config);
    }

    const cfg = config as any;

    // Basic required field validation
    if (!cfg.runtime) {
      throw new ConfigValidationError('Runtime configuration is required', 'runtime', undefined);
    }

    if (!cfg.logging) {
      throw new ConfigValidationError('Logging configuration is required', 'logging', undefined);
    }

    if (!cfg.metrics) {
      throw new ConfigValidationError('Metrics configuration is required', 'metrics', undefined);
    }

    if (!cfg.security) {
      throw new ConfigValidationError('Security configuration is required', 'security', undefined);
    }

    if (!cfg.storage) {
      throw new ConfigValidationError('Storage configuration is required', 'storage', undefined);
    }

    return cfg as IonixConfig;
  }

  /**
   * Load configuration from environment variables
   */
  loadFromEnvironment(): Partial<IonixConfig> {
    const config: any = {};

    for (const [envVar, configPath] of Object.entries(ENV_MAPPINGS)) {
      const value = process.env[envVar];
      if (value !== undefined) {
        this.setNestedValue(config, configPath, this.parseEnvValue(value));
      }
    }

    return config;
  }

  /**
   * Merge configurations with precedence
   */
  mergeConfigs(...configs: Partial<IonixConfig>[]): IonixConfig {
    const merged = this.deepMerge({}, this.getDefaultConfig(), ...configs);
    return this.validate(merged);
  }

  /**
   * Get default configuration
   */
  private getDefaultConfig(): IonixConfig {
    return {
      runtime: {
        maxConcurrentWorkflows: 10,
        defaultTimeout: 30000,
        environment: 'development',
        gracefulShutdown: true,
        shutdownTimeout: 10000,
        retryPolicy: {
          maxAttempts: 3,
          backoffStrategy: 'exponential',
          baseDelay: 1000,
          maxDelay: 10000,
          jitter: 0.1,
        },
        rateLimiting: {
          enabled: true,
          requestsPerSecond: 100,
          burstSize: 200,
          strategy: 'token-bucket',
        },
      },
      logging: {
        level: 'info',
        format: 'json',
        enableRequestLogging: true,
        enablePerformanceLogging: false,
        outputs: [
          {
            type: 'console',
            config: {},
          },
        ],
      },
      metrics: {
        enabled: true,
        provider: 'prometheus',
        interval: 15000,
        enableDefaultMetrics: true,
        config: {},
      },
      security: {
        encryption: {
          algorithm: 'aes-256-gcm',
          keySize: 256,
          kdf: 'pbkdf2',
          saltSize: 32,
        },
        authentication: {
          enabled: true,
          providers: ['jwt', 'api-key'],
          jwt: {
            secret: 'change-me-in-production',
            expiresIn: '24h',
            algorithm: 'HS256',
          },
        },
        authorization: {
          enabled: true,
          defaultRole: 'user',
        },
        cors: {
          origin: false,
          methods: ['GET', 'POST', 'PUT', 'DELETE'],
          allowedHeaders: ['Content-Type', 'Authorization'],
          credentials: false,
        },
        headers: {
          frameOptions: 'DENY',
          contentTypeOptions: true,
          hsts: {
            maxAge: 31536000,
            includeSubDomains: true,
            preload: false,
          },
        },
      },
      storage: {
        type: 'memory',
        config: {},
        pool: {
          min: 2,
          max: 10,
          idleTimeoutMillis: 30000,
          connectionTimeoutMillis: 5000,
        },
        encryption: false,
      },
    };
  }

  /**
   * Create JSON schema for configuration validation
   */
  private createSchema(): any {
    // Simplified schema - in production, implement full JSON schema validation
    return {};
  }

  /**
   * Parse environment variable value
   */
  private parseEnvValue(value: string): unknown {
    // Try to parse as JSON first
    if (value.startsWith('{') || value.startsWith('[') || value === 'true' || value === 'false' || /^\d+$/.test(value)) {
      try {
        return JSON.parse(value);
      } catch {
        // Fall through to string parsing
      }
    }

    // Parse numbers
    if (/^\d+$/.test(value)) {
      return parseInt(value, 10);
    }

    if (/^\d+\.\d+$/.test(value)) {
      return parseFloat(value);
    }

    // Parse booleans
    if (value.toLowerCase() === 'true') return true;
    if (value.toLowerCase() === 'false') return false;

    // Return as string
    return value;
  }

  /**
   * Set nested object value using dot notation
   */
  private setNestedValue(obj: any, path: string, value: unknown): void {
    const keys = path.split('.');
    let current = obj;

    for (let i = 0; i < keys.length - 1; i++) {
      const key = keys[i];
      if (!(key in current) || typeof current[key] !== 'object') {
        current[key] = {};
      }
      current = current[key];
    }

    current[keys[keys.length - 1]] = value;
  }

  /**
   * Deep merge objects
   */
  private deepMerge(target: any, ...sources: any[]): any {
    if (!sources.length) return target;
    const source = sources.shift();

    if (this.isObject(target) && this.isObject(source)) {
      for (const key in source) {
        if (this.isObject(source[key])) {
          if (!target[key]) Object.assign(target, { [key]: {} });
          this.deepMerge(target[key], source[key]);
        } else {
          Object.assign(target, { [key]: source[key] });
        }
      }
    }

    return this.deepMerge(target, ...sources);
  }

  /**
   * Check if value is an object
   */
  private isObject(item: unknown): item is Record<string, unknown> {
    return item !== null && typeof item === 'object' && !Array.isArray(item);
  }
}

/**
 * Global configuration validator instance
 */
export const configValidator = new ConfigValidator();