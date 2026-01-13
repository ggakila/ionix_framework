/**
 * Property-based tests for Atomic LLM Clients
 */

import * as fc from 'fast-check';
import {
  OpenAIClient,
  AnthropicClient,
  OllamaClient,
  GeminiClient,
  ProviderAdapter,
  createOpenAIClient,
  createAnthropicClient,
  createOllamaClient,
  createGeminiClient,
  createProviderAdapter,
  createChatAgent,
  createOpenAIAgent,
  createAnthropicAgent,
  createOllamaAgent,
  createGeminiAgent,
  LLMClient,
  LLMChatParams,
} from '../../src/atomic';

describe('LLM Clients', () => {
  describe('OpenAIClient', () => {
    it('should require API key', () => {
      expect(() => new OpenAIClient({ apiKey: '' })).toThrow('API key is required');
      expect(() => createOpenAIClient({ apiKey: '' })).toThrow('API key is required');
    });

    it('should create client with valid config', () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 10 }),
          (apiKey) => {
            const client = createOpenAIClient({ apiKey });
            expect(client).toBeInstanceOf(OpenAIClient);
            expect(client.chat).toBeDefined();
            expect(client.chatStream).toBeDefined();
          }
        ),
        { numRuns: 10 }
      );
    });

    it('should accept custom base URL', () => {
      const client = createOpenAIClient({
        apiKey: 'test-key',
        baseUrl: 'https://custom.openai.com/v1',
      });
      expect(client).toBeInstanceOf(OpenAIClient);
    });

    it('should accept organization header', () => {
      const client = createOpenAIClient({
        apiKey: 'test-key',
        organization: 'org-123',
      });
      expect(client).toBeInstanceOf(OpenAIClient);
    });
  });

  describe('AnthropicClient', () => {
    it('should require API key', () => {
      expect(() => new AnthropicClient({ apiKey: '' })).toThrow('API key is required');
      expect(() => createAnthropicClient({ apiKey: '' })).toThrow('API key is required');
    });

    it('should create client with valid config', () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 10 }),
          (apiKey) => {
            const client = createAnthropicClient({ apiKey });
            expect(client).toBeInstanceOf(AnthropicClient);
            expect(client.chat).toBeDefined();
            expect(client.chatStream).toBeDefined();
          }
        ),
        { numRuns: 10 }
      );
    });

    it('should accept custom anthropic version', () => {
      const client = createAnthropicClient({
        apiKey: 'test-key',
        anthropicVersion: '2024-01-01',
      });
      expect(client).toBeInstanceOf(AnthropicClient);
    });
  });

  describe('OllamaClient', () => {
    it('should create client without API key', () => {
      const client = createOllamaClient();
      expect(client).toBeInstanceOf(OllamaClient);
      expect(client.chat).toBeDefined();
      expect(client.chatStream).toBeDefined();
    });

    it('should accept custom base URL', () => {
      const client = createOllamaClient({
        baseUrl: 'http://192.168.1.100:11434',
      });
      expect(client).toBeInstanceOf(OllamaClient);
    });

    it('should have listModels and isAvailable methods', () => {
      const client = createOllamaClient();
      expect(client.listModels).toBeDefined();
      expect(client.isAvailable).toBeDefined();
    });
  });

  describe('GeminiClient', () => {
    it('should require API key', () => {
      expect(() => new GeminiClient({ apiKey: '' })).toThrow('API key is required');
      expect(() => createGeminiClient({ apiKey: '' })).toThrow('API key is required');
    });

    it('should create client with valid config', () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 10 }),
          (apiKey) => {
            const client = createGeminiClient({ apiKey });
            expect(client).toBeInstanceOf(GeminiClient);
            expect(client.chat).toBeDefined();
            expect(client.chatStream).toBeDefined();
          }
        ),
        { numRuns: 10 }
      );
    });
  });

  describe('ProviderAdapter', () => {
    it('should wrap legacy provider', () => {
      const mockProvider = {
        name: 'mock',
        chat: jest.fn().mockResolvedValue({
          message: { role: 'assistant', content: 'Hello' },
          finishReason: 'stop',
        }),
        supportsStreaming: () => false,
      };

      const adapter = createProviderAdapter(mockProvider);
      expect(adapter).toBeInstanceOf(ProviderAdapter);
      expect(adapter.chat).toBeDefined();
      expect(adapter.chatStream).toBeDefined();
    });

    it('should convert params correctly', async () => {
      const mockProvider = {
        name: 'mock',
        chat: jest.fn().mockResolvedValue({
          message: { role: 'assistant', content: 'Response' },
          usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
          finishReason: 'stop',
        }),
        supportsStreaming: () => false,
      };

      const adapter = createProviderAdapter(mockProvider);
      
      const params: LLMChatParams = {
        messages: [
          { role: 'system', content: 'You are helpful' },
          { role: 'user', content: 'Hello' },
        ],
        model: 'test-model',
        temperature: 0.7,
        maxTokens: 100,
      };

      const response = await adapter.chat(params);
      
      expect(mockProvider.chat).toHaveBeenCalled();
      expect(response.content).toBe('Response');
      expect(response.finishReason).toBe('stop');
      expect(response.usage).toEqual({
        promptTokens: 10,
        completionTokens: 5,
        totalTokens: 15,
      });
    });
  });
});

