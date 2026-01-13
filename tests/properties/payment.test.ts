/**
 * Property-based tests for Payment System
 * Tests Property 24: Payment Provider Pluggability
 */

import * as fc from 'fast-check';
import {
  BasePaymentProvider,
  StripeProvider,
  PayPalProvider,
  MPesaProvider,
  PaymentProviderRegistry,
  createPaymentProvider,
  PaymentError,
} from '../../src/payment/PaymentProvider';
import { PaymentRequest, PaymentProviderConfig, PaymentMethod } from '../../src/types/payment';
import { Logger } from '../../src/types/tool';

// Mock logger
const mockLogger: Logger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

// Mock fetch
const originalFetch = global.fetch;

beforeAll(() => {
  global.fetch = jest.fn().mockImplementation(async (url: string, options?: RequestInit) => {
    const urlStr = url.toString();
    
    // Mock Stripe API
    if (urlStr.includes('stripe.com')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 'pi_test_123',
          status: 'succeeded',
          amount: 1000,
        }),
      };
    }
    
    // Mock PayPal OAuth
    if (urlStr.includes('paypal.com') && urlStr.includes('oauth2/token')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          access_token: 'test_token',
          expires_in: 3600,
        }),
      };
    }
    
    // Mock PayPal API
    if (urlStr.includes('paypal.com')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 'ORDER_123',
          status: 'CREATED',
        }),
      };
    }
    
    // Mock M-Pesa OAuth
    if (urlStr.includes('safaricom.co.ke') && urlStr.includes('oauth')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          access_token: 'test_token',
        }),
      };
    }
    
    // Mock M-Pesa API
    if (urlStr.includes('safaricom.co.ke')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ResponseCode: '0',
          CheckoutRequestID: 'ws_CO_123',
        }),
      };
    }
    
    return {
      ok: false,
      status: 404,
      json: async () => ({ error: 'Not found' }),
    };
  });
});

afterAll(() => {
  global.fetch = originalFetch;
});

// Arbitraries
const currencyArb = fc.constantFrom('USD', 'EUR', 'GBP', 'KES');

const amountArb = fc.float({ min: Math.fround(0.01), max: Math.fround(10000), noNaN: true })
  .map(n => Math.round(n * 100) / 100);

const paymentRequestArb = fc.record({
  amount: amountArb,
  currency: currencyArb,
  description: fc.option(fc.string({ minLength: 1, maxLength: 100 }), { nil: undefined }),
  metadata: fc.option(fc.dictionary(fc.string({ minLength: 1, maxLength: 10 }), fc.string()), { nil: undefined }),
  paymentMethod: fc.constant({ type: 'card' as const, provider: 'test' }),
});

const providerTypeArb = fc.constantFrom('stripe', 'paypal', 'mpesa');

