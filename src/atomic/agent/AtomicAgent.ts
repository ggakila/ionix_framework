import { v4 as uuidv4 } from 'uuid';
import { BaseIOSchema } from '../schema/BaseIOSchema';
import { BasicChatInputSchema, BasicChatOutputSchema } from '../schema/ChatSchemas';
import { ChatHistory, ChatMessage } from '../context/ChatHistory';
import { SystemPromptGenerator } from '../context/SystemPromptGenerator';
import { BaseContextProvider } from '../context/ContextProvider';
import {
  AgentConfig,
  AgentRunResult,
  AgentExecutionError,
  LLMChatParams,
} from './AgentConfig';

/**
 * AtomicAgent - A lightweight, typed agent with structured input/output.
 * 
 * Follows the Input → Processing → Output pattern with full developer control.
 * 
 * @example
 * ```typescript
 * const agent = new AtomicAgent({
 *   client: openaiClient,
 *   model: 'gpt-4',
 *   systemPromptGenerator: new SystemPromptGenerator({
 *     background: ['You are a helpful assistant.'],
 *   }),
 * });
 * 
 * const input = BasicChatInputSchema.parse({ chat_message: 'Hello!' });
 * const output = await agent.runAsync(input);
 * console.log(output.chat_message);
 * ```
 */
export class AtomicAgent<
  TInput extends BaseIOSchema = BasicChatInputSchema,
  TOutput extends BaseIOSchema = BasicChatOutputSchema
