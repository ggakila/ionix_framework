/**
 * Property-based tests for AI Agent System
 * Tests Properties 13 (Agent Tool Security) and 14 (Agent Memory Persistence)
 */

import * as fc from 'fast-check';
import { AIAgent, AgentManager, InMemoryStore, MemoryStore, AgentDependencies } from '../../src/agent/Agent';
import { AgentConfig, AgentContext, ChatMessage } from '../../src/types/agent';
import { ToolSpec, ToolResult, Logger } from '../../src/types/tool';
import { LLMProvider, ChatInput, ChatOutput, ChatChunk } from '../../src/types/llm';

// Mock logger
const mockLogger: Logger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

// Mock LLM provider that returns stop immediately
class MockLLMProvider implements LLMProvider {
  readonly name = 'mock';

  async chat(input: ChatInput): Promise<ChatOutput> {
    return {
      message: { role: 'assistant', content: 'Mock response' },
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
      finishReason: 'stop',
    };
  }

  async *stream(input: ChatInput): AsyncIterable<ChatChunk> {
    yield {
      delta: 'Mock',
      finishReason: 'stop',
    };
  }

  supportsToolCalling(): boolean {
    return true;
  }

  supportsStreaming(): boolean {
    return true;
  }

  supportsEmbedding(): boolean {
    return false;
  }
}

// Mock tool executor
const mockToolExecutor = async (
  toolName: string,
  args: Record<string, unknown>,
  context: AgentContext
): Promise<ToolResult> => {
  return {
    success: true,
    data: { toolName, args },
  };
};

// Arbitraries
const memoryKeyArb = fc.string({ minLength: 1, maxLength: 50 })
  .filter(s => s.trim().length > 0 && !s.includes('\0'));

const memoryValueArb = fc.oneof(
  fc.string(),
  fc.integer(),
  fc.double({ noNaN: true, noDefaultInfinity: true }).map(n => n === 0 ? 0 : n), // Normalize -0 to 0
  fc.boolean(),
  fc.array(fc.string()),
  fc.dictionary(fc.string({ minLength: 1, maxLength: 10 }), fc.string())
);

const toolNameArb = fc.string({ minLength: 1, maxLength: 30 })
  .filter(s => /^[a-zA-Z][a-zA-Z0-9_]*$/.test(s));

const toolSpecArb = toolNameArb.map(name => ({
  name,
  description: `Tool ${name}`,
  inputSchema: { type: 'object' as const, properties: {} },
  outputSchema: { type: 'object' as const, properties: {} },
}));

