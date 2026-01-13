/**
 * Agent Manager
 * Manages AI agent lifecycle, execution, and memory
 */

import { EventEmitter } from 'events';
import { v4 as uuidv4 } from 'uuid';
import { Agent, AgentConfig, AgentContext, AgentResult, ChatMessage, ChatResponse } from '../types/agent';
import { Logger, MetricsCollector } from '../types/tool';
import { ValidationError, ExecutionError } from '../types/error';
import { ToolManager } from '../tool/ToolManager';
import { CredentialManager } from '../credential/CredentialManager';

export interface AgentInstance extends Agent {
  createdAt: Date;
  lastUsed?: Date;
  executionCount: number;
  memorySize: number;
}

export interface AgentExecutionContext {
  sessionId?: string;
  userId?: string;
  metadata: Record<string, unknown>;
  traceId: string;
}

export interface AgentExecutionResult {
  success: boolean;
  result: unknown;
  duration: number;
  toolsUsed: string[];
  memoryUpdates: number;
  error?: string;
}

export class AgentManager extends EventEmitter {
  private agents = new Map<string, AgentInstance>();
  private agentMemories = new Map<string, Map<string, unknown>>();
  private toolManager: ToolManager;
  private credentialManager: CredentialManager;
  private logger: Logger;
  private metrics: MetricsCollector;

  constructor(
    toolManager: ToolManager,
    credentialManager: CredentialManager,
    logger: Logger,
    metrics: MetricsCollector
  ) {
    super();
    this.toolManager = toolManager;
    this.credentialManager = credentialManager;
    this.logger = logger;
    this.metrics = metrics;
  }

  /**
   * Create a new agent instance
   */
  async createAgent(config: AgentConfig): Promise<Agent> {
    try {
      // Validate agent configuration
      this.validateAgentConfig(config);

      // Check if agent name is unique
      const existingAgent = Array.from(this.agents.values())
        .find(agent => agent.name === config.name);
      
      if (existingAgent) {
        throw new ValidationError(`Agent with name '${config.name}' already exists`);
      }

      // Validate allowed tools exist
      for (const toolName of config.allowedTools) {
        const tool = this.toolManager.getTool(toolName);
        if (!tool) {
          throw new ValidationError(`Tool not found: ${toolName}`);
        }
      }

      // Create agent instance
      const agentId = uuidv4();
      const agent = await this.createAgentInstance(agentId, config);

      // Initialize agent memory
      this.agentMemories.set(agentId, new Map());

      // Store agent
      this.agents.set(agentId, agent);

      this.logger.info('Agent created successfully', {
        agentId,
        name: config.name,
        llmProvider: config.llmProvider,
        model: config.model,
        allowedToolsCount: config.allowedTools.length
      });

      this.metrics.increment('agents.created', {
        llm_provider: config.llmProvider,
        model: config.model
      });

      this.emit('agent:created', agent);

      return agent;

    } catch (error) {
      this.logger.error('Failed to create agent', error as Error, {
        agentName: config.name
      });
      this.metrics.increment('agents.creation_failures', {
        error_type: (error as Error).name
      });
      throw error;
    }
  }

  /**
   * Get agent by ID
   */
  getAgent(agentId: string): Agent | undefined {
    return this.agents.get(agentId);
  }

  /**
   * List all agents
   */
  listAgents(): Agent[] {
    return Array.from(this.agents.values());
  }

  /**
   * Delete an agent
   */
  async deleteAgent(agentId: string): Promise<boolean> {
    const agent = this.agents.get(agentId);
    if (!agent) {
      return false;
    }

    try {
      // Clear agent memory
      this.agentMemories.delete(agentId);

      // Remove agent
      this.agents.delete(agentId);

      this.logger.info('Agent deleted', { agentId, agentName: agent.name });
      this.metrics.increment('agents.deleted');
      this.emit('agent:deleted', agentId);

      return true;
    } catch (error) {
      this.logger.error('Failed to delete agent', error as Error, { agentId });
      return false;
    }
  }

