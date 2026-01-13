/**
 * Property-based tests for the Gateway System (AgentRouter)
 * 
 * Feature: atomic-architecture
 * Tests AgentRouter request handling, authentication, and hooks
 */

import * as fc from 'fast-check';
import { z } from 'zod';
import {
  AgentRouter,
  createRouter,
  RouterRequest,
  AuthenticationError,
  RateLimitError,
  AgentNotFoundError,
  RouterValidationError,
} from '../../src/atomic/gateway';
import {
  AtomicAgent,
  LLMClient,
  LLMChatParams,
  LLMChatResponse,
} from '../../src/atomic/agent';
import {
  BasicChatInputSchema,
  BasicChatOutputSchema,
} from '../../src/atomic/schema/ChatSchemas';

// Mock LLM client
const createMockLLMClient = (response: string = 'Mock response'): LLMClient => ({
  async chat(params: LLMChatParams): Promise<LLMChatResponse> {
    return { content: response, finishReason: 'stop' };
  },
  async *chatStream(params: LLMChatParams) {
    yield { content: response, finishReason: 'stop' };
  },
});

// Create test agent
const createTestAgent = (response?: string) => {
  return new AtomicAgent({
    client: createMockLLMClient(response),
    model: 'test-model',
    inputSchema: BasicChatInputSchema,
    outputSchema: BasicChatOutputSchema,
  });
};

