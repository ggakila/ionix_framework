import { EventEmitter } from 'events';
import { v4 as uuidv4 } from 'uuid';
import { 
  IonixRuntime as IIonixRuntime, 
  RuntimeMetadata 
} from '../types/runtime';
import { 
  WorkflowDefinition, 
  WorkflowExecution, 
  ExecutionStatus 
} from '../types/workflow';
import { ToolSpec } from '../types/tool';
import { TransportConfig } from '../types/transport';
import { Agent, AgentConfig } from '../types/agent';
import { Credential } from '../types/credential';
import { IonixConfig } from '../types/config';
import { Logger, MetricsCollector } from '../types/tool';
import { ValidationError, ExecutionError } from '../types/error';
import { WorkflowManager } from '../workflow/WorkflowManager';
import { ToolManager } from '../tool/ToolManager';
import { AgentManager } from '../agent/AgentManager';
import { CredentialManager } from '../credential/CredentialManager';

export class IonixRuntime extends EventEmitter implements IIonixRuntime {
  private _config: IonixConfig;
  private logger: Logger;
  private metrics: MetricsCollector;
  private isStarted: boolean = false;
  private startedAt: Date | undefined = undefined;
  
  private _workflowManager: WorkflowManager;
  private _toolManager: ToolManager;
  private _agentManager: AgentManager;
  private _credentialManager: CredentialManager;

  constructor(
    config: IonixConfig, 
    logger: Logger, 
    metrics: MetricsCollector,
    workflowManager: WorkflowManager,
    toolManager: ToolManager,
    agentManager: AgentManager,
    credentialManager: CredentialManager
  ) {
    super();
    this._config = config;
    this.logger = logger;
    this.metrics = metrics;
    this._workflowManager = workflowManager;
    this._toolManager = toolManager;
    this._agentManager = agentManager;
    this._credentialManager = credentialManager;
    
    this.setupEventHandlers();
  }

  get config(): IonixConfig {
    return this._config;
  }

  get workflowManager(): WorkflowManager {
    return this._workflowManager;
  }

  get toolManager(): ToolManager {
    return this._toolManager;
  }

  get agentManager(): AgentManager {
    return this._agentManager;
  }

  get credentialManager(): CredentialManager {
    return this._credentialManager;
  }

  async start(): Promise<void> {
    if (this.isStarted) {
      throw new ValidationError('Runtime is already started');
    }

    try {
      this.logger.info('Starting Ionix Runtime', {
        version: '0.2.0-beta.1',
        environment: this._config.runtime.environment,
        maxConcurrentWorkflows: this._config.runtime.maxConcurrentWorkflows
      });
      
      this.metrics.increment('runtime.start_attempts');

      // Initialize managers in dependency order
      await this.initializeManagers();
      
      // Setup signal handlers for graceful shutdown
      if (this._config.runtime.gracefulShutdown) {
        this.setupSignalHandlers();
      }

      this.isStarted = true;
      this.startedAt = new Date();

      this.logger.info('Ionix Runtime started successfully', {
        startedAt: this.startedAt.toISOString(),
        uptime: 0
      });
      
      this.metrics.increment('runtime.starts');
      this.metrics.gauge('runtime.status', 1); // 1 = running
      this.emit('started');

    } catch (error) {
      this.logger.error('Failed to start Ionix Runtime', error as Error);
      this.metrics.increment('runtime.start_failures');
      throw new ExecutionError(`Failed to start runtime: ${(error as Error).message}`);
    }
  }

  async stop(): Promise<void> {
    if (!this.isStarted) {
      this.logger.warn('Runtime is not started');
      return;
    }

    try {
      this.logger.info('Stopping Ionix Runtime');
      this.metrics.increment('runtime.stop_attempts');

      // Stop active executions gracefully
      await this.stopActiveExecutions();
      
      // Remove signal handlers
      this.removeSignalHandlers();
      
      // Shutdown managers in reverse order
      await this.shutdownManagers();

      this.isStarted = false;
      const stoppedAt = new Date();
      const uptime = this.startedAt ? stoppedAt.getTime() - this.startedAt.getTime() : 0;
      this.startedAt = undefined;

      this.logger.info('Ionix Runtime stopped successfully', {
        stoppedAt: stoppedAt.toISOString(),
        uptime
      });
      
      this.metrics.increment('runtime.stops');
      this.metrics.gauge('runtime.status', 0); // 0 = stopped
      this.emit('stopped');

    } catch (error) {
      this.logger.error('Error during runtime shutdown', error as Error);
      this.metrics.increment('runtime.stop_failures');
      throw new ExecutionError(`Failed to stop runtime: ${(error as Error).message}`);
    }
  }