  /**
   * Execute agent with a goal
   */
  async executeAgent(
    agentId: string,
    goal: string,
    context?: Partial<AgentExecutionContext>
  ): Promise<AgentExecutionResult> {
    const agent = this.agents.get(agentId);
    if (!agent) {
      throw new ValidationError(`Agent not found: ${agentId}`);
    }

    const startTime = Date.now();
    const executionContext: AgentExecutionContext = {
      metadata: {},
      traceId: uuidv4(),
      ...context,
    };

    // Convert to AgentContext for the agent interface
    const agentContext: AgentContext = {
      executionId: executionContext.traceId,
      workflowId: executionContext.sessionId || 'direct',
      stepId: 'execute',
      availableTools: agent.config.allowedTools.map(name => this.toolManager.getTool(name)).filter(Boolean) as any[],
      credentials: {},
      logger: this.logger,
    };

    try {
      this.logger.info('Starting agent execution', {
        agentId,
        agentName: agent.name,
        goal: goal.substring(0, 100),
        traceId: executionContext.traceId
      });

      // Execute agent
      const result = await agent.execute(goal, agentContext);

      // Update agent statistics
      agent.lastUsed = new Date();
      agent.executionCount++;

      const duration = Date.now() - startTime;

      this.logger.info('Agent execution completed', {
        agentId,
        duration,
        success: result.success,
        traceId: executionContext.traceId
      });

      this.metrics.increment('agents.executions', {
        agent_id: agentId,
        success: result.success.toString()
      });
      this.metrics.timing('agents.execution_duration', duration, {
        agent_id: agentId
      });

      const executionResult: AgentExecutionResult = {
        success: result.success,
        result: result.result,
        duration,
        toolsUsed: [], // TODO: Track tools used during execution
        memoryUpdates: 0, // TODO: Track memory updates
      };

      this.emit('agent:executed', { agentId, result: executionResult });

      return executionResult;

    } catch (error) {
      const duration = Date.now() - startTime;

      this.logger.error('Agent execution failed', error as Error, {
        agentId,
        duration,
        traceId: executionContext.traceId
      });

      this.metrics.increment('agents.execution_failures', {
        agent_id: agentId,
        error_type: (error as Error).name
      });

      const executionResult: AgentExecutionResult = {
        success: false,
        result: null,
        duration,
        toolsUsed: [],
        memoryUpdates: 0,
        error: (error as Error).message,
      };

      this.emit('agent:execution_failed', { agentId, error, result: executionResult });

      return executionResult;
    }
  }

  /**
   * Chat with an agent
   */
  async chatWithAgent(
    agentId: string,
    messages: ChatMessage[],
    context?: Partial<AgentExecutionContext>
  ): Promise<ChatResponse> {
    const agent = this.agents.get(agentId);
    if (!agent) {
      throw new ValidationError(`Agent not found: ${agentId}`);
    }

    const startTime = Date.now();
    const executionContext: AgentExecutionContext = {
      metadata: {},
      traceId: uuidv4(),
      ...context,
    };

    // Convert to AgentContext for the agent interface
    const agentContext: AgentContext = {
      executionId: executionContext.traceId,
      workflowId: executionContext.sessionId || 'chat',
      stepId: 'chat',
      availableTools: agent.config.allowedTools.map(name => this.toolManager.getTool(name)).filter(Boolean) as any[],
      credentials: {},
      logger: this.logger,
    };

    try {
      this.logger.debug('Starting agent chat', {
        agentId,
        messageCount: messages.length,
        traceId: executionContext.traceId
      });

      // Execute chat
      const response = await agent.chat(messages, agentContext);

      // Update agent statistics
      agent.lastUsed = new Date();
      agent.executionCount++;

      const duration = Date.now() - startTime;

      this.logger.debug('Agent chat completed', {
        agentId,
        duration,
        finishReason: response.finishReason,
        traceId: executionContext.traceId
      });

      this.metrics.increment('agents.chat_messages', {
        agent_id: agentId,
        finish_reason: response.finishReason
      });
      this.metrics.timing('agents.chat_duration', duration, {
        agent_id: agentId
      });

      if (response.usage) {
        this.metrics.gauge('agents.token_usage', response.usage.totalTokens, {
          agent_id: agentId,
          type: 'total'
        });
      }

      this.emit('agent:chat', { agentId, response, duration });

      return response;

    } catch (error) {
      const duration = Date.now() - startTime;

      this.logger.error('Agent chat failed', error as Error, {
        agentId,
        duration,
        traceId: executionContext.traceId
      });

      this.metrics.increment('agents.chat_failures', {
        agent_id: agentId,
        error_type: (error as Error).name
      });

      this.emit('agent:chat_failed', { agentId, error });

      throw new ExecutionError(`Agent chat failed: ${(error as Error).message}`);
    }
  }

  /**
   * Get agent statistics
   */
  getAgentStats(agentId: string): {
    executionCount: number;
    lastUsed?: Date;
    memorySize: number;
    createdAt: Date;
  } | undefined {
    const agent = this.agents.get(agentId);
    if (!agent) {
      return undefined;
    }

    return {
      executionCount: agent.executionCount,
      lastUsed: agent.lastUsed,
      memorySize: agent.memorySize,
      createdAt: agent.createdAt,
    };
  }

