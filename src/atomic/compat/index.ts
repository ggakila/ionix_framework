/**
 * Backward Compatibility Layer
 * 
 * Provides wrappers to use old AIAgent with the new atomic system
 * and vice versa. Includes deprecation warnings.
 */

import { AtomicAgent } from '../agent/AtomicAgent';
import { BasicChatInputSchema, BasicChatOutputSchema } from '../schema/ChatSchemas';
import { ChatHistory } from '../context/ChatHistory';
import { LLMClient, LLMChatParams, LLMChatResponse, LLMChatChunk } from '../agent/AgentConfig';

/**
 * Log a deprecation warning (only once per message)
 */
const warnedMessages = new Set<string>();
function deprecationWarning(message: string): void {
  if (!warnedMessages.has(message)) {
    warnedMessages.add(message);
    console.warn(`[DEPRECATION] ${message}`);
  }
}

/**
 * Adapter to use the old AIAgent interface with the new atomic system
 * 
 * @deprecated Use AtomicAgent directly instead
 */
export class LegacyAgentAdapter {
  private atomicAgent: AtomicAgent<BasicChatInputSchema, BasicChatOutputSchema>;

  constructor(config: {
    client: LLMClient;
    model: string;
    systemPrompt?: string;
    temperature?: number;
    maxTokens?: number;
  }) {
    deprecationWarning(
      'LegacyAgentAdapter is deprecated. Use AtomicAgent directly for better type safety and features.'
    );

    this.atomicAgent = new AtomicAgent({
      client: config.client,
      model: config.model,
      inputSchema: BasicChatInputSchema,
      outputSchema: BasicChatOutputSchema,
      modelApiParameters: {
        temperature: config.temperature,
        maxTokens: config.maxTokens,
      },
    });
  }

  /**
   * Send a message and get a response (legacy interface)
   */
  async chat(message: string): Promise<string> {
    const input = new BasicChatInputSchema({ chat_message: message });
    const output = await this.atomicAgent.runAsync(input);
    return output.chat_message;
  }

  /**
   * Reset conversation history
   */
  resetHistory(): void {
    this.atomicAgent.resetHistory();
  }

  /**
   * Get the underlying atomic agent
   */
  getAtomicAgent(): AtomicAgent<BasicChatInputSchema, BasicChatOutputSchema> {
    return this.atomicAgent;
  }
}

/**
 * Convert an old-style LLM provider to the new LLMClient interface
 * 
 * @deprecated Configure LLMClient directly instead
 */
export function createLLMClientFromProvider(provider: {
  chat(messages: Array<{ role: string; content: string }>, options?: any): Promise<string>;
  stream?(messages: Array<{ role: string; content: string }>, options?: any): AsyncIterable<string>;
}): LLMClient {
  deprecationWarning(
    'createLLMClientFromProvider is deprecated. Implement LLMClient interface directly.'
  );

  return {
    async chat(params: LLMChatParams): Promise<LLMChatResponse> {
      const response = await provider.chat(params.messages, {
        model: params.model,
        temperature: params.temperature,
        maxTokens: params.maxTokens,
      });
      
      return {
        content: response,
        finishReason: 'stop',
      };
    },

    async *chatStream(params: LLMChatParams): AsyncIterable<LLMChatChunk> {
      if (provider.stream) {
        for await (const chunk of provider.stream(params.messages, {
          model: params.model,
          temperature: params.temperature,
          maxTokens: params.maxTokens,
        })) {
          yield { content: chunk };
        }
        yield { content: '', finishReason: 'stop' };
      } else {
        // Fallback to non-streaming
        const response = await provider.chat(params.messages, {
          model: params.model,
          temperature: params.temperature,
          maxTokens: params.maxTokens,
        });
        yield { content: response, finishReason: 'stop' };
      }
    },
  };
}

/**
 * Convert old-style tool definition to atomic tool
 * 
 * @deprecated Use createTool from atomic/tool instead
 */
export function convertLegacyTool(tool: {
  name: string;
  description: string;
  parameters: Record<string, any>;
  execute: (params: any) => Promise<any>;
}) {
  deprecationWarning(
    `Tool "${tool.name}" uses legacy format. Use createTool from atomic/tool for better type safety.`
  );

  // Return a simple wrapper that can be used with the tool registry
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.parameters,
    outputSchema: {},
    execute: tool.execute,
  };
}

/**
 * Migrate chat history from old format to new ChatHistory
 * 
 * @deprecated Use ChatHistory directly
 */
export function migrateChatHistory(
  oldHistory: Array<{ role: string; content: string; timestamp?: string | Date }>
): ChatHistory {
  deprecationWarning(
    'migrateChatHistory is deprecated. Use ChatHistory.fromJSON directly.'
  );

  const history = new ChatHistory();
  
  for (const msg of oldHistory) {
    history.add({
      role: msg.role as 'user' | 'assistant' | 'system' | 'tool',
      content: msg.content,
      timestamp: msg.timestamp ? new Date(msg.timestamp) : new Date(),
    });
  }
  
  return history;
}

/**
 * Check if code is using deprecated patterns and log warnings
 */
export function checkDeprecatedUsage(config: Record<string, any>): void {
  if (config.systemPrompt && typeof config.systemPrompt === 'string') {
    deprecationWarning(
      'systemPrompt as string is deprecated. Use SystemPromptGenerator for structured prompts.'
    );
  }
  
  if (config.tools && Array.isArray(config.tools)) {
    for (const tool of config.tools) {
      if (tool.parameters && !tool.inputSchemaClass) {
        deprecationWarning(
          `Tool "${tool.name}" uses legacy parameters format. Use inputSchemaClass with Zod schemas.`
        );
      }
    }
  }
  
  if (config.memory || config.memoryStore) {
    deprecationWarning(
      'memory/memoryStore is deprecated. Use ChatHistory for conversation history.'
    );
  }
}
