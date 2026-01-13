import { v4 as uuidv4 } from 'uuid';
import {
  Agent,
  AgentConfig,
  AgentContext,
  AgentResult,
  ChatMessage,
  ChatResponse,
  ToolCall,
  MemoryConfig,
} from '../types/agent';
import { ToolSpec, ToolResult, Logger } from '../types/tool';
import { LLMProvider, ChatInput, ChatOutput } from '../types/llm';
import { ExecutionError, ValidationError, ErrorCodes } from '../types/error';

export interface AgentDependencies {
  llmProvider: LLMProvider;
  toolExecutor: (toolName: string, args: Record<string, unknown>, context: AgentContext) => Promise<ToolResult>;
  logger: Logger;
}

export interface MemoryStore {
  save(key: string, value: unknown): Promise<void>;
  get(key: string): Promise<unknown | null>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
  list(): Promise<string[]>;
}

export class InMemoryStore implements MemoryStore {
  private store: Map<string, unknown> = new Map();

  async save(key: string, value: unknown): Promise<void> {
    this.store.set(key, JSON.parse(JSON.stringify(value)));
  }

  async get(key: string): Promise<unknown | null> {
    const value = this.store.get(key);
    return value !== undefined ? JSON.parse(JSON.stringify(value)) : null;
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async clear(): Promise<void> {
    this.store.clear();
  }

  async list(): Promise<string[]> {
    return Array.from(this.store.keys());
  }
}

export class AIAgent implements Agent {
  readonly id: string;
  readonly name: string;
  readonly config: AgentConfig;

  private llmProvider: LLMProvider;
  private toolExecutor: AgentDependencies['toolExecutor'];
  private logger: Logger;
  private memory: MemoryStore;
  private conversationHistory: ChatMessage[] = [];

  constructor(
    config: AgentConfig,
    deps: AgentDependencies,
    memory?: MemoryStore
  ) {
    this.id = uuidv4();
    this.name = config.name;
    this.config = config;
    this.llmProvider = deps.llmProvider;
    this.toolExecutor = deps.toolExecutor;
    this.logger = deps.logger;
    this.memory = memory || new InMemoryStore();

    // Initialize with system prompt if provided
    if (config.systemPrompt) {
      this.conversationHistory.push({
        role: 'system',
        content: config.systemPrompt,
      });
    }
  }

  async execute(goal: string, context: AgentContext): Promise<AgentResult> {
    const maxIterations = this.config.maxIterations || 10;
    const toolCalls: ToolCall[] = [];
    let iterations = 0;

    this.logger.info(`Agent ${this.name} executing goal: ${goal}`, { agentId: this.id });

    // Add goal as user message
    const messages: ChatMessage[] = [
      ...this.conversationHistory,
      { role: 'user', content: goal },
    ];

    try {
      while (iterations < maxIterations) {
        iterations++;

        // Get available tools for this agent
        const availableTools = this.filterAllowedTools(context.availableTools);

        // Call LLM
        const chatInput: ChatInput = {
          messages,
          model: this.config.model,
          temperature: this.config.temperature,
          tools: availableTools,
          toolChoice: availableTools.length > 0 ? 'auto' : 'none',
        };

        const response = await this.llmProvider.chat(chatInput);

        // Add assistant response to messages
        messages.push(response.message);

        // Check if we need to execute tools
        if (response.finishReason === 'tool_calls' && response.message.toolCalls) {
          // Execute each tool call
          for (const toolCall of response.message.toolCalls) {
            toolCalls.push(toolCall);

            this.logger.debug(`Agent executing tool: ${toolCall.name}`, {
              agentId: this.id,
              toolCall,
            });

            try {
              const result = await this.toolExecutor(toolCall.name, toolCall.arguments, context);

              // Add tool result to messages
              messages.push({
                role: 'tool',
                content: JSON.stringify(result.data),
                toolCallId: toolCall.id,
              });
            } catch (error) {
              // Add error as tool result
              messages.push({
                role: 'tool',
                content: JSON.stringify({ error: (error as Error).message }),
                toolCallId: toolCall.id,
              });
            }
          }
        } else {
          // No more tool calls, we have a final response
          this.logger.info(`Agent ${this.name} completed goal`, {
            agentId: this.id,
            iterations,
            toolCallCount: toolCalls.length,
          });

          return {
            success: true,
            result: response.message.content,
            reasoning: this.extractReasoning(messages),
            toolCalls,
          };
        }
      }

      // Max iterations reached
      this.logger.warn(`Agent ${this.name} reached max iterations`, {
        agentId: this.id,
        maxIterations,
      });

      return {
        success: false,
        error: `Max iterations (${maxIterations}) reached without completing goal`,
        toolCalls,
      };

    } catch (error) {
      this.logger.error(`Agent ${this.name} execution failed`, error as Error);

      return {
        success: false,
        error: (error as Error).message,
        toolCalls,
      };
    }
  }