describe('Property 14: Agent Memory Persistence', () => {
  /**
   * Property: Data saved to agent memory can be retrieved unchanged
   * For any key-value pair saved to memory, get(key) returns the same value
   */
  test('saved memory values can be retrieved unchanged', async () => {
    await fc.assert(
      fc.asyncProperty(
        memoryKeyArb,
        memoryValueArb,
        async (key, value) => {
          const store = new InMemoryStore();
          
          await store.save(key, value);
          const retrieved = await store.get(key);
          
          expect(retrieved).toEqual(value);
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Property: Memory operations are isolated between keys
   * Saving to one key doesn't affect other keys
   */
  test('memory operations are isolated between keys', async () => {
    await fc.assert(
      fc.asyncProperty(
        memoryKeyArb,
        memoryKeyArb,
        memoryValueArb,
        memoryValueArb,
        async (key1, key2, value1, value2) => {
          fc.pre(key1 !== key2);
          
          const store = new InMemoryStore();
          
          await store.save(key1, value1);
          await store.save(key2, value2);
          
          const retrieved1 = await store.get(key1);
          const retrieved2 = await store.get(key2);
          
          expect(retrieved1).toEqual(value1);
          expect(retrieved2).toEqual(value2);
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Property: Deleted keys return null
   */
  test('deleted keys return null', async () => {
    await fc.assert(
      fc.asyncProperty(
        memoryKeyArb,
        memoryValueArb,
        async (key, value) => {
          const store = new InMemoryStore();
          
          await store.save(key, value);
          await store.delete(key);
          const retrieved = await store.get(key);
          
          expect(retrieved).toBeNull();
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Property: Clear removes all keys
   */
  test('clear removes all keys', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(memoryKeyArb, memoryValueArb), { minLength: 1, maxLength: 10 }),
        async (entries) => {
          const store = new InMemoryStore();
          
          // Save all entries
          for (const [key, value] of entries) {
            await store.save(key, value);
          }
          
          // Clear
          await store.clear();
          
          // All keys should return null
          for (const [key] of entries) {
            const retrieved = await store.get(key);
            expect(retrieved).toBeNull();
          }
          
          // List should be empty
          const keys = await store.list();
          expect(keys).toHaveLength(0);
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Property: List returns all saved keys
   */
  test('list returns all saved keys', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(memoryKeyArb, memoryValueArb), { minLength: 0, maxLength: 10 }),
        async (entries) => {
          const store = new InMemoryStore();
          const uniqueKeys = new Set<string>();
          
          // Save all entries (later values overwrite earlier for same key)
          for (const [key, value] of entries) {
            await store.save(key, value);
            uniqueKeys.add(key);
          }
          
          const keys = await store.list();
          expect(new Set(keys)).toEqual(uniqueKeys);
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Property: Memory values are deep copied (mutations don't affect stored values)
   */
  test('memory values are deep copied', async () => {
    await fc.assert(
      fc.asyncProperty(
        memoryKeyArb,
        fc.dictionary(fc.string({ minLength: 1, maxLength: 10 }), fc.string()),
        async (key, value) => {
          const store = new InMemoryStore();
          const original = { ...value };
          
          await store.save(key, value);
          
          // Mutate the original object
          (value as Record<string, string>)['mutated'] = 'yes';
          
          const retrieved = await store.get(key);
          
          // Retrieved value should match original, not mutated
          expect(retrieved).toEqual(original);
        }
      ),
      { numRuns: 100 }
    );
  });
});

describe('Property 13: Agent Tool Security', () => {
  /**
   * Property: Agent only has access to allowed tools
   * Tools not in allowedTools list are filtered out
   */
  test('agent only accesses allowed tools', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(toolSpecArb, { minLength: 2, maxLength: 10 }),
        fc.integer({ min: 0, max: 5 }),
        async (allTools, allowedCount) => {
          // Ensure unique tool names
          const uniqueTools = allTools.filter((tool, index, self) =>
            index === self.findIndex(t => t.name === tool.name)
          );
          
          fc.pre(uniqueTools.length >= 2);
          
          const actualAllowedCount = Math.min(allowedCount, uniqueTools.length - 1);
          const allowedToolNames = uniqueTools.slice(0, actualAllowedCount).map(t => t.name);
          
          const config: AgentConfig = {
            name: 'test-agent',
            llmProvider: 'mock',
            model: 'mock-model',
            allowedTools: allowedToolNames,
          };
          
          const deps: AgentDependencies = {
            llmProvider: new MockLLMProvider(),
            toolExecutor: mockToolExecutor,
            logger: mockLogger,
          };
          
          const agent = new AIAgent(config, deps);
          
          // Access private method via any cast for testing
          const filteredTools = (agent as any).filterAllowedTools(uniqueTools);
          
          // Should only contain allowed tools
          expect(filteredTools.length).toBe(actualAllowedCount);
          for (const tool of filteredTools) {
            expect(allowedToolNames).toContain(tool.name);
          }
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Property: Empty allowedTools means no tools available
   */
  test('empty allowedTools means no tools', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(toolSpecArb, { minLength: 1, maxLength: 10 }),
        async (allTools) => {
          const config: AgentConfig = {
            name: 'test-agent',
            llmProvider: 'mock',
            model: 'mock-model',
            allowedTools: [],
          };
          
          const deps: AgentDependencies = {
            llmProvider: new MockLLMProvider(),
            toolExecutor: mockToolExecutor,
            logger: mockLogger,
          };
          
          const agent = new AIAgent(config, deps);
          const filteredTools = (agent as any).filterAllowedTools(allTools);
          
          expect(filteredTools).toHaveLength(0);
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Property: Wildcard '*' allows all tools
   */
  test('wildcard allows all tools', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(toolSpecArb, { minLength: 1, maxLength: 10 }),
        async (allTools) => {
          const config: AgentConfig = {
            name: 'test-agent',
            llmProvider: 'mock',
            model: 'mock-model',
            allowedTools: ['*'],
          };
          
          const deps: AgentDependencies = {
            llmProvider: new MockLLMProvider(),
            toolExecutor: mockToolExecutor,
            logger: mockLogger,
          };
          
          const agent = new AIAgent(config, deps);
          const filteredTools = (agent as any).filterAllowedTools(allTools);
          
          expect(filteredTools).toEqual(allTools);
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Property: Credentials are not directly accessible to agent
   * Agent receives credentials in context but cannot expose them in results
   */
  test('credentials are passed in context but isolated', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.dictionary(fc.string({ minLength: 1, maxLength: 20 }), fc.string()),
        async (credentials) => {
          const config: AgentConfig = {
            name: 'test-agent',
            llmProvider: 'mock',
            model: 'mock-model',
            allowedTools: [],
          };
          
          const deps: AgentDependencies = {
            llmProvider: new MockLLMProvider(),
            toolExecutor: mockToolExecutor,
            logger: mockLogger,
          };
          
          const agent = new AIAgent(config, deps);
          
          const context: AgentContext = {
            executionId: 'exec-1',
            workflowId: 'wf-1',
            stepId: 'step-1',
            availableTools: [],
            credentials,
            logger: mockLogger,
          };
          
          const result = await agent.execute('test goal', context);
          
          // Result should not contain credential values
          const resultStr = JSON.stringify(result);
          for (const value of Object.values(credentials)) {
            if (value.length > 3) { // Only check non-trivial values
              expect(resultStr).not.toContain(value);
            }
          }
        }
      ),
      { numRuns: 100 }
    );
  });
});

describe('Agent Manager', () => {
  /**
   * Property: Created agents can be retrieved by ID
   */
  test('created agents can be retrieved', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 30 }).filter(s => s.trim().length > 0),
        async (agentName) => {
          const manager = new AgentManager(mockToolExecutor, mockLogger);
          manager.registerProvider('mock', new MockLLMProvider());
          
          const config: AgentConfig = {
            name: agentName,
            llmProvider: 'mock',
            model: 'mock-model',
            allowedTools: [],
          };
          
          const agent = manager.createAgent(config);
          const retrieved = manager.getAgent(agent.id);
          
          expect(retrieved).toBe(agent);
          expect(retrieved?.name).toBe(agentName);
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Property: Removed agents cannot be retrieved
   */
  test('removed agents cannot be retrieved', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 30 }).filter(s => s.trim().length > 0),
        async (agentName) => {
          const manager = new AgentManager(mockToolExecutor, mockLogger);
          manager.registerProvider('mock', new MockLLMProvider());
          
          const config: AgentConfig = {
            name: agentName,
            llmProvider: 'mock',
            model: 'mock-model',
            allowedTools: [],
          };
          
          const agent = manager.createAgent(config);
          const agentId = agent.id;
          
          await manager.removeAgent(agentId);
          const retrieved = manager.getAgent(agentId);
          
          expect(retrieved).toBeUndefined();
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Property: Unknown provider throws error
   */
  test('unknown provider throws error', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 30 }).filter(s => s.trim().length > 0),
        async (providerName) => {
          fc.pre(providerName !== 'mock');
          
          const manager = new AgentManager(mockToolExecutor, mockLogger);
          // Don't register the provider
          
          const config: AgentConfig = {
            name: 'test-agent',
            llmProvider: providerName,
            model: 'mock-model',
            allowedTools: [],
          };
          
          expect(() => manager.createAgent(config)).toThrow();
        }
      ),
      { numRuns: 100 }
    );
  });
});

describe('Agent Conversation History', () => {
  /**
   * Property: System prompt is preserved in conversation history
   */
  test('system prompt is preserved', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 200 }),
        async (systemPrompt) => {
          const config: AgentConfig = {
            name: 'test-agent',
            llmProvider: 'mock',
            model: 'mock-model',
            allowedTools: [],
            systemPrompt,
          };
          
          const deps: AgentDependencies = {
            llmProvider: new MockLLMProvider(),
            toolExecutor: mockToolExecutor,
            logger: mockLogger,
          };
          
          const agent = new AIAgent(config, deps);
          const history = agent.getConversationHistory();
          
          expect(history.length).toBeGreaterThanOrEqual(1);
          expect(history[0].role).toBe('system');
          expect(history[0].content).toBe(systemPrompt);
        }
      ),
      { numRuns: 100 }
    );
  });

  /**
   * Property: Clear memory resets conversation but preserves system prompt
   */
  test('clear memory preserves system prompt', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 200 }),
        async (systemPrompt) => {
          const config: AgentConfig = {
            name: 'test-agent',
            llmProvider: 'mock',
            model: 'mock-model',
            allowedTools: [],
            systemPrompt,
          };
          
          const deps: AgentDependencies = {
            llmProvider: new MockLLMProvider(),
            toolExecutor: mockToolExecutor,
            logger: mockLogger,
          };
          
          const agent = new AIAgent(config, deps);
          
          // Execute something to add to history
          const context: AgentContext = {
            executionId: 'exec-1',
            workflowId: 'wf-1',
            stepId: 'step-1',
            availableTools: [],
            credentials: {},
            logger: mockLogger,
          };
          
          await agent.execute('test', context);
          
          // Clear memory
          await agent.clearMemory();
          
          const history = agent.getConversationHistory();
          
          // Should only have system prompt
          expect(history.length).toBe(1);
          expect(history[0].role).toBe('system');
          expect(history[0].content).toBe(systemPrompt);
        }
      ),
      { numRuns: 100 }
    );
  });
});