describe('Quick-Start Factory Functions', () => {
  describe('createChatAgent', () => {
    it('should require API key for OpenAI', () => {
      expect(() => createChatAgent({ provider: 'openai' })).toThrow('API key is required');
    });

    it('should require API key for Anthropic', () => {
      expect(() => createChatAgent({ provider: 'anthropic' })).toThrow('API key is required');
    });

    it('should require API key for Gemini', () => {
      expect(() => createChatAgent({ provider: 'gemini' })).toThrow('API key is required');
    });

    it('should NOT require API key for Ollama', () => {
      const agent = createChatAgent({ provider: 'ollama' });
      expect(agent).toBeDefined();
      expect(agent.runAsync).toBeDefined();
    });

    it('should create agent with system prompt string', () => {
      const agent = createChatAgent({
        provider: 'ollama',
        systemPrompt: 'You are a helpful assistant.',
      });
      expect(agent).toBeDefined();
      expect(agent.getSystemPromptGenerator()).toBeDefined();
    });

    it('should create agent with system prompt config', () => {
      const agent = createChatAgent({
        provider: 'ollama',
        systemPrompt: {
          background: ['You are a coding assistant.'],
          steps: ['Think step by step.'],
        },
      });
      expect(agent).toBeDefined();
    });

    it('should use default models when not specified', () => {
      const ollamaAgent = createChatAgent({ provider: 'ollama' });
      expect(ollamaAgent).toBeDefined();
    });

    it('should accept custom model', () => {
      const agent = createChatAgent({
        provider: 'ollama',
        model: 'codellama',
      });
      expect(agent).toBeDefined();
    });

    it('should accept temperature and maxTokens', () => {
      const agent = createChatAgent({
        provider: 'ollama',
        temperature: 0.5,
        maxTokens: 500,
      });
      expect(agent).toBeDefined();
    });
  });

  describe('Provider-specific factory functions', () => {
    it('createOpenAIAgent should require API key', () => {
      expect(() => createOpenAIAgent('')).toThrow();
    });

    it('createAnthropicAgent should require API key', () => {
      expect(() => createAnthropicAgent('')).toThrow();
    });

    it('createGeminiAgent should require API key', () => {
      expect(() => createGeminiAgent('')).toThrow();
    });

    it('createOllamaAgent should work without API key', () => {
      const agent = createOllamaAgent();
      expect(agent).toBeDefined();
    });

    it('createOllamaAgent should accept options', () => {
      const agent = createOllamaAgent({
        model: 'mistral',
        systemPrompt: 'Be concise.',
        temperature: 0.3,
      });
      expect(agent).toBeDefined();
    });
  });
});

describe('LLMClient Interface Compliance', () => {
  const clients: Array<{ name: string; create: () => LLMClient }> = [
    { name: 'OpenAIClient', create: () => createOpenAIClient({ apiKey: 'test' }) },
    { name: 'AnthropicClient', create: () => createAnthropicClient({ apiKey: 'test' }) },
    { name: 'OllamaClient', create: () => createOllamaClient() },
    { name: 'GeminiClient', create: () => createGeminiClient({ apiKey: 'test' }) },
  ];

  clients.forEach(({ name, create }) => {
    describe(name, () => {
      it('should implement chat method', () => {
        const client = create();
        expect(typeof client.chat).toBe('function');
      });

      it('should implement chatStream method', () => {
        const client = create();
        expect(typeof client.chatStream).toBe('function');
      });
    });
  });
});

describe('Message Format Handling', () => {
  it('should handle all message roles', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('system', 'user', 'assistant', 'tool'),
        fc.string({ minLength: 1 }),
        (role, content) => {
          const params: LLMChatParams = {
            messages: [{ role: role as any, content }],
            model: 'test',
          };
          
          // Should not throw when building params
          expect(params.messages[0].role).toBe(role);
          expect(params.messages[0].content).toBe(content);
        }
      ),
      { numRuns: 20 }
    );
  });

  it('should handle tool call messages', () => {
    const params: LLMChatParams = {
      messages: [
        { role: 'user', content: 'Call a tool' },
        { role: 'tool', content: 'Tool result', toolCallId: 'call_123' },
      ],
      model: 'test',
    };
    
    expect(params.messages[1].toolCallId).toBe('call_123');
  });

  it('should handle response format', () => {
    const params: LLMChatParams = {
      messages: [{ role: 'user', content: 'Return JSON' }],
      model: 'test',
      responseFormat: { type: 'json_object' },
    };
    
    expect(params.responseFormat?.type).toBe('json_object');
  });

  it('should handle tools array', () => {
    const params: LLMChatParams = {
      messages: [{ role: 'user', content: 'Use tools' }],
      model: 'test',
      tools: [
        {
          type: 'function',
          function: {
            name: 'get_weather',
            description: 'Get weather for a location',
            parameters: {
              type: 'object',
              properties: {
                location: { type: 'string' },
              },
            },
          },
        },
      ],
    };
    
    expect(params.tools?.length).toBe(1);
    expect(params.tools?.[0].function.name).toBe('get_weather');
  });
});
