import { JSONSchema7 } from 'json-schema';

export interface ToolSpec {
  name: string;
  version: string;
  description?: string;
  inputSchema?: JSONSchema7;
  outputSchema?: JSONSchema7;
  metadata?: ToolMetadata;
}

export interface ToolMetadata {
  category: string;
  tags: string[];
  author?: string;
  documentation?: string;
  requirements?: string[];
}

export interface ToolContext {
  executionId: string;
  workflowId: string;
  stepId: string;
  credentials: Record<string, unknown>;
  logger: Logger;
  metrics: MetricsCollector;
}

export interface ToolExecutor {
  execute(input: unknown, context: ToolContext): Promise<ToolResult>;
}

export interface ToolResult {
  success: boolean;
  data?: unknown;
  error?: string;
  metadata?: Record<string, unknown>;
}

export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, error?: Error, meta?: Record<string, unknown>): void;
}

export interface MetricsCollector {
  increment(metric: string, tags?: Record<string, string>): void;
  gauge(metric: string, value: number, tags?: Record<string, string>): void;
  histogram(metric: string, value: number, tags?: Record<string, string>): void;
  timing(metric: string, duration: number, tags?: Record<string, string>): void;
}

export interface ToolRegistry {
  tools: Map<string, RegisteredTool>;
  
  register(spec: ToolSpec, transport: Transport): Promise<void>;
  unregister(name: string): Promise<void>;
  get(name: string): Promise<RegisteredTool | null>;
  list(): Promise<RegisteredTool[]>;
  search(query: ToolQuery): Promise<RegisteredTool[]>;
}

export interface RegisteredTool {
  spec: ToolSpec;
  transport: Transport;
  registeredAt: Date;
  lastUsed?: Date;
  usageCount: number;
  healthStatus: 'healthy' | 'unhealthy' | 'unknown';
}

export interface ToolQuery {
  category?: string;
  tags?: string[];
  name?: string;
  version?: string;
}

// Import Transport interface
import { Transport } from './transport';