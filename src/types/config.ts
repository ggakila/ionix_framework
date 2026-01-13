/**
 * Configuration Types and Schemas for Ionix Framework
 */

export interface IonixConfig {
  runtime: RuntimeConfig;
  logging: LoggingConfig;
  metrics: MetricsConfig;
  security: SecurityConfig;
  storage: StorageConfig;
  llm?: LLMConfig;
  integrations?: IntegrationsConfig;
}

export interface RuntimeConfig {
  /** Maximum number of concurrent workflows */
  maxConcurrentWorkflows: number;
  /** Default timeout for operations in milliseconds */
  defaultTimeout: number;
  /** Retry policy configuration */
  retryPolicy: RetryPolicyConfig;
  /** Rate limiting configuration */
  rateLimiting: RateLimitingConfig;
  /** Environment (development, staging, production) */
  environment?: 'development' | 'staging' | 'production';
  /** Enable graceful shutdown */
  gracefulShutdown?: boolean;
  /** Shutdown timeout in milliseconds */
  shutdownTimeout?: number;
}

export interface RetryPolicyConfig {
  /** Maximum number of retry attempts */
  maxAttempts: number;
  /** Backoff strategy */
  backoffStrategy: 'linear' | 'exponential' | 'fixed';
  /** Base delay in milliseconds */
  baseDelay: number;
  /** Maximum delay in milliseconds */
  maxDelay: number;
  /** Jitter factor (0-1) */
  jitter?: number;
}

export interface RateLimitingConfig {
  /** Enable rate limiting */
  enabled: boolean;
  /** Requests per second */
  requestsPerSecond: number;
  /** Burst size */
  burstSize: number;
  /** Rate limiting strategy */
  strategy?: 'token-bucket' | 'sliding-window' | 'fixed-window';
}

export interface LoggingConfig {
  /** Log level */
  level: 'debug' | 'info' | 'warn' | 'error';
  /** Log format */
  format: 'json' | 'text' | 'structured';
  /** Log outputs */
  outputs: LogOutput[];
  /** Enable request logging */
  enableRequestLogging?: boolean;
  /** Enable performance logging */
  enablePerformanceLogging?: boolean;
}

export interface LogOutput {
  /** Output type */
  type: 'console' | 'file' | 'http' | 'syslog';
  /** Output-specific configuration */
  config: Record<string, unknown>;
}

export interface MetricsConfig {
  /** Enable metrics collection */
  enabled: boolean;
  /** Metrics provider */
  provider: 'prometheus' | 'statsd' | 'datadog' | 'custom';
  /** Provider-specific configuration */
  config: Record<string, unknown>;
  /** Metrics collection interval in milliseconds */
  interval?: number;
  /** Enable default metrics */
  enableDefaultMetrics?: boolean;
}

export interface SecurityConfig {
  /** Encryption configuration */
  encryption: EncryptionConfig;
  /** Authentication configuration */
  authentication: AuthenticationConfig;
  /** Authorization configuration */
  authorization: AuthorizationConfig;
  /** CORS configuration */
  cors?: CorsConfig;
  /** Security headers */
  headers?: SecurityHeadersConfig;
}

export interface EncryptionConfig {
  /** Encryption algorithm */
  algorithm: 'aes-256-gcm' | 'aes-256-cbc' | 'chacha20-poly1305';
  /** Key size in bits */
  keySize: 128 | 192 | 256;
  /** Key derivation function */
  kdf?: 'pbkdf2' | 'scrypt' | 'argon2';
  /** Salt size in bytes */
  saltSize?: number;
}

export interface AuthenticationConfig {
  /** Enable authentication */
  enabled: boolean;
  /** Authentication providers */
  providers: ('local' | 'oauth2' | 'jwt' | 'api-key')[];
  /** JWT configuration */
  jwt?: JWTConfig;
  /** OAuth2 configuration */
  oauth2?: OAuth2Config;
  /** Session configuration */
  session?: SessionConfig;
}

export interface JWTConfig {
  /** JWT secret or public key */
  secret: string;
  /** Token expiration time */
  expiresIn: string;
  /** JWT algorithm */
  algorithm: 'HS256' | 'HS384' | 'HS512' | 'RS256' | 'RS384' | 'RS512';
  /** Issuer */
  issuer?: string;
  /** Audience */
  audience?: string;
}