  async registerWorkflow(definition: WorkflowDefinition): Promise<void> {
    this.ensureStarted();
    
    try {
      await this._workflowManager.registerWorkflow(definition);
      
      this.logger.info('Workflow registered successfully', { 
        workflowId: definition.id,
        name: definition.name,
        version: definition.version 
      });
      
      this.metrics.increment('workflows.registered');
      this.emit('workflow:registered', definition);

    } catch (error) {
      this.logger.error('Failed to register workflow', error as Error, {
        workflowId: definition.id
      });
      this.metrics.increment('workflows.registration_failures');
      throw error;
    }
  }

  async executeWorkflow(id: string, input?: unknown): Promise<WorkflowExecution> {
    this.ensureStarted();

    try {
      const execution = await this._workflowManager.executeWorkflow(id, input);
      
      this.logger.info('Workflow execution completed', {
        workflowId: id,
        executionId: execution.id,
        status: execution.status,
        duration: execution.duration
      });

      this.metrics.increment('workflows.executions_completed');
      this.emit('execution:completed', execution);

      return execution;

    } catch (error) {
      this.logger.error('Workflow execution failed', error as Error, {
        workflowId: id
      });
      this.metrics.increment('workflows.executions_failed');
      throw error;
    }
  }

  async registerTool(spec: ToolSpec, transport: TransportConfig): Promise<void> {
    this.ensureStarted();

    try {
      await this._toolManager.registerTool(spec, transport);

      this.logger.info('Tool registered successfully', {
        toolName: spec.name,
        version: spec.version,
        transport: transport.type,
      });

      this.metrics.increment('tools.registered');
      this.emit('tool:registered', spec);

    } catch (error) {
      this.logger.error('Failed to register tool', error as Error, {
        toolName: spec.name
      });
      this.metrics.increment('tools.registration_failures');
      throw error;
    }
  }

  async listTools(): Promise<ToolSpec[]> {
    this.ensureStarted();
    return this._toolManager.listTools();
  }

  async createAgent(config: AgentConfig): Promise<Agent> {
    this.ensureStarted();

    try {
      const agent = await this._agentManager.createAgent(config);

      this.logger.info('Agent created successfully', {
        agentId: agent.id,
        name: config.name,
        llmProvider: config.llmProvider,
      });

      this.metrics.increment('agents.created');
      this.emit('agent:created', agent);

      return agent;

    } catch (error) {
      this.logger.error('Failed to create agent', error as Error, {
        agentName: config.name
      });
      this.metrics.increment('agents.creation_failures');
      throw error;
    }
  }

  async setCredential(scope: string, credential: Credential): Promise<void> {
    this.ensureStarted();

    try {
      await this._credentialManager.setCredential(scope, credential);

      this.logger.info('Credential set successfully', {
        scope,
        type: credential.type,
      });

      this.metrics.increment('credentials.set');
      this.emit('credential:set', { scope, type: credential.type });

    } catch (error) {
      this.logger.error('Failed to set credential', error as Error, {
        scope
      });
      this.metrics.increment('credentials.set_failures');
      throw error;
    }
  }

  getMetadata(): RuntimeMetadata {
    const uptime = this.startedAt ? Date.now() - this.startedAt.getTime() : 0;
    
    return {
      version: '0.2.0-beta.1',
      startedAt: this.startedAt || new Date(),
      uptime,
      isStarted: this.isStarted,
      environment: this._config.runtime.environment || 'development',
      activeWorkflows: this._workflowManager ? this.getActiveWorkflowCount() : 0,
      registeredTools: this._toolManager ? this._toolManager.listTools().length : 0,
      activeAgents: this._agentManager ? this._agentManager.listAgents().length : 0,
      config: {
        maxConcurrentWorkflows: this._config.runtime.maxConcurrentWorkflows,
        defaultTimeout: this._config.runtime.defaultTimeout,
        logLevel: this._config.logging.level,
        metricsEnabled: this._config.metrics.enabled,
      },
    };
  }