  /**
   * Get all agent statistics
   */
  getAllAgentStats(): Record<string, {
    executionCount: number;
    lastUsed?: Date;
    memorySize: number;
    createdAt: Date;
  }> {
    const stats: Record<string, any> = {};
    
    for (const [agentId, agent] of this.agents) {
      stats[agentId] = {
        executionCount: agent.executionCount,
        lastUsed: agent.lastUsed,
        memorySize: agent.memorySize,
        createdAt: agent.createdAt,
      };
    }

    return stats;
  }

  /**
   * Update agent configuration
   */
  async updateAgentConfig(agentId: string, updates: Partial<AgentConfig>): Promise<boolean> {
    const agent = this.agents.get(agentId);
    if (!agent) {
      return false;
    }

    try {
      // Validate updates
      const newConfig = { ...agent.config, ...updates };
      this.validateAgentConfig(newConfig);

      // Validate new allowed tools if updated
      if (updates.allowedTools) {
        for (const toolName of updates.allowedTools) {
          const tool = this.toolManager.getTool(toolName);
          if (!tool) {
            throw new ValidationError(`Tool not found: ${toolName}`);
          }
        }
      }

      // Update agent configuration
      agent.config = newConfig;

      this.logger.info('Agent configuration updated', {
        agentId,
        updates: Object.keys(updates)
      });

      this.metrics.increment('agents.config_updated', { agent_id: agentId });
      this.emit('agent:config_updated', { agentId, updates });

      return true;
    } catch (error) {
      this.logger.error('Failed to update agent configuration', error as Error, {
        agentId
      });
      return false;
    }
  }

  /**
   * Create agent instance
   */
  private async createAgentInstance(agentId: string, config: AgentConfig): Promise<AgentInstance> {
    const agentMemory = this.agentMemories.get(agentId) || new Map();

    const agent: AgentInstance = {
      id: agentId,
      name: config.name,
      config,
      createdAt: new Date(),
      executionCount: 0,
      memorySize: 0,

      async execute(goal: string, context: AgentContext): Promise<AgentResult> {
        // Mock implementation - in real version, this would integrate with LLM providers
        const result: AgentResult = {
          success: true,
          result: {
            goal,
            response: `Agent ${config.name} executed goal: ${goal}`,
            timestamp: new Date().toISOString(),
            llmProvider: config.llmProvider,
            model: config.model,
            context,
          },
        };

        return result;
      },

      async chat(messages: ChatMessage[], context: AgentContext): Promise<ChatResponse> {
        // Mock implementation - in real version, this would integrate with LLM providers
        const lastMessage = messages[messages.length - 1];
        
        const response: ChatResponse = {
          message: {
            role: 'assistant',
            content: `Hello! I'm ${config.name}. You said: "${lastMessage?.content}". How can I help you?`,
          },
          finishReason: 'stop',
          usage: {
            promptTokens: 50,
            completionTokens: 25,
            totalTokens: 75,
          },
        };

        return response;
      },

      async saveMemory(key: string, value: unknown): Promise<void> {
        agentMemory.set(key, value);
        agent.memorySize = agentMemory.size;
      },

      async getMemory(key: string): Promise<unknown> {
        return agentMemory.get(key) || null;
      },

      async clearMemory(): Promise<void> {
        agentMemory.clear();
        agent.memorySize = 0;
      },
    };

    return agent;
  }

  /**
   * Validate agent configuration
   */
  private validateAgentConfig(config: AgentConfig): void {
    if (!config.name || typeof config.name !== 'string') {
      throw new ValidationError('Agent must have a valid name');
    }

    if (!config.llmProvider || typeof config.llmProvider !== 'string') {
      throw new ValidationError('Agent must have a valid LLM provider');
    }

    if (!config.model || typeof config.model !== 'string') {
      throw new ValidationError('Agent must have a valid model');
    }

    if (!Array.isArray(config.allowedTools)) {
      throw new ValidationError('Agent allowedTools must be an array');
    }

    // Validate system prompt if provided
    if (config.systemPrompt && typeof config.systemPrompt !== 'string') {
      throw new ValidationError('Agent systemPrompt must be a string');
    }

    // Validate max iterations
    if (config.maxIterations !== undefined) {
      if (typeof config.maxIterations !== 'number' || config.maxIterations < 1) {
        throw new ValidationError('Agent maxIterations must be a positive number');
      }
    }

    // Validate temperature
    if (config.temperature !== undefined) {
      if (typeof config.temperature !== 'number' || config.temperature < 0 || config.temperature > 2) {
        throw new ValidationError('Agent temperature must be a number between 0 and 2');
      }
    }

    // Validate agent name format
    if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(config.name)) {
      throw new ValidationError('Agent name must start with a letter and contain only letters, numbers, underscores, and hyphens');
    }
  }
}