export interface OAuth2Config {
  /** OAuth2 providers */
  providers: Record<string, OAuth2ProviderConfig>;
}

export interface OAuth2ProviderConfig {
  /** Client ID */
  clientId: string;
  /** Client secret */
  clientSecret: string;
  /** Authorization URL */
  authUrl: string;
  /** Token URL */
  tokenUrl: string;
  /** Scopes */
  scopes: string[];
  /** Redirect URI */
  redirectUri: string;
}

export interface SessionConfig {
  /** Session secret */
  secret: string;
  /** Session store type */
  store: 'memory' | 'redis' | 'database';
  /** Session configuration */
  config: Record<string, unknown>;
}

export interface AuthorizationConfig {
  /** Enable authorization */
  enabled: boolean;
  /** Default role */
  defaultRole: string;
  /** Role-based access control */
  rbac?: RBACConfig;
}

export interface RBACConfig {
  /** Roles definition */
  roles: Record<string, RoleConfig>;
  /** Permissions definition */
  permissions: Record<string, PermissionConfig>;
}

export interface RoleConfig {
  /** Role name */
  name: string;
  /** Role description */
  description?: string;
  /** Role permissions */
  permissions: string[];
  /** Inherit from other roles */
  inherits?: string[];
}

export interface PermissionConfig {
  /** Permission name */
  name: string;
  /** Permission description */
  description?: string;
  /** Resource pattern */
  resource: string;
  /** Actions allowed */
  actions: string[];
}

export interface CorsConfig {
  /** Allowed origins */
  origin: string | string[] | boolean;
  /** Allowed methods */
  methods?: string[];
  /** Allowed headers */
  allowedHeaders?: string[];
  /** Exposed headers */
  exposedHeaders?: string[];
  /** Allow credentials */
  credentials?: boolean;
  /** Preflight max age */
  maxAge?: number;
}

export interface SecurityHeadersConfig {
  /** Content Security Policy */
  contentSecurityPolicy?: string;
  /** X-Frame-Options */
  frameOptions?: 'DENY' | 'SAMEORIGIN' | string;
  /** X-Content-Type-Options */
  contentTypeOptions?: boolean;
  /** Strict-Transport-Security */
  hsts?: {
    maxAge: number;
    includeSubDomains?: boolean;
    preload?: boolean;
  };
}

export interface StorageConfig {
  /** Storage type */
  type: 'memory' | 'redis' | 'postgresql' | 'mongodb' | 'custom';
  /** Storage configuration */
  config: Record<string, unknown>;
  /** Connection pool settings */
  pool?: PoolConfig;
  /** Encryption at rest */
  encryption?: boolean;
}

export interface PoolConfig {
  /** Minimum connections */
  min: number;
  /** Maximum connections */
  max: number;
  /** Idle timeout in milliseconds */
  idleTimeoutMillis: number;
  /** Connection timeout in milliseconds */
  connectionTimeoutMillis: number;
}

export interface LLMConfig {
  /** Default LLM provider */
  defaultProvider: string;
  /** LLM providers configuration */
  providers: Record<string, LLMProviderConfig>;
  /** Default model parameters */
  defaultParams?: LLMModelParams;
}

export interface LLMProviderConfig {
  /** API key */
  apiKey: string;
  /** Base URL */
  baseUrl?: string;
  /** Organization ID */
  organizationId?: string;
  /** Rate limiting */
  rateLimit?: {
    requestsPerMinute: number;
    tokensPerMinute: number;
  };
  /** Timeout in milliseconds */
  timeout?: number;
}

export interface LLMModelParams {
  /** Temperature (0-2) */
  temperature?: number;
  /** Max tokens */
  maxTokens?: number;
  /** Top P */
  topP?: number;
  /** Frequency penalty */
  frequencyPenalty?: number;
  /** Presence penalty */
  presencePenalty?: number;
}

export interface IntegrationsConfig {
  /** HTTP integration */
  http?: HttpIntegrationConfig;
  /** Database integration */
  database?: DatabaseIntegrationConfig;
  /** Email integration */
  email?: EmailIntegrationConfig;
  /** Messaging integrations */
  messaging?: MessagingIntegrationConfig;
  /** Payment integrations */
  payments?: PaymentIntegrationConfig;
}

