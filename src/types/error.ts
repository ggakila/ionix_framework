export abstract class IonixError extends Error {
  abstract readonly code: string;
  abstract readonly category: ErrorCategory;
  readonly timestamp: Date = new Date();
  readonly traceId?: string;
  readonly context?: ErrorContext;

  constructor(message: string, traceId?: string, context?: ErrorContext) {
    super(message);
    this.name = this.constructor.name;
    this.traceId = traceId;
    this.context = context;
    Error.captureStackTrace(this, this.constructor);
  }

  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      category: this.category,
      message: this.message,
      timestamp: this.timestamp.toISOString(),
      traceId: this.traceId,
      context: this.context,
      stack: this.stack,
    };
  }
}

export type ErrorCategory = 'validation' | 'execution' | 'transport' | 'security' | 'configuration' | 'payment';

export class ValidationError extends IonixError {
  readonly category = 'validation' as const;
  readonly code: string;

  constructor(message: string, code: string = 'VALIDATION_ERROR', traceId?: string, context?: ErrorContext) {
    super(message, traceId, context);
    this.code = code;
  }
}

export class ExecutionError extends IonixError {
  readonly category = 'execution' as const;
  readonly code: string;
  readonly retryable: boolean;

  constructor(message: string, code: string = 'EXECUTION_ERROR', retryable: boolean = false, traceId?: string, context?: ErrorContext) {
    super(message, traceId, context);
    this.code = code;
    this.retryable = retryable;
  }
}

export class TransportError extends IonixError {
  readonly category = 'transport' as const;
  readonly code: string;
  readonly retryable: boolean;

  constructor(message: string, code: string = 'TRANSPORT_ERROR', retryable: boolean = true, traceId?: string, context?: ErrorContext) {
    super(message, traceId, context);
    this.code = code;
    this.retryable = retryable;
  }
}

export class SecurityError extends IonixError {
  readonly category = 'security' as const;
  readonly code: string;

  constructor(message: string, code: string = 'SECURITY_ERROR', traceId?: string, context?: ErrorContext) {
    super(message, traceId, context);
    this.code = code;
  }
}

export class ConfigurationError extends IonixError {
  readonly category = 'configuration' as const;
  readonly code: string;

  constructor(message: string, code: string = 'CONFIGURATION_ERROR', traceId?: string, context?: ErrorContext) {
    super(message, traceId, context);
    this.code = code;
  }
}

export class PaymentError extends IonixError {
  readonly category = 'payment' as const;
  readonly code: string;
  readonly retryable: boolean;
  readonly providerError?: unknown;

  constructor(message: string, code: string = 'PAYMENT_ERROR', retryable: boolean = false, providerError?: unknown, traceId?: string, context?: ErrorContext) {
    super(message, traceId, context);
    this.code = code;
    this.retryable = retryable;
    this.providerError = providerError;
  }
}

export interface ErrorContext {
  workflowId?: string;
  stepId?: string;
  executionId?: string;
  toolName?: string;
  transportType?: string;
  agentId?: string;
  paymentId?: string;
  metadata?: Record<string, unknown>;
}

export const ErrorCodes = {
  // Validation errors
  INVALID_INPUT: 'INVALID_INPUT',
  INVALID_SCHEMA: 'INVALID_SCHEMA',
  MISSING_REQUIRED_FIELD: 'MISSING_REQUIRED_FIELD',
  INVALID_FORMAT: 'INVALID_FORMAT',
  
  // Execution errors
  WORKFLOW_NOT_FOUND: 'WORKFLOW_NOT_FOUND',
  STEP_FAILED: 'STEP_FAILED',
  TIMEOUT: 'TIMEOUT',
  MAX_RETRIES_EXCEEDED: 'MAX_RETRIES_EXCEEDED',
  CIRCULAR_DEPENDENCY: 'CIRCULAR_DEPENDENCY',
  
  // Transport errors
  CONNECTION_FAILED: 'CONNECTION_FAILED',
  REQUEST_TIMEOUT: 'REQUEST_TIMEOUT',
  RESPONSE_ERROR: 'RESPONSE_ERROR',
  SERIALIZATION_ERROR: 'SERIALIZATION_ERROR',
  
  // Security errors
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  
  // OAuth2 errors
  OAUTH2_ERROR: 'OAUTH2_ERROR',
  INVALID_STATE: 'INVALID_STATE',
  STATE_EXPIRED: 'STATE_EXPIRED',
  NO_REFRESH_TOKEN: 'NO_REFRESH_TOKEN',
  TOKEN_REFRESH_FAILED: 'TOKEN_REFRESH_FAILED',
  
  // Configuration errors
  INVALID_CONFIG: 'INVALID_CONFIG',
  MISSING_CONFIG: 'MISSING_CONFIG',
  PROVIDER_NOT_FOUND: 'PROVIDER_NOT_FOUND',
  
  // Payment errors
  PAYMENT_FAILED: 'PAYMENT_FAILED',
  REFUND_FAILED: 'REFUND_FAILED',
  WEBHOOK_VALIDATION_FAILED: 'WEBHOOK_VALIDATION_FAILED',
  INSUFFICIENT_FUNDS: 'INSUFFICIENT_FUNDS',
} as const;

export class ErrorHandler {
  private static instance: ErrorHandler;
  private errorListeners: Array<(error: IonixError) => void> = [];

  static getInstance(): ErrorHandler {
    if (!ErrorHandler.instance) {
      ErrorHandler.instance = new ErrorHandler();
    }
    return ErrorHandler.instance;
  }

  onError(listener: (error: IonixError) => void): void {
    this.errorListeners.push(listener);
  }

  handle(error: Error, context?: ErrorContext): IonixError {
    let ionixError: IonixError;

    if (error instanceof IonixError) {
      ionixError = error;
    } else {
      // Wrap unknown errors
      ionixError = new ExecutionError(
        error.message,
        'UNKNOWN_ERROR',
        false,
        undefined,
        context
      );
    }

    // Notify listeners
    for (const listener of this.errorListeners) {
      try {
        listener(ionixError);
      } catch {
        // Ignore listener errors
      }
    }

    return ionixError;
  }

  isRetryable(error: Error): boolean {
    if (error instanceof ExecutionError || error instanceof TransportError || error instanceof PaymentError) {
      return error.retryable;
    }
    return false;
  }

  static validation(message: string, code?: string, context?: ErrorContext): ValidationError {
    return new ValidationError(message, code, undefined, context);
  }

  static execution(message: string, code?: string, retryable?: boolean, context?: ErrorContext): ExecutionError {
    return new ExecutionError(message, code, retryable, undefined, context);
  }

  static transport(message: string, code?: string, retryable?: boolean, context?: ErrorContext): TransportError {
    return new TransportError(message, code, retryable, undefined, context);
  }

  static security(message: string, code?: string, context?: ErrorContext): SecurityError {
    return new SecurityError(message, code, undefined, context);
  }

  static configuration(message: string, code?: string, context?: ErrorContext): ConfigurationError {
    return new ConfigurationError(message, code, undefined, context);
  }

  static payment(message: string, code?: string, retryable?: boolean, providerError?: unknown, context?: ErrorContext): PaymentError {
    return new PaymentError(message, code, retryable, providerError, undefined, context);
  }
}