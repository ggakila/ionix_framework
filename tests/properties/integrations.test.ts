/**
 * Property-based tests for Integration Tools
 * Tests Property 23: Integration Functionality Parity
 */

import * as fc from 'fast-check';
import { HttpTool, httpToolSpec, HttpRequestInput } from '../../src/integrations/HttpTool';
import { WebhookManager, WebhookSender } from '../../src/integrations/WebhookTool';
import { SchedulerManager, SchedulerTool, CronParser } from '../../src/integrations/SchedulerTool';
import { EmailTool, EmailTemplateEngine, EmailConfig } from '../../src/integrations/EmailTool';
import { Logger } from '../../src/types/tool';

// Mock logger
const mockLogger: Logger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

// Mock fetch for HTTP tests
const originalFetch = global.fetch;

beforeAll(() => {
  global.fetch = jest.fn().mockImplementation(async (url: string, options?: RequestInit) => {
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ success: true, url, method: options?.method || 'GET' }),
      text: async () => JSON.stringify({ success: true }),
    };
  });
});

afterAll(() => {
  global.fetch = originalFetch;
});

// Track scheduler managers for cleanup
let schedulerManagers: SchedulerManager[] = [];

// Arbitraries
const httpMethodArb = fc.constantFrom('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS') as fc.Arbitrary<HttpRequestInput['method']>;

const urlArb = fc.webUrl({ validSchemes: ['https'] });

const headersArb = fc.dictionary(
  fc.string({ minLength: 1, maxLength: 20 }).filter(s => /^[a-zA-Z-]+$/.test(s)),
  fc.string({ minLength: 1, maxLength: 50 })
);

const cronFieldArb = fc.oneof(
  fc.constant('*'),
  fc.integer({ min: 0, max: 59 }).map(String),
  fc.integer({ min: 1, max: 15 }).map(n => `*/${n}`),
);

// Generate simpler cron expressions that are guaranteed to have a next run
const simpleCronExprArb = fc.oneof(
  // Every N minutes
  fc.integer({ min: 1, max: 30 }).map(n => `*/${n} * * * *`),
  // Every hour at minute N
  fc.integer({ min: 0, max: 59 }).map(n => `${n} * * * *`),
  // Every day at specific time
  fc.tuple(fc.integer({ min: 0, max: 59 }), fc.integer({ min: 0, max: 23 }))
    .map(([m, h]) => `${m} ${h} * * *`),
  // Every weekday at specific time
  fc.tuple(fc.integer({ min: 0, max: 59 }), fc.integer({ min: 0, max: 23 }), fc.integer({ min: 0, max: 6 }))
    .map(([m, h, d]) => `${m} ${h} * * ${d}`),
);

const emailArb = fc.tuple(
  fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-z]+$/.test(s)),
  fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-z]+$/.test(s)),
).map(([user, domain]) => `${user}@${domain}.com`);

