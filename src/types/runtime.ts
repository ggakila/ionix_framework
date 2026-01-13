import { WorkflowDefinition, WorkflowExecution } from './workflow';
import { ToolSpec } from './tool';
import { TransportConfig } from './transport';
import { Agent, AgentConfig } from './agent';
import { Credential } from './credential';

export interface IonixRuntime {
  // Workflow management
  registerWorkflow(definition: WorkflowDefinition): Promise<void>;
  executeWorkflow(id: string, input?: unknown): Promise<WorkflowExecution>;
  
  // Tool management
  registerTool(spec: ToolSpec, transport: TransportConfig): Promise<void>;
  listTools(): Promise<ToolSpec[]>;
  
  // Agent management
  createAgent(config: AgentConfig): Promise<Agent>;
  
  // Credential management
  setCredential(scope: string, credential: Credential): Promise<void>;
  
  // Lifecycle
  start(): Promise<void>;
  stop(): Promise<void>;
}

export interface RuntimeMetadata {
  version: string;
  startedAt: Date;
  uptime: number;
  isStarted: boolean;
  environment: string;
  activeWorkflows: number;
  registeredTools: number;
  activeAgents: number;
  config: {
    maxConcurrentWorkflows: number;
    defaultTimeout: number;
    logLevel: string;
    metricsEnabled: boolean;
  };
}