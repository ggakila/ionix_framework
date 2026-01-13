/**
 * Base configuration for atomic tools
 */
export interface ToolConfig {
  [key: string]: unknown;
}

/**
 * MCP-compatible tool description
 */
export interface ToolDescription {
  /** Tool name (namespaced, e.g., 'web.search') */
  name: string;
  /** Human-readable description */
  description: string;
  /** JSON Schema for input */
  inputSchema: Record<string, unknown>;
  /** JSON Schema for output */
  outputSchema: Record<string, unknown>;
  /** Optional namespace */
  namespace?: string;
  /** Optional version */
  version?: string;
  /** Optional tags for categorization */
  tags?: string[];
}

/**
 * Error thrown when tool execution fails
 */
export class ToolExecutionError extends Error {
  readonly toolName: string;
  readonly input: unknown;
  readonly cause?: Error;

  constructor(
    message: string,
    toolName: string,
    input: unknown,
    cause?: Error
  ) {
    super(message);
    this.name = 'ToolExecutionError';
    this.toolName = toolName;
    this.input = input;
    this.cause = cause;
  }
}

/**
 * Result of tool execution with metadata
 */
export interface ToolExecutionResult<T> {
  success: boolean;
  data?: T;
  error?: string;
  executionTimeMs?: number;
  metadata?: Record<string, unknown>;
}