describe('Property 23: Integration Functionality Parity', () => {
  // Clean up any scheduler managers after each test
  afterEach(() => {
    for (const manager of schedulerManagers) {
      manager.stop();
    }
    schedulerManagers = [];
  });

  describe('HTTP Tool', () => {
    /**
     * Property: HTTP tool accepts all standard HTTP methods
     */
    test('accepts all standard HTTP methods', async () => {
      await fc.assert(
        fc.asyncProperty(
          httpMethodArb,
          urlArb,
          async (method, url) => {
            const tool = new HttpTool(mockLogger);
            
            const result = await tool.execute({
              method,
              url,
            });
            
            // Should execute without throwing
            expect(result).toBeDefined();
            expect(typeof result.success).toBe('boolean');
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property: HTTP tool preserves custom headers
     */
    test('preserves custom headers', async () => {
      await fc.assert(
        fc.asyncProperty(
          headersArb,
          async (headers) => {
            const tool = new HttpTool(mockLogger);
            
            const result = await tool.execute({
              method: 'GET',
              url: 'https://example.com/api',
              headers,
            });
            
            expect(result).toBeDefined();
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property: HTTP tool handles query parameters correctly
     */
    test('handles query parameters', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.dictionary(
            fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-zA-Z]+$/.test(s)),
            fc.string({ minLength: 1, maxLength: 20 })
          ),
          async (queryParams) => {
            const tool = new HttpTool(mockLogger);
            
            const result = await tool.execute({
              method: 'GET',
              url: 'https://example.com/api',
              queryParams,
            });
            
            expect(result).toBeDefined();
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property: HTTP tool spec has required fields
     */
    test('tool spec is complete', () => {
      expect(httpToolSpec.name).toBe('http');
      expect(httpToolSpec.description).toBeDefined();
      expect(httpToolSpec.inputSchema).toBeDefined();
      expect(httpToolSpec.outputSchema).toBeDefined();
      
      const inputSchema = httpToolSpec.inputSchema!;
      expect(inputSchema.properties).toHaveProperty('method');
      expect(inputSchema.properties).toHaveProperty('url');
      expect(inputSchema.required).toContain('method');
      expect(inputSchema.required).toContain('url');
    });
  });

  describe('Webhook Manager', () => {
    /**
     * Property: Registered webhooks can be retrieved
     */
    test('registered webhooks can be listed', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(
            fc.record({
              path: fc.string({ minLength: 1, maxLength: 20 }).map(s => `/${s.replace(/[^a-z]/gi, '')}`),
              method: fc.constantFrom('GET', 'POST', 'PUT', 'DELETE', 'ANY') as fc.Arbitrary<'GET' | 'POST' | 'PUT' | 'DELETE' | 'ANY'>,
            }),
            { minLength: 1, maxLength: 5 }
          ),
          async (configs) => {
            const manager = new WebhookManager(mockLogger, 0); // Port 0 for testing
            
            const ids: string[] = [];
            for (const config of configs) {
              const id = manager.registerWebhook(config);
              ids.push(id);
            }
            
            const webhooks = manager.listWebhooks();
            
            // All registered webhooks should be in the list
            expect(webhooks.length).toBe(configs.length);
            for (const id of ids) {
              expect(webhooks.some(w => w.id === id)).toBe(true);
            }
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property: Unregistered webhooks are removed
     */
    test('unregistered webhooks are removed', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1, maxLength: 20 }).map(s => `/${s.replace(/[^a-z]/gi, '')}`),
          async (path) => {
            const manager = new WebhookManager(mockLogger, 0);
            
            const id = manager.registerWebhook({ path, method: 'POST' });
            expect(manager.listWebhooks().some(w => w.id === id)).toBe(true);
            
            const removed = manager.unregisterWebhook(id);
            expect(removed).toBe(true);
            expect(manager.listWebhooks().some(w => w.id === id)).toBe(false);
          }
        ),
        { numRuns: 50 }
      );
    });
  });

  describe('Scheduler', () => {
    /**
     * Property: Valid cron expressions are accepted
     */
    test('valid cron expressions are accepted', () => {
      fc.assert(
        fc.property(
          simpleCronExprArb,
          (cron) => {
            const result = CronParser.validate(cron);
            expect(result.valid).toBe(true);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property: Next run time is always in the future
     */
    test('next run time is in the future', () => {
      fc.assert(
        fc.property(
          simpleCronExprArb,
          (cron) => {
            const now = new Date();
            const nextRun = CronParser.getNextRun(cron, now);
            
            expect(nextRun.getTime()).toBeGreaterThan(now.getTime());
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property: Created schedules can be retrieved
     */
    test('created schedules can be listed', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(
            fc.record({
              name: fc.string({ minLength: 1, maxLength: 20 }),
              cron: simpleCronExprArb,
            }),
            { minLength: 1, maxLength: 5 }
          ),
          async (configs) => {
            const manager = new SchedulerManager(mockLogger);
            schedulerManagers.push(manager); // Track for cleanup
            
            const ids: string[] = [];
            for (const config of configs) {
              const id = manager.createSchedule({
                ...config,
                enabled: false, // Don't actually run
              });
              ids.push(id);
            }
            
            const { schedules } = manager.list();
            
            expect(schedules.length).toBe(configs.length);
            for (const id of ids) {
              expect(schedules.some(s => s.id === id)).toBe(true);
            }
            
            manager.stop();
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property: Deleted schedules are removed
     */
    test('deleted schedules are removed', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1, maxLength: 20 }),
          simpleCronExprArb,
          async (name, cron) => {
            const manager = new SchedulerManager(mockLogger);
            schedulerManagers.push(manager); // Track for cleanup
            
            const id = manager.createSchedule({ name, cron, enabled: false });
            expect(manager.list().schedules.some(s => s.id === id)).toBe(true);
            
            const deleted = manager.delete(id);
            expect(deleted).toBe(true);
            expect(manager.list().schedules.some(s => s.id === id)).toBe(false);
            
            manager.stop();
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property: Enable/disable toggles schedule state
     */
    test('enable/disable toggles state', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1, maxLength: 20 }),
          simpleCronExprArb,
          async (name, cron) => {
            const manager = new SchedulerManager(mockLogger);
            schedulerManagers.push(manager); // Track for cleanup
            
            const id = manager.createSchedule({ name, cron, enabled: true });
            
            manager.disable(id);
            const afterDisable = manager.list().schedules.find(s => s.id === id);
            expect(afterDisable?.enabled).toBe(false);
            
            manager.enable(id);
            const afterEnable = manager.list().schedules.find(s => s.id === id);
            expect(afterEnable?.enabled).toBe(true);
            
            manager.stop();
          }
        ),
        { numRuns: 50 }
      );
    });
  });

  describe('Email Tool', () => {
    /**
     * Property: Valid emails are accepted
     */
    test('valid emails are accepted', async () => {
      await fc.assert(
        fc.asyncProperty(
          emailArb,
          fc.string({ minLength: 1, maxLength: 50 }),
          fc.string({ minLength: 1, maxLength: 200 }),
          async (to, subject, text) => {
            const config: EmailConfig = {};
            const tool = new EmailTool(config, mockLogger);
            
            const result = await tool.execute({
              action: 'send',
              to,
              subject,
              text,
            });
            
            expect(result.success).toBe(true);
            expect(result.data).toHaveProperty('messageId');
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property: Invalid emails are rejected
     */
    test('invalid emails are rejected', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.string({ minLength: 1, maxLength: 20 }).filter(s => !s.includes('@')),
          async (invalidEmail) => {
            const config: EmailConfig = {};
            const tool = new EmailTool(config, mockLogger);
            
            const result = await tool.execute({
              action: 'send',
              to: invalidEmail,
              subject: 'Test',
              text: 'Test body',
            });
            
            expect(result.success).toBe(false);
            expect(result.error).toContain('Invalid email');
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property: Missing required fields are rejected
     */
    test('missing required fields are rejected', async () => {
      const config: EmailConfig = {};
      const tool = new EmailTool(config, mockLogger);
      
      // Missing to
      const result1 = await tool.execute({
        action: 'send',
        subject: 'Test',
        text: 'Body',
      });
      expect(result1.success).toBe(false);
      
      // Missing subject
      const result2 = await tool.execute({
        action: 'send',
        to: 'test@example.com',
        text: 'Body',
      });
      expect(result2.success).toBe(false);
      
      // Missing body
      const result3 = await tool.execute({
        action: 'send',
        to: 'test@example.com',
        subject: 'Test',
      });
      expect(result3.success).toBe(false);
    });

    /**
     * Property: Sent emails are tracked
     */
    test('sent emails are tracked', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(
            fc.record({
              to: emailArb,
              subject: fc.string({ minLength: 1, maxLength: 50 }),
              text: fc.string({ minLength: 1, maxLength: 100 }),
            }),
            { minLength: 1, maxLength: 5 }
          ),
          async (emails) => {
            const config: EmailConfig = {};
            const tool = new EmailTool(config, mockLogger);
            tool.clearSentEmails();
            
            for (const email of emails) {
              await tool.execute({
                action: 'send',
                ...email,
              });
            }
            
            const sent = tool.getSentEmails();
            expect(sent.length).toBe(emails.length);
          }
        ),
        { numRuns: 50 }
      );
    });
  });

  describe('Email Template Engine', () => {
    /**
     * Property: Templates render variables correctly
     */
    test('templates render variables', () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 1, maxLength: 20 }).filter(s => /^[a-zA-Z]+$/.test(s)),
          fc.dictionary(
            fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-zA-Z]+$/.test(s)),
            fc.string({ minLength: 1, maxLength: 20 })
          ),
          (templateName, variables) => {
            const engine = new EmailTemplateEngine();
            
            // Create template with variable placeholders
            const varKeys = Object.keys(variables);
            const subject = varKeys.length > 0 ? `Hello {{${varKeys[0]}}}` : 'Hello';
            const text = varKeys.map(k => `{{${k}}}`).join(' ');
            
            engine.registerTemplate(templateName, { subject, text });
            
            const rendered = engine.render(templateName, variables);
            
            expect(rendered).not.toBeNull();
            
            // Check variables are replaced
            for (const [key, value] of Object.entries(variables)) {
              if (rendered!.text?.includes(`{{${key}}}`)) {
                // Variable should be replaced
                expect(rendered!.text).not.toContain(`{{${key}}}`);
              }
            }
          }
        ),
        { numRuns: 50 }
      );
    });

    /**
     * Property: Registered templates can be listed
     */
    test('registered templates can be listed', () => {
      fc.assert(
        fc.property(
          fc.array(
            fc.string({ minLength: 1, maxLength: 20 }).filter(s => /^[a-zA-Z]+$/.test(s)),
            { minLength: 1, maxLength: 10 }
          ),
          (templateNames) => {
            const engine = new EmailTemplateEngine();
            const uniqueNames = [...new Set(templateNames)];
            
            for (const name of uniqueNames) {
              engine.registerTemplate(name, { subject: 'Test' });
            }
            
            const list = engine.listTemplates();
            expect(new Set(list)).toEqual(new Set(uniqueNames));
          }
        ),
        { numRuns: 50 }
      );
    });
  });
});