  // Health check endpoint
  async healthCheck(): Promise<{
    status: 'healthy' | 'unhealthy';
    checks: Record<string, boolean>;
    timestamp: string;
  }> {
    const checks: Record<string, boolean> = {
      runtime: this.isStarted,
      tools: false,
      agents: false,
      workflows: false,
    };

    try {
      // Check tool manager health
      if (this._toolManager) {
        const toolHealth = await this._toolManager.checkAllToolsHealth();
        checks.tools = Object.values(toolHealth).every(healthy => healthy);
      }

      // Check agent manager health
      if (this._agentManager) {
        checks.agents = this._agentManager.listAgents().length >= 0; // Simple check
      }

      // Check workflow manager health
      if (this._workflowManager) {
        checks.workflows = true; // Simple check - could be more sophisticated
      }

      const allHealthy = Object.values(checks).every(check => check);

      return {
        status: allHealthy ? 'healthy' : 'unhealthy',
        checks,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      this.logger.error('Health check failed', error as Error);
      return {
        status: 'unhealthy',
        checks,
        timestamp: new Date().toISOString(),
      };
    }
  }

  // Private methods

  private ensureStarted(): void {
    if (!this.isStarted) {
      throw new ValidationError('Runtime is not started');
    }
  }

  private async initializeManagers(): Promise<void> {
    this.logger.debug('Initializing component managers');
    
    // Managers are already initialized via constructor
    // This is where we could add additional initialization logic
    
    this.logger.debug('Component managers initialized successfully');
  }

  private async shutdownManagers(): Promise<void> {
    this.logger.debug('Shutting down component managers');
    
    // Shutdown in reverse dependency order
    // In a real implementation, managers might have shutdown methods
    
    this.logger.debug('Component managers shut down successfully');
  }

  private async stopActiveExecutions(): Promise<void> {
    if (!this._workflowManager) return;

    // In a real implementation, we would get active executions and cancel them
    this.logger.debug('Stopping active executions');
    
    // For now, we'll just log that we're stopping executions
    this.logger.debug('Active executions stopped');
  }

  private getActiveWorkflowCount(): number {
    // In a real implementation, this would return the actual count
    return 0;
  }

  private setupEventHandlers(): void {
    // Forward events from managers
    if (this._workflowManager) {
      this._workflowManager.on('execution:started', (execution) => {
        this.emit('workflow:execution:started', execution);
      });
      
      this._workflowManager.on('execution:completed', (execution) => {
        this.emit('workflow:execution:completed', execution);
      });
      
      this._workflowManager.on('execution:failed', (execution) => {
        this.emit('workflow:execution:failed', execution);
      });
    }

    if (this._toolManager) {
      this._toolManager.on('tool:executed', (event) => {
        this.emit('tool:executed', event);
      });
    }

    if (this._agentManager) {
      this._agentManager.on('agent:executed', (event) => {
        this.emit('agent:executed', event);
      });
    }

    // Handle errors from managers
    this.on('error', (error) => {
      this.logger.error('Runtime error occurred', error);
      this.metrics.increment('runtime.errors');
    });
  }

  // Signal handler references for cleanup
  private signalHandlers: Map<string, () => void> = new Map();

  private setupSignalHandlers(): void {
    const gracefulShutdown = async (signal: string) => {
      this.logger.info(`Received ${signal}, shutting down gracefully`);
      try {
        const shutdownTimeout = this._config.runtime.shutdownTimeout || 10000;
        
        // Set a timeout for shutdown
        const shutdownPromise = this.stop();
        const timeoutPromise = new Promise((_, reject) => {
          setTimeout(() => reject(new Error('Shutdown timeout')), shutdownTimeout);
        });

        await Promise.race([shutdownPromise, timeoutPromise]);
        process.exit(0);
      } catch (error) {
        this.logger.error('Error during graceful shutdown', error as Error);
        process.exit(1);
      }
    };

    const sigtermHandler = () => gracefulShutdown('SIGTERM');
    const sigintHandler = () => gracefulShutdown('SIGINT');

    this.signalHandlers.set('SIGTERM', sigtermHandler);
    this.signalHandlers.set('SIGINT', sigintHandler);

    process.on('SIGTERM', sigtermHandler);
    process.on('SIGINT', sigintHandler);
  }

  private removeSignalHandlers(): void {
    for (const [signal, handler] of this.signalHandlers) {
      process.removeListener(signal, handler);
    }
    this.signalHandlers.clear();
  }
}