  async chat(messages: ChatMessage[], context: AgentContext): Promise<ChatResponse> {
    // Combine conversation history with new messages
    const allMessages = [...this.conversationHistory, ...messages];

    const availableTools = this.filterAllowedTools(context.availableTools);

    const chatInput: ChatInput = {
      messages: allMessages,
      model: this.config.model,
      temperature: this.config.temperature,
      tools: availableTools,
      toolChoice: availableTools.length > 0 ? 'auto' : 'none',
    };

    const response = await this.llmProvider.chat(chatInput);

    // Update conversation history
    this.conversationHistory.push(...messages);
    this.conversationHistory.push(response.message);

    return {
      message: response.message,
      usage: response.usage,
      finishReason: response.finishReason,
    };
  }

  async saveMemory(key: string, value: unknown): Promise<void> {
    await this.memory.save(key, value);
    this.logger.debug(`Agent ${this.name} saved memory: ${key}`, { agentId: this.id });
  }

  async getMemory(key: string): Promise<unknown> {
    return await this.memory.get(key);
  }

  async clearMemory(): Promise<void> {
    await this.memory.clear();
    this.conversationHistory = this.config.systemPrompt
      ? [{ role: 'system', content: this.config.systemPrompt }]
      : [];
    this.logger.debug(`Agent ${this.name} memory cleared`, { agentId: this.id });
  }

  getConversationHistory(): ChatMessage[] {
    return [...this.conversationHistory];
  }

  private filterAllowedTools(availableTools: ToolSpec[]): ToolSpec[] {
    if (this.config.allowedTools.length === 0) {
      return [];
    }

    // Check for wildcard
    if (this.config.allowedTools.includes('*')) {
      return availableTools;
    }

    return availableTools.filter(tool =>
      this.config.allowedTools.includes(tool.name)
    );
  }

  private extractReasoning(messages: ChatMessage[]): string {
    const assistantMessages = messages
      .filter(m => m.role === 'assistant')
      .map(m => m.content)
      .filter(Boolean);

    return assistantMessages.join('\n\n');
  }
}

export class AgentManager {
  private agents: Map<string, AIAgent> = new Map();
  private llmProviders: Map<string, LLMProvider> = new Map();
  private toolExecutor: AgentDependencies['toolExecutor'];
  private logger: Logger;

  constructor(
    toolExecutor: AgentDependencies['toolExecutor'],
    logger: Logger
  ) {
    this.toolExecutor = toolExecutor;
    this.logger = logger;
  }

  registerProvider(name: string, provider: LLMProvider): void {
    this.llmProviders.set(name, provider);
  }

  createAgent(config: AgentConfig, memory?: MemoryStore): AIAgent {
    const provider = this.llmProviders.get(config.llmProvider);
    if (!provider) {
      throw new ValidationError(
        `LLM provider not found: ${config.llmProvider}`,
        ErrorCodes.PROVIDER_NOT_FOUND
      );
    }

    const agent = new AIAgent(config, {
      llmProvider: provider,
      toolExecutor: this.toolExecutor,
      logger: this.logger,
    }, memory);

    this.agents.set(agent.id, agent);
    this.logger.info(`Agent created: ${agent.name}`, { agentId: agent.id });

    return agent;
  }

  getAgent(id: string): AIAgent | undefined {
    return this.agents.get(id);
  }

  listAgents(): AIAgent[] {
    return Array.from(this.agents.values());
  }

  async removeAgent(id: string): Promise<void> {
    const agent = this.agents.get(id);
    if (agent) {
      await agent.clearMemory();
      this.agents.delete(id);
      this.logger.info(`Agent removed: ${agent.name}`, { agentId: id });
    }
  }
}