describe('Property 24: Payment Provider Pluggability', () => {
  describe('Provider Interface Consistency', () => {
    /**
     * Property: All providers implement the same interface
     */
    test('all providers have consistent interface', () => {
      fc.assert(
        fc.property(
          providerTypeArb,
          (providerType) => {
            const provider = createPaymentProvider(providerType, mockLogger);
            
            // Check required properties
            expect(typeof provider.name).toBe('string');
            expect(typeof provider.version).toBe('string');
            
            // Check required methods
            expect(typeof provider.initialize).toBe('function');
            expect(typeof provider.processPayment).toBe('function');
            expect(typeof provider.refundPayment).toBe('function');
            expect(typeof provider.getPaymentStatus).toBe('function');
            expect(typeof provider.validateWebhook).toBe('function');
            expect(typeof provider.processWebhook).toBe('function');
            expect(typeof provider.getSupportedCurrencies).toBe('function');
            expect(typeof provider.getSupportedPaymentMethods).toBe('function');
            expect(typeof provider.getWebhookEvents).toBe('function');
            expect(typeof provider.healthCheck).toBe('function');
          }
        ),
        { numRuns: 10 }
      );
    });

    /**
     * Property: Providers return valid supported currencies
     */
    test('providers return valid currencies', () => {
      fc.assert(
        fc.property(
          providerTypeArb,
          (providerType) => {
            const provider = createPaymentProvider(providerType, mockLogger);
            const currencies = provider.getSupportedCurrencies();
            
            expect(Array.isArray(currencies)).toBe(true);
            expect(currencies.length).toBeGreaterThan(0);
            
            for (const currency of currencies) {
              expect(typeof currency).toBe('string');
              expect(currency.length).toBe(3); // ISO 4217
            }
          }
        ),
        { numRuns: 10 }
      );
    });

    /**
     * Property: Providers return valid payment methods
     */
    test('providers return valid payment methods', () => {
      fc.assert(
        fc.property(
          providerTypeArb,
          (providerType) => {
            const provider = createPaymentProvider(providerType, mockLogger);
            const methods = provider.getSupportedPaymentMethods();
            
            expect(Array.isArray(methods)).toBe(true);
            expect(methods.length).toBeGreaterThan(0);
            
            for (const method of methods) {
              expect(method).toHaveProperty('type');
              expect(method).toHaveProperty('provider');
            }
          }
        ),
        { numRuns: 10 }
      );
    });

    /**
     * Property: Providers return webhook events
     */
    test('providers return webhook events', () => {
      fc.assert(
        fc.property(
          providerTypeArb,
          (providerType) => {
            const provider = createPaymentProvider(providerType, mockLogger);
            const events = provider.getWebhookEvents();
            
            expect(Array.isArray(events)).toBe(true);
            expect(events.length).toBeGreaterThan(0);
            
            for (const event of events) {
              expect(typeof event).toBe('string');
            }
          }
        ),
        { numRuns: 10 }
      );
    });
  });

  describe('Provider Registry', () => {
    /**
     * Property: Registered providers can be retrieved
     */
    test('registered providers can be retrieved', async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.array(providerTypeArb, { minLength: 1, maxLength: 3 }),
          async (providerTypes) => {
            const registry = new PaymentProviderRegistry(mockLogger);
            const uniqueTypes = [...new Set(providerTypes)];
            
            for (const type of uniqueTypes) {
              const provider = createPaymentProvider(type, mockLogger);
              const config: PaymentProviderConfig = {
                name: type,
                credentials: {
                  apiKey: 'test_key',
                  clientId: 'test_client',
                  clientSecret: 'test_secret',
                  consumerKey: 'test_consumer',
                  consumerSecret: 'test_consumer_secret',
                  shortcode: '174379',
                  passkey: 'test_passkey',
                },
                environment: 'sandbox',
              };
              
              await registry.register(provider, config);
            }
            
            // All registered providers should be retrievable
            for (const type of uniqueTypes) {
              const provider = registry.get(type);
              expect(provider).toBeDefined();
              expect(provider?.name).toBe(type);
            }
            
            // List should contain all providers
            const list = registry.list();
            expect(new Set(list)).toEqual(new Set(uniqueTypes));
          }
        ),
        { numRuns: 20 }
      );
    });

    /**
     * Property: Unregistered providers are removed
     */
    test('unregistered providers are removed', async () => {
      await fc.assert(
        fc.asyncProperty(
          providerTypeArb,
          async (providerType) => {
            const registry = new PaymentProviderRegistry(mockLogger);
            const provider = createPaymentProvider(providerType, mockLogger);
            
            const config: PaymentProviderConfig = {
              name: providerType,
              credentials: {
                apiKey: 'test_key',
                clientId: 'test_client',
                clientSecret: 'test_secret',
                consumerKey: 'test_consumer',
                consumerSecret: 'test_consumer_secret',
                shortcode: '174379',
                passkey: 'test_passkey',
              },
              environment: 'sandbox',
            };
            
            await registry.register(provider, config);
            expect(registry.get(providerType)).toBeDefined();
            
            const removed = registry.unregister(providerType);
            expect(removed).toBe(true);
            expect(registry.get(providerType)).toBeUndefined();
          }
        ),
        { numRuns: 20 }
      );
    });

    /**
     * Property: Find by method returns correct providers
     */
    test('find by method returns correct providers', async () => {
      const registry = new PaymentProviderRegistry(mockLogger);
      
      // Register all providers
      for (const type of ['stripe', 'paypal', 'mpesa']) {
        const provider = createPaymentProvider(type, mockLogger);
        const config: PaymentProviderConfig = {
          name: type,
          credentials: {
            apiKey: 'test_key',
            clientId: 'test_client',
            clientSecret: 'test_secret',
            consumerKey: 'test_consumer',
            consumerSecret: 'test_consumer_secret',
            shortcode: '174379',
            passkey: 'test_passkey',
          },
          environment: 'sandbox',
        };
        await registry.register(provider, config);
      }
      
      // Card providers
      const cardProviders = registry.findByMethod('card');
      expect(cardProviders.length).toBeGreaterThan(0);
      for (const p of cardProviders) {
        expect(p.getSupportedPaymentMethods().some(m => m.type === 'card')).toBe(true);
      }
      
      // Mobile money providers
      const mobileProviders = registry.findByMethod('mobile_money');
      expect(mobileProviders.length).toBeGreaterThan(0);
      for (const p of mobileProviders) {
        expect(p.getSupportedPaymentMethods().some(m => m.type === 'mobile_money')).toBe(true);
      }
    });
  });

  describe('Payment Processing', () => {
    /**
     * Property: Stripe processes payments correctly
     */
    test('stripe processes payments', async () => {
      await fc.assert(
        fc.asyncProperty(
          paymentRequestArb,
          async (request) => {
            const provider = new StripeProvider(mockLogger);
            await provider.initialize({
              name: 'stripe',
              credentials: { apiKey: 'sk_test_123' },
            });
            
            const result = await provider.processPayment(request);
            
            expect(result).toHaveProperty('success');
            expect(result).toHaveProperty('paymentId');
            expect(result).toHaveProperty('status');
            expect(typeof result.paymentId).toBe('string');
          }
        ),
        { numRuns: 20 }
      );
    });

    /**
     * Property: PayPal processes payments correctly
     */
    test('paypal processes payments', async () => {
      await fc.assert(
        fc.asyncProperty(
          paymentRequestArb,
          async (request) => {
            const provider = new PayPalProvider(mockLogger);
            await provider.initialize({
              name: 'paypal',
              credentials: {
                clientId: 'test_client',
                clientSecret: 'test_secret',
              },
              environment: 'sandbox',
            });
            
            const result = await provider.processPayment(request);
            
            expect(result).toHaveProperty('success');
            expect(result).toHaveProperty('paymentId');
            expect(result).toHaveProperty('status');
          }
        ),
        { numRuns: 20 }
      );
    });

    /**
     * Property: M-Pesa requires phone number
     */
    test('mpesa requires phone number', async () => {
      const provider = new MPesaProvider(mockLogger);
      await provider.initialize({
        name: 'mpesa',
        credentials: {
          consumerKey: 'test_key',
          consumerSecret: 'test_secret',
          shortcode: '174379',
          passkey: 'test_passkey',
        },
        environment: 'sandbox',
      });
      
      // Without phone number should throw
      await expect(provider.processPayment({
        amount: 100,
        currency: 'KES',
        paymentMethod: { type: 'mobile_money', provider: 'mpesa' },
      })).rejects.toThrow(PaymentError);
      
      // With phone number should succeed
      const result = await provider.processPayment({
        amount: 100,
        currency: 'KES',
        paymentMethod: { type: 'mobile_money', provider: 'mpesa' },
        metadata: { phoneNumber: '254712345678' },
      });
      
      expect(result.paymentId).toBeDefined();
    });
  });

  describe('Amount Formatting', () => {
    /**
     * Property: Amount formatting is consistent
     */
    test('amount formatting preserves value', () => {
      fc.assert(
        fc.property(
          amountArb,
          currencyArb,
          (amount, currency) => {
            const provider = new StripeProvider(mockLogger);
            
            // Access protected methods via any cast for testing
            const formatted = (provider as any).formatAmount(amount, currency);
            const parsed = (provider as any).parseAmount(formatted, currency);
            
            // Should round-trip correctly (within floating point tolerance)
            expect(Math.abs(parsed - amount)).toBeLessThan(0.01);
          }
        ),
        { numRuns: 100 }
      );
    });

    /**
     * Property: Zero-decimal currencies are handled correctly
     */
    test('zero-decimal currencies handled correctly', () => {
      const provider = new StripeProvider(mockLogger);
      
      // JPY is zero-decimal
      const jpyFormatted = (provider as any).formatAmount(1000, 'JPY');
      expect(jpyFormatted).toBe(1000);
      
      const jpyParsed = (provider as any).parseAmount(1000, 'JPY');
      expect(jpyParsed).toBe(1000);
      
      // USD is not zero-decimal
      const usdFormatted = (provider as any).formatAmount(10.50, 'USD');
      expect(usdFormatted).toBe(1050);
      
      const usdParsed = (provider as any).parseAmount(1050, 'USD');
      expect(usdParsed).toBe(10.50);
    });
  });

  describe('Provider Creation', () => {
    /**
     * Property: Unknown provider throws error
     */
    test('unknown provider throws error', () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 1, maxLength: 20 }).filter(s => 
            !['stripe', 'paypal', 'mpesa'].includes(s.toLowerCase())
          ),
          (unknownType) => {
            expect(() => createPaymentProvider(unknownType, mockLogger))
              .toThrow(PaymentError);
          }
        ),
        { numRuns: 20 }
      );
    });

    /**
     * Property: Known providers are created correctly
     */
    test('known providers are created correctly', () => {
      fc.assert(
        fc.property(
          providerTypeArb,
          (providerType) => {
            const provider = createPaymentProvider(providerType, mockLogger);
            expect(provider.name).toBe(providerType);
          }
        ),
        { numRuns: 10 }
      );
    });
  });

  describe('Health Check', () => {
    /**
     * Property: Uninitialized providers report unhealthy
     */
    test('uninitialized providers report unhealthy', async () => {
      await fc.assert(
        fc.asyncProperty(
          providerTypeArb,
          async (providerType) => {
            const provider = createPaymentProvider(providerType, mockLogger);
            
            // Before initialization
            const healthBefore = await provider.healthCheck();
            expect(healthBefore).toBe(false);
          }
        ),
        { numRuns: 10 }
      );
    });

    /**
     * Property: Initialized providers report healthy
     */
    test('initialized providers report healthy', async () => {
      await fc.assert(
        fc.asyncProperty(
          providerTypeArb,
          async (providerType) => {
            const provider = createPaymentProvider(providerType, mockLogger);
            
            const config: PaymentProviderConfig = {
              name: providerType,
              credentials: {
                apiKey: 'test_key',
                clientId: 'test_client',
                clientSecret: 'test_secret',
                consumerKey: 'test_consumer',
                consumerSecret: 'test_consumer_secret',
                shortcode: '174379',
                passkey: 'test_passkey',
              },
              environment: 'sandbox',
            };
            
            await provider.initialize(config);
            
            const healthAfter = await provider.healthCheck();
            expect(healthAfter).toBe(true);
          }
        ),
        { numRuns: 10 }
      );
    });
  });
});