> {
  readonly id: string;
  private config: AgentConfig<TInput, TOutput>;
  private history: ChatHistory;
  private contextProviders: Map<string, BaseContextProvider>;
  private systemPromptGenerator: SystemPromptGenerator;

  constructor(config: AgentConfig<TInput, TOutput>) {
    this.id = uuidv4();
    this.config = config;
    this.history = config.history ?? new ChatHistory();
    this.contextProviders = config.contextProviders ?? new Map();
    this.systemPromptGenerator = config.systemPromptGenerator ?? new SystemPromptGenerator();
  }

  /**
   * Run the agent synchronously (wraps async)
   */
  run(input: TInput): TOutput {
    // Note: This is a simplified sync wrapper. In real usage, prefer runAsync.
    throw new Error('Use runAsync() for async execution. Sync run() is not supported in this environment.');
  }

  /**
   * Run the agent asynchronously
   */
  async runAsync(input: TInput | null = null): Promise<TOutput> {
    try {
      // Build messages
      const messages = this.buildMessages(input);

      // Call LLM
      const response = await this.config.client.chat(this.buildChatParams(messages));

      // Parse output
      const output = this.parseOutput(response.content);

      // Update history
      if (input) {
        this.history.add({
          role: 'user',
          content: this.formatInputForHistory(input),
        });
      }
      this.history.add({
        role: 'assistant',
        content: response.content,
      });

      return output;
    } catch (error) {
      if (error instanceof AgentExecutionError) {
        throw error;
      }
      throw new AgentExecutionError(
        `Agent execution failed: ${(error as Error).message}`,
        'llm',
        input,
        error as Error,
        this.id
      );
    }
  }

  /**
   * Run with streaming output
   */
  async *runAsyncStream(input: TInput | null = null): AsyncGenerator<Partial<TOutput>, TOutput, unknown> {
    if (!this.config.client.chatStream) {
      // Fallback to non-streaming
      const result = await this.runAsync(input);
      yield result as Partial<TOutput>;
      return result;
    }

    try {
      const messages = this.buildMessages(input);
      let fullContent = '';

      for await (const chunk of this.config.client.chatStream(this.buildChatParams(messages))) {
        fullContent += chunk.content;
        
        // Try to parse partial output
        try {
          const partialOutput = this.parseOutput(fullContent);
          yield partialOutput as Partial<TOutput>;
        } catch {
          // Partial JSON not yet valid, continue
        }
      }

      // Parse final output
      const output = this.parseOutput(fullContent);

      // Update history
      if (input) {
        this.history.add({
          role: 'user',
          content: this.formatInputForHistory(input),
        });
      }
      this.history.add({
        role: 'assistant',
        content: fullContent,
      });

      return output;
    } catch (error) {
      throw new AgentExecutionError(
        `Agent streaming failed: ${(error as Error).message}`,
        'llm',
        input,
        error as Error,
        this.id
      );
    }
  }

  /**
   * Register a context provider
   */
  registerContextProvider(name: string, provider: BaseContextProvider): void {
    this.contextProviders.set(name, provider);
  }

  /**
   * Unregister a context provider
   */
  unregisterContextProvider(name: string): void {
    this.contextProviders.delete(name);
  }

  /**
   * Get a context provider by name
   */
  getContextProvider(name: string): BaseContextProvider | undefined {
    return this.contextProviders.get(name);
  }

  /**
   * Reset conversation history
   */
  resetHistory(): void {
    this.history.clear();
  }

  /**
   * Get the current history
   */
  getHistory(): ChatHistory {
    return this.history;
  }

  /**
   * Get input schema class
   */
  get inputSchema(): new (data: any) => TInput {
    return (this.config.inputSchema ?? BasicChatInputSchema) as any;
  }

  /**
   * Get output schema class
   */
  get outputSchema(): new (data: any) => TOutput {
    return (this.config.outputSchema ?? BasicChatOutputSchema) as any;
  }

  /**
   * Get the system prompt generator
   */
  getSystemPromptGenerator(): SystemPromptGenerator {
    return this.systemPromptGenerator;
  }

  /**
   * Build messages array for LLM request
   */
  private buildMessages(input: TInput | null): LLMChatParams['messages'] {
    const messages: LLMChatParams['messages'] = [];

    // Add system prompt
    const systemPrompt = this.systemPromptGenerator.generate(this.contextProviders);
    if (systemPrompt) {
      messages.push({
        role: 'system',
        content: systemPrompt,
      });
    }

    // Add history
    for (const msg of this.history.getMessages()) {
      if (msg.role !== 'system') {
        messages.push({
          role: msg.role,
          content: msg.content,
          name: msg.name,
          toolCallId: msg.toolCallId,
        });
      }
    }

    // Add current input
    if (input) {
      messages.push({
        role: 'user',
        content: this.formatInputForHistory(input),
      });
    }

    return messages;
  }

  /**
   * Build chat params for LLM request
   */
  private buildChatParams(messages: LLMChatParams['messages']): LLMChatParams {
    const params: LLMChatParams = {
      messages,
      model: this.config.model,
      ...this.config.modelApiParameters,
    };

    // Add JSON mode if using structured output
    if (this.config.useJsonMode !== false) {
      params.responseFormat = {
        type: 'json_object',
      };
    }

    return params;
  }

  /**
   * Parse LLM response into output schema
   */
  private parseOutput(content: string): TOutput {
    try {
      // Try to parse as JSON
      const jsonContent = this.extractJson(content);
      const parsed = JSON.parse(jsonContent);
      
      const OutputSchema = this.outputSchema;
      return (OutputSchema as any).parse(parsed);
    } catch (error) {
      // If output schema is BasicChatOutputSchema, wrap plain text
      if (this.outputSchema === BasicChatOutputSchema as any) {
        return (BasicChatOutputSchema as any).parse({
          chat_message: content,
        }) as TOutput;
      }

      throw new AgentExecutionError(
        `Failed to parse output: ${(error as Error).message}`,
        'output',
        content,
        error as Error,
        this.id
      );
    }
  }

  /**
   * Extract JSON from response (handles markdown code blocks)
   */
  private extractJson(content: string): string {
    // Try to extract from markdown code block
    const jsonMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (jsonMatch) {
      return jsonMatch[1].trim();
    }

    // Try to find JSON object
    const objectMatch = content.match(/\{[\s\S]*\}/);
    if (objectMatch) {
      return objectMatch[0];
    }

    return content;
  }

  /**
   * Format input for history storage
   */
  private formatInputForHistory(input: TInput): string {
    // If it's a basic chat input, just use the message
    if ('chat_message' in input) {
      return (input as any).chat_message;
    }
    
    // Otherwise, serialize to JSON
    return JSON.stringify(input.toJSON());
  }
}

/**
 * Create an atomic agent with simplified configuration
 */
export function createAgent<
  TInput extends BaseIOSchema = BasicChatInputSchema,
  TOutput extends BaseIOSchema = BasicChatOutputSchema
>(config: AgentConfig<TInput, TOutput>): AtomicAgent<TInput, TOutput> {
  return new AtomicAgent(config);
}
