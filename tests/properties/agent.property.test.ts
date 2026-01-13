/**
 * Property-based tests for the Atomic Agent System
 * 
 * Feature: atomic-architecture
 * Tests AtomicAgent input/output validation, history management, and context injection
 */

import * as fc from 'fast-check';
import {
  AtomicAgent,
  AgentConfig,
  LLMClient,
  LLMChatParams,
  LLMChatResponse,
} from '../../src/atomic/agent';
import {
  BasicChatInputSchema,
  BasicChatOutputSchema,
} from '../../src/atomic/schema';
import {
  ChatHistory,
  SystemPromptGenerator,
  FunctionContextProvider,
} from '../../src/atomic/context';

// Mock LLM client for testing
class MockLLMClient implements LLMClient {
  private responseContent: string;

  constructor(responseContent: string = '{"chat_message": "Hello!"}') {
    this.responseContent = responseContent;
  }

  setResponse(content: string): void {
    this.responseContent = content;
  }

  async chat(params: LLMChatParams): Promise<LLMChatResponse> {
    return {
      content: this.responseContent,
      finishReason: 'stop',
      usage: {
        promptTokens: 10,
        completionTokens: 5,
        totalTokens: 15,
      },
    };
  }
}

describe('Atomic Agent System - Property Tests', () => {
  /**
   * Feature: atomic-architecture, Property 3: Agent Input/Output Validation
   * For any AtomicAgent with defined InputSchema and OutputSchema, the agent SHALL
   * only accept inputs that pass InputSchema validation and SHALL only return
   * outputs that pass OutputSchema validation.
   * Validates: Requirements 2.2, 2.3
   */
  describe('Property 3: Agent Input/Output Validation', () => {
    it('Agent accepts valid BasicChatInputSchema', async () => {
      const client = new MockLLMClient();
      const agent = new AtomicAgent({
        client,
        model: 'test-model',
      });

      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1 }),
          async (message) => {
            const input = BasicChatInputSchema.parse({ chat_message: message });
            const output = await agent.runAsync(input);
            
            expect(output).toBeInstanceOf(BasicChatOutputSchema);
            expect(output.chat_message).toBeDefined();
          }
        ),
        { numRuns: 20 }
      );
    });

    it('Agent returns valid BasicChatOutputSchema', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.string(),
          async (responseMessage) => {
            const client = new MockLLMClient(JSON.stringify({ chat_message: responseMessage }));
            const agent = new AtomicAgent({
              client,
              model: 'test-model',
            });

            const input = BasicChatInputSchema.parse({ chat_message: 'Hello' });
            const output = await agent.runAsync(input);

            expect(output).toBeInstanceOf(BasicChatOutputSchema);
            expect(output.chat_message).toBe(responseMessage);
          }
        ),
        { numRuns: 20 }
      );
    });

    it('Agent handles plain text response for BasicChatOutputSchema', async () => {
      const client = new MockLLMClient('This is a plain text response');
      const agent = new AtomicAgent({
        client,
        model: 'test-model',
      });

      const input = BasicChatInputSchema.parse({ chat_message: 'Hello' });
      const output = await agent.runAsync(input);

      expect(output).toBeInstanceOf(BasicChatOutputSchema);
      expect(output.chat_message).toBe('This is a plain text response');
    });
  });

  /**
   * Feature: atomic-architecture, Property 4: Agent History Management
   * For any AtomicAgent, after each successful run, the ChatHistory SHALL contain
   * the user input and agent output messages, and the history length SHALL increase by at least 2.
   * Validates: Requirements 2.6, 6.1, 6.2, 6.4
   */
  describe('Property 4: Agent History Management', () => {
    it('History grows after each run', async () => {
      const client = new MockLLMClient();
      const agent = new AtomicAgent({
        client,
        model: 'test-model',
      });

      const initialLength = agent.getHistory().length;

      const input = BasicChatInputSchema.parse({ chat_message: 'Hello' });
      await agent.runAsync(input);

      const newLength = agent.getHistory().length;
      expect(newLength).toBe(initialLength + 2); // user + assistant
    });

    it('History contains user and assistant messages after run', async () => {
      const client = new MockLLMClient();
      const agent = new AtomicAgent({
        client,
        model: 'test-model',
      });

      const input = BasicChatInputSchema.parse({ chat_message: 'Test message' });
      await agent.runAsync(input);

      const messages = agent.getHistory().getMessages();
      const userMessages = messages.filter(m => m.role === 'user');
      const assistantMessages = messages.filter(m => m.role === 'assistant');

      expect(userMessages.length).toBeGreaterThan(0);
      expect(assistantMessages.length).toBeGreaterThan(0);
      expect(userMessages[userMessages.length - 1].content).toBe('Test message');
    });

    it('resetHistory clears all messages', async () => {
      const client = new MockLLMClient();
      const agent = new AtomicAgent({
        client,
        model: 'test-model',
      });

      const input = BasicChatInputSchema.parse({ chat_message: 'Hello' });
      await agent.runAsync(input);
      
      expect(agent.getHistory().length).toBeGreaterThan(0);
      
      agent.resetHistory();
      
      expect(agent.getHistory().length).toBe(0);
    });

    it('Multiple runs accumulate history', async () => {
      const client = new MockLLMClient();
      const agent = new AtomicAgent({
        client,
        model: 'test-model',
      });

      await fc.assert(
        fc.asyncProperty(
          fc.integer({ min: 1, max: 5 }),
          async (runCount) => {
            agent.resetHistory();
            
            for (let i = 0; i < runCount; i++) {
              const input = BasicChatInputSchema.parse({ chat_message: `Message ${i}` });
              await agent.runAsync(input);
            }

            // Each run adds 2 messages (user + assistant)
            expect(agent.getHistory().length).toBe(runCount * 2);
          }
        ),
        { numRuns: 10 }
      );
    });
  });

  /**
   * Feature: atomic-architecture, Property 5: Context Provider Injection
   * For any AtomicAgent with registered ContextProviders, the generated system prompt
   * SHALL contain the output of each provider's getInfo() method with its title.
   * Validates: Requirements 2.7, 2.8, 5.2, 5.3, 5.4
   */
  describe('Property 5: Context Provider Injection', () => {
    it('Context providers can be registered and unregistered', () => {
      const client = new MockLLMClient();
      const agent = new AtomicAgent({
        client,
        model: 'test-model',
      });

      const provider = new FunctionContextProvider('Test', () => 'Test info');
      
      agent.registerContextProvider('test', provider);
      expect(agent.getContextProvider('test')).toBe(provider);
      
      agent.unregisterContextProvider('test');
      expect(agent.getContextProvider('test')).toBeUndefined();
    });

    it('System prompt generator is accessible', () => {
      const generator = new SystemPromptGenerator({
        background: ['Test background'],
      });
      
      const client = new MockLLMClient();
      const agent = new AtomicAgent({
        client,
        model: 'test-model',
        systemPromptGenerator: generator,
      });

      expect(agent.getSystemPromptGenerator()).toBe(generator);
    });

    it('Agent uses provided history instance', () => {
      const history = new ChatHistory();
      history.add({ role: 'user', content: 'Previous message' });
      
      const client = new MockLLMClient();
      const agent = new AtomicAgent({
        client,
        model: 'test-model',
        history,
      });

      expect(agent.getHistory().length).toBe(1);
      expect(agent.getHistory().getMessages()[0].content).toBe('Previous message');
    });
  });

  /**
   * Additional agent tests
   */
  describe('Agent Configuration', () => {
    it('Agent has unique ID', () => {
      const client = new MockLLMClient();
      const agent1 = new AtomicAgent({ client, model: 'test' });
      const agent2 = new AtomicAgent({ client, model: 'test' });

      expect(agent1.id).toBeDefined();
      expect(agent2.id).toBeDefined();
      expect(agent1.id).not.toBe(agent2.id);
    });

    it('Agent exposes input and output schema classes', () => {
      const client = new MockLLMClient();
      const agent = new AtomicAgent({
        client,
        model: 'test-model',
      });

      expect(agent.inputSchema).toBe(BasicChatInputSchema);
      expect(agent.outputSchema).toBe(BasicChatOutputSchema);
    });
  });
});
