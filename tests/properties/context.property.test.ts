/**
 * Property-based tests for the Atomic Context System
 * 
 * Feature: atomic-architecture
 * Tests ChatHistory, SystemPromptGenerator, and ContextProviders
 */

import * as fc from 'fast-check';
import {
  ChatHistory,
  ChatMessage,
  SystemPromptGenerator,
  BaseContextProvider,
  CurrentTimeProvider,
  SearchResultsProvider,
  DataContextProvider,
  FunctionContextProvider,
} from '../../src/atomic/context';

describe('Atomic Context System - Property Tests', () => {
  /**
   * Feature: atomic-architecture, Property 7: ChatHistory Serialization Round-Trip
   * For any ChatHistory instance with messages, serializing to JSON and deserializing
   * back SHALL produce an equivalent ChatHistory with all messages preserved.
   * Validates: Requirements 6.3
   */
  describe('Property 7: ChatHistory Serialization Round-Trip', () => {
    const messageArbitrary = fc.record({
      role: fc.constantFrom('system', 'user', 'assistant', 'tool') as fc.Arbitrary<ChatMessage['role']>,
      content: fc.string(),
      metadata: fc.option(
        fc.dictionary(fc.string(), fc.jsonValue()),
        { nil: undefined }
      ),
    });

    it('ChatHistory round-trip preserves messages', () => {
      fc.assert(
        fc.property(
          fc.array(messageArbitrary, { minLength: 1, maxLength: 20 }),
          (messages) => {
            const history = new ChatHistory({ autoTimestamp: false });
            for (const msg of messages) {
              history.add(msg as ChatMessage);
            }

            const json = history.toJSON();
            const restored = ChatHistory.fromJSON(json);

            expect(restored.length).toBe(history.length);
            
            const originalMessages = history.getMessages();
            const restoredMessages = restored.getMessages();
            
            for (let i = 0; i < originalMessages.length; i++) {
              expect(restoredMessages[i].role).toBe(originalMessages[i].role);
              expect(restoredMessages[i].content).toBe(originalMessages[i].content);
            }
          }
        ),
        { numRuns: 100 }
      );
    });

    it('ChatHistory preserves message order', () => {
      fc.assert(
        fc.property(
          fc.array(fc.string(), { minLength: 2, maxLength: 10 }),
          (contents) => {
            const history = new ChatHistory();
            
            contents.forEach((content, i) => {
              history.add({
                role: i % 2 === 0 ? 'user' : 'assistant',
                content,
              });
            });

            const messages = history.getMessages();
            
            for (let i = 0; i < contents.length; i++) {
              expect(messages[i].content).toBe(contents[i]);
            }
          }
        ),
        { numRuns: 100 }
      );
    });

    it('ChatHistory respects maxMessages limit', () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 5, max: 20 }),
          fc.integer({ min: 1, max: 4 }),
          (messageCount, maxMessages) => {
            const history = new ChatHistory({ maxMessages });
            
            for (let i = 0; i < messageCount; i++) {
              history.add({ role: 'user', content: `Message ${i}` });
            }

            expect(history.length).toBeLessThanOrEqual(maxMessages);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('ChatHistory clone creates independent copy', () => {
      const history = new ChatHistory();
      history.add({ role: 'user', content: 'Hello' });
      history.add({ role: 'assistant', content: 'Hi!' });

      const cloned = history.clone();
      cloned.add({ role: 'user', content: 'New message' });

      expect(history.length).toBe(2);
      expect(cloned.length).toBe(3);
    });
  });

  /**
   * Feature: atomic-architecture, Property 6: System Prompt Generation
   * For any SystemPromptGenerator with background, steps, and outputInstructions,
   * the generated prompt SHALL contain all provided content in the correct sections.
   * Validates: Requirements 4.1, 4.2, 4.3
   */
  describe('Property 6: System Prompt Generation', () => {
    it('Generated prompt contains all background statements', () => {
      fc.assert(
        fc.property(
          fc.array(fc.string({ minLength: 1 }), { minLength: 1, maxLength: 5 }),
          (background) => {
            const generator = new SystemPromptGenerator({ background });
            const prompt = generator.generate();

            for (const statement of background) {
              expect(prompt).toContain(statement);
            }
            expect(prompt).toContain('# Background');
          }
        ),
        { numRuns: 100 }
      );
    });

    it('Generated prompt contains all steps in order', () => {
      fc.assert(
        fc.property(
          fc.array(fc.string({ minLength: 1 }), { minLength: 1, maxLength: 5 }),
          (steps) => {
            const generator = new SystemPromptGenerator({ steps });
            const prompt = generator.generate();

            for (let i = 0; i < steps.length; i++) {
              expect(prompt).toContain(`${i + 1}. ${steps[i]}`);
            }
            expect(prompt).toContain('# Steps');
          }
        ),
        { numRuns: 100 }
      );
    });

    it('Generated prompt contains all output instructions', () => {
      fc.assert(
        fc.property(
          fc.array(fc.string({ minLength: 1 }), { minLength: 1, maxLength: 5 }),
          (outputInstructions) => {
            const generator = new SystemPromptGenerator({ outputInstructions });
            const prompt = generator.generate();

            for (const instruction of outputInstructions) {
              expect(prompt).toContain(instruction);
            }
            expect(prompt).toContain('# Output Instructions');
          }
        ),
        { numRuns: 100 }
      );
    });

    it('Generated prompt contains custom sections', () => {
      fc.assert(
        fc.property(
          fc.array(
            fc.record({
              title: fc.string({ minLength: 1 }),
              content: fc.array(fc.string({ minLength: 1 }), { minLength: 1, maxLength: 3 }),
            }),
            { minLength: 1, maxLength: 3 }
          ),
          (customSections) => {
            const generator = new SystemPromptGenerator({ customSections });
            const prompt = generator.generate();

            for (const section of customSections) {
              expect(prompt).toContain(`# ${section.title}`);
              for (const content of section.content) {
                expect(prompt).toContain(content);
              }
            }
          }
        ),
        { numRuns: 100 }
      );
    });

    it('Generated prompt includes context provider output', () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 1 }),
          fc.string({ minLength: 1 }),
          (title, info) => {
            const generator = new SystemPromptGenerator({
              background: ['Test background'],
            });

            const provider = new FunctionContextProvider(title, () => info);
            const providers = new Map<string, BaseContextProvider>();
            providers.set('test', provider);

            const prompt = generator.generate(providers);

            expect(prompt).toContain('# Dynamic Context');
            expect(prompt).toContain(title);
            expect(prompt).toContain(info);
          }
        ),
        { numRuns: 100 }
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
    it('CurrentTimeProvider returns current time info', () => {
      const provider = new CurrentTimeProvider();
      const info = provider.getInfo();

      expect(info).toContain('Current date and time');
      expect(provider.title).toBe('Current Time');
    });

    it('SearchResultsProvider formats results correctly', () => {
      fc.assert(
        fc.property(
          fc.array(
            fc.record({
              title: fc.string({ minLength: 1 }),
              url: fc.webUrl(),
              snippet: fc.string({ minLength: 1 }),
            }),
            { minLength: 1, maxLength: 5 }
          ),
          (results) => {
            const provider = new SearchResultsProvider();
            provider.setResults(results);
            const info = provider.getInfo();

            for (const result of results) {
              expect(info).toContain(result.title);
              expect(info).toContain(result.url);
              expect(info).toContain(result.snippet);
            }
          }
        ),
        { numRuns: 50 }
      );
    });

    it('SearchResultsProvider returns empty message when no results', () => {
      const provider = new SearchResultsProvider();
      expect(provider.getInfo()).toBe('No search results available.');
    });

    it('DataContextProvider stores and retrieves data', () => {
      fc.assert(
        fc.property(
          fc.dictionary(fc.string({ minLength: 1 }), fc.jsonValue()),
          (data) => {
            const provider = new DataContextProvider('Test Data');
            
            for (const [key, value] of Object.entries(data)) {
              provider.set(key, value);
            }

            for (const [key, value] of Object.entries(data)) {
              expect(provider.get(key)).toEqual(value);
            }
          }
        ),
        { numRuns: 50 }
      );
    });

    it('FunctionContextProvider executes function', () => {
      fc.assert(
        fc.property(
          fc.string(),
          (expectedOutput) => {
            const provider = new FunctionContextProvider('Test', () => expectedOutput);
            expect(provider.getInfo()).toBe(expectedOutput);
          }
        ),
        { numRuns: 100 }
      );
    });

    it('Multiple context providers are all included', () => {
      const generator = new SystemPromptGenerator({ background: ['Test'] });
      
      const providers = new Map<string, BaseContextProvider>();
      providers.set('time', new CurrentTimeProvider());
      providers.set('custom', new FunctionContextProvider('Custom Info', () => 'Custom data here'));
      
      const prompt = generator.generate(providers);

      expect(prompt).toContain('Current Time');
      expect(prompt).toContain('Custom Info');
      expect(prompt).toContain('Custom data here');
    });
  });

  /**
   * Additional ChatHistory tests
   */
  describe('ChatHistory Operations', () => {
    it('getMessagesByRole filters correctly', () => {
      const history = new ChatHistory();
      history.add({ role: 'system', content: 'System message' });
      history.add({ role: 'user', content: 'User message 1' });
      history.add({ role: 'assistant', content: 'Assistant message' });
      history.add({ role: 'user', content: 'User message 2' });

      const userMessages = history.getMessagesByRole('user');
      expect(userMessages.length).toBe(2);
      expect(userMessages.every(m => m.role === 'user')).toBe(true);
    });

    it('getLastUserMessage returns correct message', () => {
      const history = new ChatHistory();
      history.add({ role: 'user', content: 'First' });
      history.add({ role: 'assistant', content: 'Response' });
      history.add({ role: 'user', content: 'Second' });

      const lastUser = history.getLastUserMessage();
      expect(lastUser?.content).toBe('Second');
    });

    it('clearExceptSystem preserves system messages', () => {
      const history = new ChatHistory();
      history.add({ role: 'system', content: 'System prompt' });
      history.add({ role: 'user', content: 'User message' });
      history.add({ role: 'assistant', content: 'Response' });

      history.clearExceptSystem();

      expect(history.length).toBe(1);
      expect(history.getMessages()[0].role).toBe('system');
    });

    it('getSummary returns correct counts', () => {
      const history = new ChatHistory();
      history.add({ role: 'system', content: 'System' });
      history.add({ role: 'user', content: 'User 1' });
      history.add({ role: 'user', content: 'User 2' });
      history.add({ role: 'assistant', content: 'Assistant' });

      const summary = history.getSummary();
      expect(summary.total).toBe(4);
      expect(summary.byRole.system).toBe(1);
      expect(summary.byRole.user).toBe(2);
      expect(summary.byRole.assistant).toBe(1);
    });
  });
});
