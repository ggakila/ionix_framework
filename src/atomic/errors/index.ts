/**
 * Atomic Framework Error Classes
 * All errors include contextual information for debugging
 */

/**
 * Base error class for all atomic framework errors
 */
export abstract class AtomicError extends Error {
  abstract readonly code: string;
  readonly timestamp: Date;
  readonly context: Record<string, unknown>;

  constructor(message: string, context: Record<string, unknown> = {}) {
    super(message);
    this.name = this.constructor.name;
    this.timestamp = new Date();
    this.context = context;
    
    // Maintains proper stack trace for where error was thrown
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }

  /**
   * Get a JSON representation of the error
   */
  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      timestamp: this.timestamp.toISOString(),
      context: this.context,
      stack: this.stack,
    };
  }
}

/**
 * Schema validation error with field-level details
 */
export class SchemaValidationError extends AtomicError {
  readonly code = 'SCHEMA_VALIDATION_ERROR';
  readonly field?: string;
  readonly expected?: string;
  readonly received?: unknown;
  readonly zodErrors?: Array<{ path: string; message: string }>;

  constructor(
    message: string,
    options: {
      field?: string;
      expected?: string;
      received?: unknown;
      zodErrors?: Array<{ path: string; message: string }>;
      schemaName?: string;
    } = {}
  ) {
    super(message, {
      field: options.field,
      expected: options.expected,
      received: options.received,
      schemaName: options.schemaName,
      zodErrors: options.zodErrors,
    });
    this.field = options.field;
    this.expected = options.expected;
    this.received = options.received;
    this.zodErrors = options.zodErrors;
  }

  /**
   * Create from Zod error
   */
  static fromZodError(zodError: any, schemaName?: string): SchemaValidationError {
    const issues = zodError.issues || zodError.errors || [];
    const firstIssue = issues[0];
    
    return new SchemaValidationError(
      `Validation failed${schemaName ? ` for ${schemaName}` : ''}: ${zodError.message}`,
      {
        field: firstIssue?.path?.join('.'),
        expected: firstIssue?.expected,
        received: firstIssue?.received,
        schemaName,
        zodErrors: issues.map((i: any) => ({
          path: i.path?.join('.') || '',
          message: i.message,
        })),
      }
    );
  }
}

/**
 * Agent execution error with step information
 */
export class AgentExecutionError extends AtomicError {
  readonly code = 'AGENT_EXECUTION_ERROR';
  readonly agentId?: string;
  readonly agentName?: string;
  readonly input?: unknown;
  readonly step: 'validation' | 'prompt' | 'llm' | 'output' | 'unknown';
  readonly cause?: Error;

  constructor(
    message: string,
    options: {
      agentId?: string;
      agentName?: string;
      input?: unknown;
      step?: 'validation' | 'prompt' | 'llm' | 'output' | 'unknown';
      cause?: Error;
    } = {}
  ) {
    super(message, {
      agentId: options.agentId,
      agentName: options.agentName,
      input: options.input,
      step: options.step || 'unknown',
    });
    this.agentId = options.agentId;
    this.agentName = options.agentName;
    this.input = options.input;
    this.step = options.step || 'unknown';
    this.cause = options.cause;
    
    // Chain the cause
    if (options.cause) {
      this.stack = `${this.stack}\nCaused by: ${options.cause.stack}`;
    }
  }
}

/**
 * Tool execution error with tool context
 */
export class ToolExecutionError extends AtomicError {
  readonly code = 'TOOL_EXECUTION_ERROR';
  readonly toolName: string;
  readonly input?: unknown;
  readonly cause?: Error;

  constructor(
    message: string,
    options: {
      toolName: string;
      input?: unknown;
      cause?: Error;
    }
  ) {
    super(message, {
      toolName: options.toolName,
      input: options.input,
    });
    this.toolName = options.toolName;
    this.input = options.input;
    this.cause = options.cause;
    
    // Chain the cause
    if (options.cause) {
      this.stack = `${this.stack}\nCaused by: ${options.cause.stack}`;
    }
  }
}

/**
 * Pipeline execution error
 */
export class PipelineExecutionError extends AtomicError {
  readonly code = 'PIPELINE_EXECUTION_ERROR';
  readonly stepName?: string;
  readonly stepIndex?: number;
  readonly input?: unknown;
  readonly cause?: Error;

  constructor(
    message: string,
    options: {
      stepName?: string;
      stepIndex?: number;
      input?: unknown;
      cause?: Error;
    } = {}
  ) {
    super(message, {
      stepName: options.stepName,
      stepIndex: options.stepIndex,
      input: options.input,
    });
    this.stepName = options.stepName;
    this.stepIndex = options.stepIndex;
    this.input = options.input;
    this.cause = options.cause;
    
    if (options.cause) {
      this.stack = `${this.stack}\nCaused by: ${options.cause.stack}`;
    }
  }
}

/**
 * Context provider error
 */
export class ContextProviderError extends AtomicError {
  readonly code = 'CONTEXT_PROVIDER_ERROR';
  readonly providerName: string;
  readonly cause?: Error;

  constructor(
    message: string,
    options: {
      providerName: string;
      cause?: Error;
    }
  ) {
    super(message, {
      providerName: options.providerName,
    });
    this.providerName = options.providerName;
    this.cause = options.cause;
    
    if (options.cause) {
      this.stack = `${this.stack}\nCaused by: ${options.cause.stack}`;
    }
  }
}

/**
 * Configuration error
 */
export class ConfigurationError extends AtomicError {
  readonly code = 'CONFIGURATION_ERROR';
  readonly configKey?: string;
  readonly expectedType?: string;
  readonly receivedValue?: unknown;

  constructor(
    message: string,
    options: {
      configKey?: string;
      expectedType?: string;
      receivedValue?: unknown;
    } = {}
  ) {
    super(message, {
      configKey: options.configKey,
      expectedType: options.expectedType,
      receivedValue: options.receivedValue,
    });
    this.configKey = options.configKey;
    this.expectedType = options.expectedType;
    this.receivedValue = options.receivedValue;
  }
}

/**
 * Network/HTTP error for web tools
 */
export class NetworkError extends AtomicError {
  readonly code = 'NETWORK_ERROR';
  readonly url?: string;
  readonly statusCode?: number;
  readonly cause?: Error;

  constructor(
    message: string,
    options: {
      url?: string;
      statusCode?: number;
      cause?: Error;
    } = {}
  ) {
    super(message, {
      url: options.url,
      statusCode: options.statusCode,
    });
    this.url = options.url;
    this.statusCode = options.statusCode;
    this.cause = options.cause;
    
    if (options.cause) {
      this.stack = `${this.stack}\nCaused by: ${options.cause.stack}`;
    }
  }
}

/**
 * Type guard to check if an error is an AtomicError
 */
export function isAtomicError(error: unknown): error is AtomicError {
  return error instanceof AtomicError;
}

/**
 * Wrap any error in an appropriate AtomicError
 */
export function wrapError(error: unknown, context?: Record<string, unknown>): AtomicError {
  if (error instanceof AtomicError) {
    // If context is provided, merge it with existing context
    if (context) {
      Object.assign(error.context, context);
    }
    return error;
  }
  
  if (error instanceof Error) {
    return new AgentExecutionError(error.message, {
      cause: error,
      ...context,
    });
  }
  
  return new AgentExecutionError(String(error), context);
}