export interface HttpIntegrationConfig {
  /** Default timeout */
  timeout: number;
  /** Retry configuration */
  retry: {
    attempts: number;
    delay: number;
  };
  /** User agent */
  userAgent?: string;
}

export interface DatabaseIntegrationConfig {
  /** Default connection */
  default: string;
  /** Database connections */
  connections: Record<string, DatabaseConnectionConfig>;
}

export interface DatabaseConnectionConfig {
  /** Database type */
  type: 'postgresql' | 'mysql' | 'sqlite' | 'mongodb';
  /** Connection URL */
  url: string;
  /** Pool configuration */
  pool?: PoolConfig;
  /** SSL configuration */
  ssl?: boolean | Record<string, unknown>;
}

export interface EmailIntegrationConfig {
  /** Default provider */
  provider: 'smtp' | 'sendgrid' | 'mailgun' | 'ses';
  /** Provider configuration */
  config: Record<string, unknown>;
}

export interface MessagingIntegrationConfig {
  /** Slack configuration */
  slack?: {
    botToken: string;
    signingSecret: string;
  };
  /** WhatsApp configuration */
  whatsapp?: {
    accessToken: string;
    phoneNumberId: string;
    webhookVerifyToken: string;
  };
  /** Telegram configuration */
  telegram?: {
    botToken: string;
  };
}

export interface PaymentIntegrationConfig {
  /** Stripe configuration */
  stripe?: {
    secretKey: string;
    publishableKey: string;
    webhookSecret: string;
  };
  /** PayPal configuration */
  paypal?: {
    clientId: string;
    clientSecret: string;
    environment: 'sandbox' | 'production';
  };
  /** M-Pesa configuration */
  mpesa?: {
    consumerKey: string;
    consumerSecret: string;
    shortcode: string;
    passkey: string;
    environment: 'sandbox' | 'production';
  };
}

/**
 * Configuration validation errors
 */
export class ConfigValidationError extends Error {
  constructor(
    message: string,
    public readonly field: string,
    public readonly value: unknown
  ) {
    super(message);
    this.name = 'ConfigValidationError';
  }
}

/**
 * Environment variable mapping
 */
export const ENV_MAPPINGS = {
  // Runtime
  'IONIX_MAX_CONCURRENT_WORKFLOWS': 'runtime.maxConcurrentWorkflows',
  'IONIX_DEFAULT_TIMEOUT': 'runtime.defaultTimeout',
  'IONIX_ENVIRONMENT': 'runtime.environment',
  
  // Logging
  'IONIX_LOG_LEVEL': 'logging.level',
  'IONIX_LOG_FORMAT': 'logging.format',
  
  // Security
  'IONIX_JWT_SECRET': 'security.authentication.jwt.secret',
  'IONIX_ENCRYPTION_KEY': 'security.encryption.key',
  
  // Storage
  'IONIX_STORAGE_TYPE': 'storage.type',
  'DATABASE_URL': 'storage.config.url',
  'REDIS_URL': 'storage.config.url',
  
  // LLM Providers
  'OPENAI_API_KEY': 'llm.providers.openai.apiKey',
  'ANTHROPIC_API_KEY': 'llm.providers.anthropic.apiKey',
  'GEMINI_API_KEY': 'llm.providers.gemini.apiKey',
  
  // Integrations
  'SLACK_BOT_TOKEN': 'integrations.messaging.slack.botToken',
  'SLACK_SIGNING_SECRET': 'integrations.messaging.slack.signingSecret',
  'WHATSAPP_ACCESS_TOKEN': 'integrations.messaging.whatsapp.accessToken',
  'TELEGRAM_BOT_TOKEN': 'integrations.messaging.telegram.botToken',
  
  // Payments
  'STRIPE_SECRET_KEY': 'integrations.payments.stripe.secretKey',
  'PAYPAL_CLIENT_ID': 'integrations.payments.paypal.clientId',
  'MPESA_CONSUMER_KEY': 'integrations.payments.mpesa.consumerKey',
} as const;