import { z } from 'zod';
import { BaseIOSchema, Schema } from './BaseIOSchema';

/**
 * Zod schema for basic chat input
 */
export const BasicChatInputSchemaZ = z.object({
  chat_message: z.string().min(1).describe('The message to send to the agent'),
});

/**
 * Basic input schema for chat interactions.
 * Use this for simple conversational agents.
 * 
 * @example
 * ```typescript
 * const input = BasicChatInputSchema.parse({ chat_message: 'Hello!' });
 * const response = await agent.run(input);
 * ```
 */
@Schema(BasicChatInputSchemaZ)
export class BasicChatInputSchema extends BaseIOSchema {
  readonly chat_message: string;

  constructor(data: z.infer<typeof BasicChatInputSchemaZ>) {
    super();
    this.chat_message = data.chat_message;
  }
}

/**
 * Zod schema for basic chat output
 */
export const BasicChatOutputSchemaZ = z.object({
  chat_message: z.string().describe('The response message from the agent'),
});

/**
 * Basic output schema for chat interactions.
 * Use this for simple conversational agents.
 * 
 * @example
 * ```typescript
 * const agent = new AtomicAgent<BasicChatInputSchema, BasicChatOutputSchema>({...});
 * const response = await agent.run(input);
 * console.log(response.chat_message);
 * ```
 */
@Schema(BasicChatOutputSchemaZ)
export class BasicChatOutputSchema extends BaseIOSchema {
  readonly chat_message: string;

  constructor(data: z.infer<typeof BasicChatOutputSchemaZ>) {
    super();
    this.chat_message = data.chat_message;
  }
}

/**
 * Zod schema for chat output with suggested questions
 */
export const ChatWithSuggestionsOutputSchemaZ = z.object({
  chat_message: z.string().describe('The response message from the agent'),
  suggested_questions: z.array(z.string()).describe('Suggested follow-up questions'),
});

/**
 * Chat output schema with suggested follow-up questions.
 * Useful for interactive assistants that guide users.
 */
@Schema(ChatWithSuggestionsOutputSchemaZ)
export class ChatWithSuggestionsOutputSchema extends BaseIOSchema {
  readonly chat_message: string;
  readonly suggested_questions: string[];

  constructor(data: z.infer<typeof ChatWithSuggestionsOutputSchemaZ>) {
    super();
    this.chat_message = data.chat_message;
    this.suggested_questions = data.suggested_questions;
  }
}

/**
 * Zod schema for structured query input
 */
export const QueryInputSchemaZ = z.object({
  query: z.string().min(1).describe('The query or question'),
  context: z.string().optional().describe('Additional context for the query'),
  max_results: z.number().int().positive().optional().describe('Maximum number of results'),
});

/**
 * Input schema for query-based interactions.
 * Use for search, Q&A, or retrieval agents.
 */
@Schema(QueryInputSchemaZ)
export class QueryInputSchema extends BaseIOSchema {
  readonly query: string;
  readonly context?: string;
  readonly max_results?: number;

  constructor(data: z.infer<typeof QueryInputSchemaZ>) {
    super();
    this.query = data.query;
    this.context = data.context;
    this.max_results = data.max_results;
  }
}

/**
 * Zod schema for structured response output
 */
export const StructuredResponseOutputSchemaZ = z.object({
  answer: z.string().describe('The main answer or response'),
  confidence: z.number().min(0).max(1).describe('Confidence score between 0 and 1'),
  sources: z.array(z.string()).optional().describe('Sources or references'),
  metadata: z.record(z.string(), z.unknown()).optional().describe('Additional metadata'),
});

/**
 * Output schema for structured responses with confidence.
 * Use for agents that need to express certainty levels.
 */
@Schema(StructuredResponseOutputSchemaZ)
export class StructuredResponseOutputSchema extends BaseIOSchema {
  readonly answer: string;
  readonly confidence: number;
  readonly sources?: string[];
  readonly metadata?: Record<string, unknown>;

  constructor(data: z.infer<typeof StructuredResponseOutputSchemaZ>) {
    super();
    this.answer = data.answer;
    this.confidence = data.confidence;
    this.sources = data.sources;
    this.metadata = data.metadata;
  }
}
