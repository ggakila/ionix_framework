/**
 * Property-Based Tests for Credential Management
 * Feature: ionix-framework, Property 15: Credential Encryption
 * Feature: ionix-framework, Property 17: Credential Scoping
 */

import * as fc from 'fast-check';
import { 
  CredentialManager, 
  InMemoryCredentialStore,
  CredentialScopeResolver 
} from '../../src/credential/CredentialManager';
import { Credential } from '../../src/types/credential';
import { ValidationError, SecurityError } from '../../src/types/error';

describe('Credential Management Properties', () => {
  // Mock logger
  const mockLogger = {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };

  // Arbitrary for valid scopes
  const validScope = fc.array(
    fc.string({ minLength: 1, maxLength: 15 }).filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s)),
    { minLength: 1, maxLength: 3 }
  ).map(parts => parts.join(':'));

  // Arbitrary for API key credentials
  const apiKeyCredential = fc.record({
    type: fc.constant('api_key' as const),
    data: fc.record({
      key: fc.string({ minLength: 10, maxLength: 50 }),
    }),
  });

  // Arbitrary for OAuth2 credentials
  const oauth2Credential = fc.record({
    type: fc.constant('oauth2' as const),
    data: fc.record({
      accessToken: fc.string({ minLength: 20, maxLength: 100 }),
      refreshToken: fc.option(fc.string({ minLength: 20, maxLength: 100 }), { nil: undefined }),
      tokenType: fc.constant('Bearer'),
      expiresIn: fc.option(fc.integer({ min: 3600, max: 86400 }), { nil: undefined }),
    }),
  });

  // Arbitrary for basic auth credentials
  const basicAuthCredential = fc.record({
    type: fc.constant('basic_auth' as const),
    data: fc.record({
      username: fc.string({ minLength: 1, maxLength: 30 }),
      password: fc.string({ minLength: 8, maxLength: 50 }),
    }),
  });

  // Combined credential arbitrary
  const anyCredential = fc.oneof(apiKeyCredential, oauth2Credential, basicAuthCredential);

  describe('Property 15: Credential Encryption', () => {
    it('should encrypt credentials at rest and decrypt correctly', async () => {
      // Feature: ionix-framework, Property 15: Credential Encryption
      await fc.assert(fc.asyncProperty(
        validScope,
        anyCredential,
        fc.string({ minLength: 16, maxLength: 32 }), // encryption key
        async (scope, credential, encryptionKey) => {
          const store = new InMemoryCredentialStore();
          const manager = new CredentialManager({
            encryptionKey,
            store,
            logger: mockLogger,
          });

          // Store credential
          await manager.setCredential(scope, credential as Credential);

          // Verify stored data is encrypted (not plaintext)
          const storedKeys = await store.list();
          expect(storedKeys.length).toBe(1);
          
          const storedData = await store.load(storedKeys[0]);
          expect(storedData).not.toBeNull();
          
          // Stored data should not contain plaintext credential values
          if (credential.type === 'api_key') {
            expect(storedData).not.toContain(credential.data.key);
          } else if (credential.type === 'oauth2') {
            expect(storedData).not.toContain(credential.data.accessToken);
          } else if (credential.type === 'basic_auth') {
            expect(storedData).not.toContain(credential.data.password);
          }

          // Retrieve and verify decryption
          const retrieved = await manager.getCredential(scope);
          expect(retrieved).not.toBeNull();
          expect(retrieved!.type).toBe(credential.type);
          expect(retrieved!.data).toEqual(credential.data);
        }
      ), { numRuns: 30 });
    });

    it('should fail decryption with wrong key', async () => {
      // Feature: ionix-framework, Property 15: Credential Encryption
      await fc.assert(fc.asyncProperty(
        validScope,
        apiKeyCredential,
        fc.string({ minLength: 16, maxLength: 32 }),
        fc.string({ minLength: 16, maxLength: 32 }),
        async (scope, credential, key1, key2) => {
          // Skip if keys are the same
          if (key1 === key2) return;

          const store = new InMemoryCredentialStore();
          
          // Store with first key
          const manager1 = new CredentialManager({
            encryptionKey: key1,
            store,
            logger: mockLogger,
          });
          await manager1.setCredential(scope, credential as Credential);

          // Try to retrieve with different key
          const manager2 = new CredentialManager({
            encryptionKey: key2,
            store,
            logger: mockLogger,
          });

          await expect(manager2.getCredential(scope)).rejects.toThrow(SecurityError);
        }
      ), { numRuns: 20 });
    });

    it('should produce different ciphertext for same credential', async () => {
      // Feature: ionix-framework, Property 15: Credential Encryption
      await fc.assert(fc.asyncProperty(
        apiKeyCredential,
        fc.string({ minLength: 16, maxLength: 32 }),
        async (credential, encryptionKey) => {
          const store1 = new InMemoryCredentialStore();
          const store2 = new InMemoryCredentialStore();
          
          const manager1 = new CredentialManager({
            encryptionKey,
            store: store1,
            logger: mockLogger,
          });
          
          const manager2 = new CredentialManager({
            encryptionKey,
            store: store2,
            logger: mockLogger,
          });

          // Store same credential twice
          await manager1.setCredential('test:scope', credential as Credential);
          await manager2.setCredential('test:scope', credential as Credential);

          // Get stored data
          const data1 = await store1.load('credential:test:scope');
          const data2 = await store2.load('credential:test:scope');

          // Due to random IV, ciphertext should be different
          expect(data1).not.toBe(data2);

          // But both should decrypt to same value
          const retrieved1 = await manager1.getCredential('test:scope');
          const retrieved2 = await manager2.getCredential('test:scope');
          expect(retrieved1).toEqual(retrieved2);
        }
      ), { numRuns: 20 });
    });
  });

  describe('Property 17: Credential Scoping', () => {
    it('should only return credentials for matching scope', async () => {
      // Feature: ionix-framework, Property 17: Credential Scoping
      await fc.assert(fc.asyncProperty(
        fc.array(validScope, { minLength: 2, maxLength: 5 }),
        apiKeyCredential,
        fc.string({ minLength: 16, maxLength: 32 }),
        async (scopes, credential, encryptionKey) => {
          const uniqueScopes = [...new Set(scopes)];
          if (uniqueScopes.length < 2) return;

          const store = new InMemoryCredentialStore();
          const manager = new CredentialManager({
            encryptionKey,
            store,
            logger: mockLogger,
          });

          // Store credential for first scope only
          const targetScope = uniqueScopes[0];
          await manager.setCredential(targetScope, credential as Credential);

          // Should retrieve for target scope
          const retrieved = await manager.getCredential(targetScope);
          expect(retrieved).not.toBeNull();

          // Should not retrieve for other scopes
          for (let i = 1; i < uniqueScopes.length; i++) {
            const otherScope = uniqueScopes[i];
            const otherRetrieved = await manager.getCredential(otherScope);
            expect(otherRetrieved).toBeNull();
          }
        }
      ), { numRuns: 20 });
    });

    it('should correctly match scope patterns', () => {
      // Feature: ionix-framework, Property 17: Credential Scoping
      fc.assert(fc.property(
        validScope,
        (scope) => {
          // Exact match should always work
          expect(CredentialScopeResolver.matches(scope, scope)).toBe(true);

          // Wildcard at provider level
          const parts = scope.split(':');
          if (parts.length > 1) {
            const wildcardPattern = parts[0] + ':*';
            expect(CredentialScopeResolver.matches(scope, wildcardPattern)).toBe(true);
          }

          // Non-matching pattern
          expect(CredentialScopeResolver.matches(scope, 'nonexistent:scope')).toBe(false);
        }
      ), { numRuns: 30 });
    });

    it('should find best matching scope', () => {
      // Feature: ionix-framework, Property 17: Credential Scoping
      fc.assert(fc.property(
        fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s)),
        fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s)),
        fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s)),
        (provider, resource, action) => {
          const fullScope = `${provider}:${resource}:${action}`;
          const resourceScope = `${provider}:${resource}`;
          const providerWildcard = `${provider}:*`;

          // When all are available, should prefer most specific
          const availableAll = [providerWildcard, resourceScope, fullScope];
          expect(CredentialScopeResolver.findBestMatch(fullScope, availableAll)).toBe(fullScope);

          // When only wildcard available
          const availableWildcard = [providerWildcard];
          expect(CredentialScopeResolver.findBestMatch(fullScope, availableWildcard)).toBe(providerWildcard);

          // When none match
          const availableNone = ['other:scope'];
          expect(CredentialScopeResolver.findBestMatch(fullScope, availableNone)).toBeNull();
        }
      ), { numRuns: 30 });
    });

    it('should correctly parse scopes', () => {
      // Feature: ionix-framework, Property 17: Credential Scoping
      fc.assert(fc.property(
        fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s)),
        fc.option(fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s)), { nil: undefined }),
        fc.option(fc.string({ minLength: 1, maxLength: 10 }).filter(s => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s)), { nil: undefined }),
        (provider, resource, action) => {
          let scope = provider;
          let expectedResource = resource;
          let expectedAction = action;
          
          if (resource) {
            scope += ':' + resource;
            if (action) {
              scope += ':' + action;
            } else {
              expectedAction = undefined;
            }
          } else {
            // If no resource, action can't be included
            expectedResource = undefined;
            expectedAction = undefined;
          }

          const parsed = CredentialScopeResolver.parse(scope);
          
          expect(parsed.provider).toBe(provider);
          expect(parsed.resource).toBe(expectedResource);
          expect(parsed.action).toBe(expectedAction);
        }
      ), { numRuns: 30 });
    });
  });

  describe('Credential Validation', () => {
    it('should reject invalid credential types', async () => {
      const store = new InMemoryCredentialStore();
      const manager = new CredentialManager({
        encryptionKey: 'test-encryption-key-123',
        store,
        logger: mockLogger,
      });

      const invalidCredential = {
        type: 'invalid_type' as any,
        data: { key: 'test' },
      };

      await expect(manager.setCredential('test:scope', invalidCredential))
        .rejects.toThrow(ValidationError);
    });

    it('should reject invalid scope formats', async () => {
      const store = new InMemoryCredentialStore();
      const manager = new CredentialManager({
        encryptionKey: 'test-encryption-key-123',
        store,
        logger: mockLogger,
      });

      const validCredential: Credential = {
        type: 'api_key',
        data: { key: 'test-api-key' },
      };

      // Invalid scopes
      const invalidScopes = ['', '123invalid', 'has spaces', 'has.dots'];
      
      for (const scope of invalidScopes) {
        await expect(manager.setCredential(scope, validCredential))
          .rejects.toThrow(ValidationError);
      }
    });

    it('should require necessary fields for each credential type', async () => {
      const store = new InMemoryCredentialStore();
      const manager = new CredentialManager({
        encryptionKey: 'test-encryption-key-123',
        store,
        logger: mockLogger,
      });

      // API key without key field
      await expect(manager.setCredential('test:scope', {
        type: 'api_key',
        data: {},
      })).rejects.toThrow(ValidationError);

      // OAuth2 without accessToken
      await expect(manager.setCredential('test:scope', {
        type: 'oauth2',
        data: { refreshToken: 'token' },
      })).rejects.toThrow(ValidationError);

      // Basic auth without password
      await expect(manager.setCredential('test:scope', {
        type: 'basic_auth',
        data: { username: 'user' },
      })).rejects.toThrow(ValidationError);
    });
  });
});

