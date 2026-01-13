import { ToolSpec, ToolContext, ToolResult } from './tool';

export interface Transport {
  name: string;
  initialize(config: TransportConfig): Promise<void>;
  execute(tool: string, input: unknown, context: ToolContext): Promise<ToolResult>;
  listTools(): Promise<ToolSpec[]>;
  healthCheck(): Promise<boolean>;
  shutdown(): Promise<void>;
}

export interface TransportConfig {
  type: 'local' | 'http' | 'stdio' | 'queue';
  config: Record<string, unknown>;
}

// Local Transport - in-process execution
export interface LocalTransportConfig extends TransportConfig {
  type: 'local';
  config: {
    modulePath: string;
    className?: string;
  };
}

// HTTP Transport - REST API calls
export interface HttpTransportConfig extends TransportConfig {
  type: 'http';
  config: {
    baseUrl: string;
    authentication?: AuthConfig;
    timeout?: number;
    retries?: number;
  };
}

// Stdio Transport - MCP-style subprocess
export interface StdioTransportConfig extends TransportConfig {
  type: 'stdio';
  config: {
    command: string;
    args?: string[];
    env?: Record<string, string>;
  };
}

// Queue Transport - async messaging
export interface QueueTransportConfig extends TransportConfig {
  type: 'queue';
  config: {
    queueUrl: string;
    requestQueue: string;
    responseQueue: string;
  };
}

export interface AuthConfig {
  type: 'bearer' | 'basic' | 'api_key' | 'oauth2';
  credentials: Record<string, string>;
}