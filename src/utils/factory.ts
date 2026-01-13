import { IonixConfig } from '../types/config';
import { IonixRuntime as IIonixRuntime } from '../types/runtime';
import { IonixRuntime } from '../runtime/IonixRuntime';
import { Logger, MetricsCollector } from '../types/tool';
import { configValidator } from './ConfigValidator';
import { WorkflowManager } from '../workflow/WorkflowManager';
import { ToolManager } from '../tool/ToolManager';
import { AgentManager } from '../agent/AgentManager';
import { CredentialManager, InMemoryCredentialStore } from '../credential/CredentialManager';
import { StorageManager } from '../storage/StorageManager';

/**
 * Default configuration for Ionix runtime
 */
export const defaultConfig: IonixConfig = {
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
    outputs: [{ type: 'console', config: {} }],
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

export async function createRuntime(config?: Partial<IonixConfig>): Promise<IIonixRuntime> {
  // Load configuration from environment
  const envConfig = configValidator.loadFromEnvironment();
  
  // Merge configurations with proper validation
  const finalConfig = configValidator.mergeConfigs(envConfig, config || {});

  // Create core services
  const logger = createLogger(finalConfig.logging);
  const metrics = createMetrics(finalConfig.metrics);
  const storageManager = await createStorageManager(finalConfig.storage, logger);
  
  // Create managers
  const credentialManager = new CredentialManager({
    encryptionKey: 'default-encryption-key-change-in-production',
    store: new InMemoryCredentialStore(),
    logger
  });
  const toolManager = new ToolManager(logger, metrics);
  const workflowManager = new WorkflowManager(toolManager, logger, metrics);
  const agentManager = new AgentManager(toolManager, credentialManager, logger, metrics);

  return new IonixRuntime(
    finalConfig, 
    logger, 
    metrics,
    workflowManager,
    toolManager,
    agentManager,
    credentialManager
  );
}

function createLogger(config: any): Logger {
  const logLevel = config.level || 'info';
  const logFormat = config.format || 'json';
  
  const shouldLog = (level: string): boolean => {
    const levels = ['debug', 'info', 'warn', 'error'];
    const configLevelIndex = levels.indexOf(logLevel);
    const messageLevelIndex = levels.indexOf(level);
    return messageLevelIndex >= configLevelIndex;
  };

  const formatMessage = (level: string, message: string, meta?: Record<string, unknown>, error?: Error): string => {
    const timestamp = new Date().toISOString();
    
    if (logFormat === 'json') {
      return JSON.stringify({
        timestamp,
        level: level.toUpperCase(),
        message,
        ...(meta && Object.keys(meta).length > 0 && { meta }),
        ...(error && { 
          error: {
            name: error.name,
            message: error.message,
            stack: error.stack,
          }
        }),
      });
    } else {
      const metaStr = meta && Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
      const errorStr = error ? ` ${error.stack || error.message}` : '';
      return `${timestamp} [${level.toUpperCase()}] ${message}${metaStr}${errorStr}`;
    }
  };

  return {
    debug: (message: string, meta?: Record<string, unknown>) => {
      if (shouldLog('debug')) {
        console.log(formatMessage('debug', message, meta));
      }
    },
    info: (message: string, meta?: Record<string, unknown>) => {
      if (shouldLog('info')) {
        console.log(formatMessage('info', message, meta));
      }
    },
    warn: (message: string, meta?: Record<string, unknown>) => {
      if (shouldLog('warn')) {
        console.warn(formatMessage('warn', message, meta));
      }
    },
    error: (message: string, error?: Error, meta?: Record<string, unknown>) => {
      if (shouldLog('error')) {
        console.error(formatMessage('error', message, meta, error));
      }
    },
  };
}

function createMetrics(config: any): MetricsCollector {
  const enabled = config.enabled !== false;
  const provider = config.provider || 'prometheus';
  
  // In a real implementation, this would initialize the actual metrics provider
  // For now, we'll use console logging with proper formatting
  
  return {
    increment: (metric: string, tags?: Record<string, string>) => {
      if (enabled) {
        const tagsStr = tags ? Object.entries(tags).map(([k, v]) => `${k}=${v}`).join(',') : '';
        console.log(`[METRIC:${provider}] ${metric}{${tagsStr}} +1`);
      }
    },
    gauge: (metric: string, value: number, tags?: Record<string, string>) => {
      if (enabled) {
        const tagsStr = tags ? Object.entries(tags).map(([k, v]) => `${k}=${v}`).join(',') : '';
        console.log(`[METRIC:${provider}] ${metric}{${tagsStr}} = ${value}`);
      }
    },
    histogram: (metric: string, value: number, tags?: Record<string, string>) => {
      if (enabled) {
        const tagsStr = tags ? Object.entries(tags).map(([k, v]) => `${k}=${v}`).join(',') : '';
        console.log(`[METRIC:${provider}] ${metric}{${tagsStr}} histogram ${value}`);
      }
    },
    timing: (metric: string, duration: number, tags?: Record<string, string>) => {
      if (enabled) {
        const tagsStr = tags ? Object.entries(tags).map(([k, v]) => `${k}=${v}`).join(',') : '';
        console.log(`[METRIC:${provider}] ${metric}{${tagsStr}} timing ${duration}ms`);
      }
    },
  };
}

async function createStorageManager(config: any, logger: Logger): Promise<StorageManager> {
  const storageManager = new StorageManager(config, logger);
  await storageManager.initialize();
  return storageManager;
}

/**
 * Create a development runtime with sensible defaults
 */
export async function createDevelopmentRuntime(): Promise<IIonixRuntime> {
  return createRuntime({
    runtime: {
      environment: 'development',
      maxConcurrentWorkflows: 5,
      defaultTimeout: 10000,
      retryPolicy: {
        maxAttempts: 2,
        backoffStrategy: 'linear',
        baseDelay: 1000,
        maxDelay: 5000,
      },
      rateLimiting: {
        enabled: false,
        requestsPerSecond: 10,
        burstSize: 20,
      },
    },
    logging: {
      level: 'debug',
      format: 'text',
      outputs: [{ type: 'console', config: {} }],
    },
    metrics: {
      enabled: false,
      provider: 'prometheus',
      config: {},
    },
    security: {
      encryption: {
        algorithm: 'aes-256-gcm',
        keySize: 256,
      },
      authentication: {
        enabled: false,
        providers: ['jwt'],
      },
      authorization: {
        enabled: false,
        defaultRole: 'user',
      },
    },
    storage: {
      type: 'memory',
      config: {},
    },
  });
}

/**
 * Create a production runtime with security enabled
 */
export async function createProductionRuntime(config: Partial<IonixConfig>): Promise<IIonixRuntime> {
  // Validate required production settings
  if (!config.security?.authentication?.jwt?.secret || config.security.authentication.jwt.secret === 'change-me-in-production') {
    throw new Error('Production runtime requires a secure JWT secret');
  }

  return createRuntime({
    runtime: {
      environment: 'production',
      gracefulShutdown: true,
      maxConcurrentWorkflows: 20,
      defaultTimeout: 30000,
      retryPolicy: {
        maxAttempts: 3,
        backoffStrategy: 'exponential',
        baseDelay: 1000,
        maxDelay: 10000,
      },
      rateLimiting: {
        enabled: true,
        requestsPerSecond: 100,
        burstSize: 200,
      },
    },
    logging: {
      level: 'info',
      format: 'json',
      enableRequestLogging: true,
      outputs: [{ type: 'console', config: {} }],
    },
    metrics: {
      enabled: true,
      enableDefaultMetrics: true,
      provider: 'prometheus',
      config: {},
    },
    security: {
      encryption: {
        algorithm: 'aes-256-gcm',
        keySize: 256,
      },
      authentication: {
        enabled: true,
        providers: ['jwt'],
      },
      authorization: {
        enabled: true,
        defaultRole: 'user',
      },
    },
    storage: {
      type: 'memory',
      config: {},
    },
    ...config,
  });
}