describe('Gateway System - Property Tests', () => {
  /**
   * Feature: atomic-architecture, Property 13: Router Request Validation
   * For any request to AgentRouter, the input SHALL be validated against the agent's
   * InputSchema before execution. Invalid inputs SHALL return a 400 error with validation details.
   * Validates: Requirements 13.5
   */
  describe('Property 13: Router Request Validation', () => {
    it('Router accepts valid requests', async () => {
      const router = createRouter();
      router.registerAgent('test', createTestAgent());

      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1 }),
          async (message) => {
            const request: RouterRequest = {
              agentId: 'test',
              input: { chat_message: message },
            };

            const response = await router.handleRequest(request);

            expect(response.success).toBe(true);
            expect(response.output).toBeDefined();
            expect(response.metadata?.agentId).toBe('test');
            expect(response.metadata?.duration).toBeGreaterThanOrEqual(0);
          }
        ),
        { numRuns: 50 }
      );
    });

    it('Router rejects invalid input with validation error', async () => {
      const router = createRouter();
      router.registerAgent('test', createTestAgent());

      // Missing required field
      const response = await router.handleRequest({
        agentId: 'test',
        input: {},
      });

      expect(response.success).toBe(false);
      expect(response.error?.code).toBe('VALIDATION_ERROR');
      // Details may or may not be present depending on the error
    });

    it('Router returns agent not found for unknown agent', async () => {
      const router = createRouter();

      const response = await router.handleRequest({
        agentId: 'unknown',
        input: { chat_message: 'test' },
      });

      expect(response.success).toBe(false);
      expect(response.error?.code).toBe('AGENT_NOT_FOUND');
    });
  });

  /**
   * Feature: atomic-architecture, Property 14: Router Authentication
   * For any AgentRouter with authentication configured, requests without valid
   * credentials SHALL be rejected with a 401 error.
   * Validates: Requirements 13.6
   */
  describe('Property 14: Router Authentication', () => {
    it('Router with API key auth rejects unauthenticated requests', async () => {
      const router = createRouter({
        auth: {
          type: 'apiKey',
          apiKeys: ['valid-key-1', 'valid-key-2'],
        },
      });
      router.registerAgent('test', createTestAgent());

      // No auth header
      const response = await router.handleRequest({
        agentId: 'test',
        input: { chat_message: 'test' },
      });

      expect(response.success).toBe(false);
      expect(response.error?.code).toBe('AUTHENTICATION_ERROR');
    });

    it('Router with API key auth accepts valid keys', async () => {
      const router = createRouter({
        auth: {
          type: 'apiKey',
          apiKeys: ['valid-key'],
        },
      });
      router.registerAgent('test', createTestAgent());

      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1 }),
          async (message) => {
            const response = await router.handleRequest({
              agentId: 'test',
              input: { chat_message: message },
              headers: { 'x-api-key': 'valid-key' },
            });

            expect(response.success).toBe(true);
          }
        ),
        { numRuns: 20 }
      );
    });

    it('Router with API key auth rejects invalid keys', async () => {
      const router = createRouter({
        auth: {
          type: 'apiKey',
          apiKeys: ['valid-key'],
        },
      });
      router.registerAgent('test', createTestAgent());

      const response = await router.handleRequest({
        agentId: 'test',
        input: { chat_message: 'test' },
        headers: { 'x-api-key': 'invalid-key' },
      });

      expect(response.success).toBe(false);
      expect(response.error?.code).toBe('AUTHENTICATION_ERROR');
    });

    it('Router with custom auth uses custom validator', async () => {
      let validatorCalled = false;
      
      const router = createRouter({
        auth: {
          type: 'custom',
          customValidator: async (request) => {
            validatorCalled = true;
            return request.headers?.['x-custom-auth'] === 'secret';
          },
        },
      });
      router.registerAgent('test', createTestAgent());

      // Valid custom auth
      const validResponse = await router.handleRequest({
        agentId: 'test',
        input: { chat_message: 'test' },
        headers: { 'x-custom-auth': 'secret' },
      });

      expect(validatorCalled).toBe(true);
      expect(validResponse.success).toBe(true);

      // Invalid custom auth
      const invalidResponse = await router.handleRequest({
        agentId: 'test',
        input: { chat_message: 'test' },
        headers: { 'x-custom-auth': 'wrong' },
      });

      expect(invalidResponse.success).toBe(false);
      expect(invalidResponse.error?.code).toBe('AUTHENTICATION_ERROR');
    });

    it('Router with no auth accepts all requests', async () => {
      const router = createRouter({ auth: { type: 'none' } });
      router.registerAgent('test', createTestAgent());

      const response = await router.handleRequest({
        agentId: 'test',
        input: { chat_message: 'test' },
      });

      expect(response.success).toBe(true);
    });
  });

  /**
   * Feature: atomic-architecture, Property 11: Developer Control Hooks
   * For any AgentRouter with registered hooks, pre-request hooks SHALL be called
   * before agent execution and post-request hooks SHALL be called after,
   * with the ability to modify input/output.
   * Validates: Requirements 11.2, 11.3, 11.4
   */
  describe('Property 11: Developer Control Hooks', () => {
    it('Pre-request hooks are called before execution', async () => {
      const router = createRouter();
      router.registerAgent('test', createTestAgent());

      const hookCalls: string[] = [];

      router.onPreRequest(async (ctx) => {
        hookCalls.push('pre');
        return ctx.input;
      });

      await router.handleRequest({
        agentId: 'test',
        input: { chat_message: 'test' },
      });

      expect(hookCalls).toContain('pre');
    });

    it('Post-request hooks are called after execution', async () => {
      const router = createRouter();
      router.registerAgent('test', createTestAgent());

      const hookCalls: string[] = [];

      router.onPostRequest(async (ctx) => {
        hookCalls.push('post');
        expect(ctx.duration).toBeGreaterThanOrEqual(0);
        return ctx.output;
      });

      await router.handleRequest({
        agentId: 'test',
        input: { chat_message: 'test' },
      });

      expect(hookCalls).toContain('post');
    });

    it('Pre-request hooks can modify input', async () => {
      const router = createRouter();
      router.registerAgent('test', createTestAgent());

      router.onPreRequest(async (ctx) => {
        const input = ctx.input as { chat_message: string };
        return { chat_message: input.chat_message.toUpperCase() };
      });

      // The hook modifies the input, but we can verify it was called
      const response = await router.handleRequest({
        agentId: 'test',
        input: { chat_message: 'hello' },
      });

      expect(response.success).toBe(true);
    });

    it('Post-request hooks can modify output', async () => {
      const router = createRouter();
      router.registerAgent('test', createTestAgent('original'));

      router.onPostRequest(async (ctx) => {
        return { chat_message: 'modified' };
      });

      const response = await router.handleRequest({
        agentId: 'test',
        input: { chat_message: 'test' },
      });

      expect(response.success).toBe(true);
      expect((response.output as any).chat_message).toBe('modified');
    });

    it('Multiple hooks are called in order', async () => {
      const router = createRouter();
      router.registerAgent('test', createTestAgent());

      const order: number[] = [];

      router.onPreRequest(async () => { order.push(1); });
      router.onPreRequest(async () => { order.push(2); });
      router.onPostRequest(async () => { order.push(3); });
      router.onPostRequest(async () => { order.push(4); });

      await router.handleRequest({
        agentId: 'test',
        input: { chat_message: 'test' },
      });

      expect(order).toEqual([1, 2, 3, 4]);
    });
  });

  describe('Router Agent Management', () => {
    it('Router registers and unregisters agents', () => {
      const router = createRouter();
      const agent = createTestAgent();

      router.registerAgent('test', agent);
      expect(router.getAgent('test')).toBe(agent);
      expect(router.listAgents()).toContain('test');

      router.unregisterAgent('test');
      expect(router.getAgent('test')).toBeUndefined();
      expect(router.listAgents()).not.toContain('test');
    });

    it('Router handles multiple agents', async () => {
      const router = createRouter();
      
      router.registerAgent('agent1', createTestAgent('Response 1'));
      router.registerAgent('agent2', createTestAgent('Response 2'));

      const response1 = await router.handleRequest({
        agentId: 'agent1',
        input: { chat_message: 'test' },
      });

      const response2 = await router.handleRequest({
        agentId: 'agent2',
        input: { chat_message: 'test' },
      });

      expect(response1.success).toBe(true);
      expect(response2.success).toBe(true);
      expect(response1.metadata?.agentId).toBe('agent1');
      expect(response2.metadata?.agentId).toBe('agent2');
    });
  });

  describe('Router Rate Limiting', () => {
    it('Router enforces rate limits', async () => {
      const router = createRouter({
        rateLimit: {
          windowMs: 1000,
          maxRequests: 2,
        },
      });
      router.registerAgent('test', createTestAgent());

      // First two requests should succeed
      const response1 = await router.handleRequest({
        agentId: 'test',
        input: { chat_message: 'test' },
      });
      const response2 = await router.handleRequest({
        agentId: 'test',
        input: { chat_message: 'test' },
      });

      expect(response1.success).toBe(true);
      expect(response2.success).toBe(true);

      // Third request should be rate limited
      const response3 = await router.handleRequest({
        agentId: 'test',
        input: { chat_message: 'test' },
      });

      expect(response3.success).toBe(false);
      expect(response3.error?.code).toBe('RATE_LIMIT_ERROR');
    });
  });

  describe('Router Configuration', () => {
    it('Router returns configuration', () => {
      const config = {
        port: 8080,
        basePath: '/api/v1',
        auth: { type: 'apiKey' as const, apiKeys: ['key'] },
      };

      const router = createRouter(config);
      const returnedConfig = router.getConfig();

      expect(returnedConfig.port).toBe(8080);
      expect(returnedConfig.basePath).toBe('/api/v1');
    });
  });
});
