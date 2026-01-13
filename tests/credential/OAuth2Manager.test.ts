/**
 * Unit Tests for OAuth2 Manager
 * Tests OAuth2 authorization flow handling and token management
 */

import {
  OAuth2Manager,
  OAuth2ProviderConfig,
  OAuth2HttpClient,
  OAuth2TokenResponse,
  OAuth2Providers,
  OAuth2AutoRefresher,
} from '../../src/credential/OAuth2Manager';
import { OAuth2Credential } from '../../src/types/credential';
import { ValidationError, SecurityError } from '../../src/types/error';

describe('OAuth2Manager', () => {
  // Mock logger
  const mockLogger = {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };

  // Mock HTTP client
  const createMockHttpClient = (response: OAuth2TokenResponse): OAuth2HttpClient => ({
    post: jest.fn().mockResolvedValue(response),
  });

  const validProviderConfig: OAuth2ProviderConfig = {
    name: 'test-provider',
    authorizationUrl: 'https://auth.example.com/authorize',
    tokenUrl: 'https://auth.example.com/token',
    clientId: 'test-client-id',
    clientSecret: 'test-client-secret',
    redirectUri: 'https://app.example.com/callback',
    scopes: ['read', 'write'],
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Provider Registration', () => {
    it('should register a valid provider', () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      
      manager.registerProvider(validProviderConfig);
      
      expect(manager.getProvider('test-provider')).toEqual(validProviderConfig);
      expect(manager.listProviders()).toContain('test-provider');
    });

    it('should reject provider without name', () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      const invalidConfig = { ...validProviderConfig, name: '' };
      
      expect(() => manager.registerProvider(invalidConfig)).toThrow(ValidationError);
    });

    it('should reject provider with invalid authorization URL', () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      const invalidConfig = { ...validProviderConfig, authorizationUrl: 'not-a-url' };
      
      expect(() => manager.registerProvider(invalidConfig)).toThrow(ValidationError);
    });

    it('should reject provider with invalid token URL', () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      const invalidConfig = { ...validProviderConfig, tokenUrl: 'not-a-url' };
      
      expect(() => manager.registerProvider(invalidConfig)).toThrow(ValidationError);
    });

    it('should unregister a provider', () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      manager.registerProvider(validProviderConfig);
      
      manager.unregisterProvider('test-provider');
      
      expect(manager.getProvider('test-provider')).toBeUndefined();
    });
  });


  describe('Authorization Flow Initiation', () => {
    it('should generate authorization URL with required parameters', () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      manager.registerProvider(validProviderConfig);
      
      const authUrl = manager.initiateFlow('test-provider');
      const url = new URL(authUrl);
      
      expect(url.origin + url.pathname).toBe('https://auth.example.com/authorize');
      expect(url.searchParams.get('client_id')).toBe('test-client-id');
      expect(url.searchParams.get('redirect_uri')).toBe('https://app.example.com/callback');
      expect(url.searchParams.get('response_type')).toBe('code');
      expect(url.searchParams.get('scope')).toBe('read write');
      expect(url.searchParams.get('state')).toBeTruthy();
    });

    it('should use custom scopes when provided', () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      manager.registerProvider(validProviderConfig);
      
      const authUrl = manager.initiateFlow('test-provider', ['custom:scope']);
      const url = new URL(authUrl);
      
      expect(url.searchParams.get('scope')).toBe('custom:scope');
    });

    it('should throw for unknown provider', () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      
      expect(() => manager.initiateFlow('unknown-provider')).toThrow(ValidationError);
    });

    it('should include PKCE parameters when enabled', () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      const pkceConfig = { ...validProviderConfig, usesPKCE: true };
      manager.registerProvider(pkceConfig);
      
      const authUrl = manager.initiateFlow('test-provider');
      const url = new URL(authUrl);
      
      expect(url.searchParams.get('code_challenge')).toBeTruthy();
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    });

    it('should store state for verification', () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      manager.registerProvider(validProviderConfig);
      
      const authUrl = manager.initiateFlow('test-provider');
      const url = new URL(authUrl);
      const state = url.searchParams.get('state')!;
      
      const stateData = manager.getPendingState(state);
      expect(stateData).toBeDefined();
      expect(stateData!.provider).toBe('test-provider');
      expect(stateData!.scopes).toEqual(['read', 'write']);
    });
  });

  describe('Authorization Flow Completion', () => {
    it('should exchange code for tokens', async () => {
      const mockResponse: OAuth2TokenResponse = {
        access_token: 'test-access-token',
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: 'test-refresh-token',
      };
      const mockHttpClient = createMockHttpClient(mockResponse);
      
      const manager = new OAuth2Manager({ 
        logger: mockLogger,
        httpClient: mockHttpClient,
      });
      manager.registerProvider(validProviderConfig);
      
      const authUrl = manager.initiateFlow('test-provider');
      const url = new URL(authUrl);
      const state = url.searchParams.get('state')!;
      
      const credential = await manager.completeFlow('auth-code', state);
      
      expect(credential.type).toBe('oauth2');
      expect(credential.data.accessToken).toBe('test-access-token');
      expect(credential.data.refreshToken).toBe('test-refresh-token');
      expect(credential.data.tokenType).toBe('Bearer');
      expect(credential.expiresAt).toBeDefined();
    });

    it('should reject invalid state', async () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      manager.registerProvider(validProviderConfig);
      
      await expect(manager.completeFlow('auth-code', 'invalid-state'))
        .rejects.toThrow(SecurityError);
    });

    it('should reject expired state', async () => {
      const mockHttpClient = createMockHttpClient({
        access_token: 'token',
        token_type: 'Bearer',
      });
      
      const manager = new OAuth2Manager({ 
        logger: mockLogger,
        httpClient: mockHttpClient,
        stateExpirationMinutes: 0.0001, // Very short expiration (6ms)
      });
      manager.registerProvider(validProviderConfig);
      
      const authUrl = manager.initiateFlow('test-provider');
      const url = new URL(authUrl);
      const state = url.searchParams.get('state')!;
      
      // Wait for expiration
      await new Promise(resolve => setTimeout(resolve, 20));
      
      await expect(manager.completeFlow('auth-code', state))
        .rejects.toThrow(SecurityError);
    });

    it('should include PKCE code verifier when present', async () => {
      const mockResponse: OAuth2TokenResponse = {
        access_token: 'test-access-token',
        token_type: 'Bearer',
      };
      const mockHttpClient = createMockHttpClient(mockResponse);
      
      const manager = new OAuth2Manager({ 
        logger: mockLogger,
        httpClient: mockHttpClient,
      });
      const pkceConfig = { ...validProviderConfig, usesPKCE: true };
      manager.registerProvider(pkceConfig);
      
      const authUrl = manager.initiateFlow('test-provider');
      const url = new URL(authUrl);
      const state = url.searchParams.get('state')!;
      
      await manager.completeFlow('auth-code', state);
      
      expect(mockHttpClient.post).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ code_verifier: expect.any(String) })
      );
    });
  });


  describe('Token Refresh', () => {
    it('should refresh token successfully', async () => {
      const mockResponse: OAuth2TokenResponse = {
        access_token: 'new-access-token',
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: 'new-refresh-token',
      };
      const mockHttpClient = createMockHttpClient(mockResponse);
      
      const manager = new OAuth2Manager({ 
        logger: mockLogger,
        httpClient: mockHttpClient,
      });
      manager.registerProvider(validProviderConfig);
      
      const oldCredential: OAuth2Credential = {
        type: 'oauth2',
        data: {
          accessToken: 'old-access-token',
          refreshToken: 'old-refresh-token',
          tokenType: 'Bearer',
        },
      };
      
      const newCredential = await manager.refreshToken('test-provider', oldCredential);
      
      expect(newCredential.data.accessToken).toBe('new-access-token');
      expect(newCredential.data.refreshToken).toBe('new-refresh-token');
    });

    it('should preserve old refresh token if not returned', async () => {
      const mockResponse: OAuth2TokenResponse = {
        access_token: 'new-access-token',
        token_type: 'Bearer',
        expires_in: 3600,
        // No refresh_token in response
      };
      const mockHttpClient = createMockHttpClient(mockResponse);
      
      const manager = new OAuth2Manager({ 
        logger: mockLogger,
        httpClient: mockHttpClient,
      });
      manager.registerProvider(validProviderConfig);
      
      const oldCredential: OAuth2Credential = {
        type: 'oauth2',
        data: {
          accessToken: 'old-access-token',
          refreshToken: 'old-refresh-token',
          tokenType: 'Bearer',
        },
      };
      
      const newCredential = await manager.refreshToken('test-provider', oldCredential);
      
      expect(newCredential.data.refreshToken).toBe('old-refresh-token');
    });

    it('should throw for unknown provider', async () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      
      const credential: OAuth2Credential = {
        type: 'oauth2',
        data: {
          accessToken: 'token',
          refreshToken: 'refresh',
          tokenType: 'Bearer',
        },
      };
      
      await expect(manager.refreshToken('unknown', credential))
        .rejects.toThrow(ValidationError);
    });

    it('should throw when no refresh token available', async () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      manager.registerProvider(validProviderConfig);
      
      const credential: OAuth2Credential = {
        type: 'oauth2',
        data: {
          accessToken: 'token',
          tokenType: 'Bearer',
          // No refreshToken
        },
      };
      
      await expect(manager.refreshToken('test-provider', credential))
        .rejects.toThrow(SecurityError);
    });
  });

  describe('Token Expiration Checks', () => {
    it('should detect token needing refresh', () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      
      const credential: OAuth2Credential = {
        type: 'oauth2',
        data: {
          accessToken: 'token',
          tokenType: 'Bearer',
        },
        expiresAt: new Date(Date.now() + 60 * 1000), // Expires in 1 minute
      };
      
      // With 5 minute threshold, should need refresh
      expect(manager.needsRefresh(credential, 300)).toBe(true);
      
      // With 30 second threshold, should not need refresh
      expect(manager.needsRefresh(credential, 30)).toBe(false);
    });

    it('should detect expired token', () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      
      const expiredCredential: OAuth2Credential = {
        type: 'oauth2',
        data: {
          accessToken: 'token',
          tokenType: 'Bearer',
        },
        expiresAt: new Date(Date.now() - 1000), // Expired 1 second ago
      };
      
      const validCredential: OAuth2Credential = {
        type: 'oauth2',
        data: {
          accessToken: 'token',
          tokenType: 'Bearer',
        },
        expiresAt: new Date(Date.now() + 3600 * 1000), // Expires in 1 hour
      };
      
      expect(manager.isExpired(expiredCredential)).toBe(true);
      expect(manager.isExpired(validCredential)).toBe(false);
    });

    it('should handle credentials without expiration', () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      
      const credential: OAuth2Credential = {
        type: 'oauth2',
        data: {
          accessToken: 'token',
          tokenType: 'Bearer',
        },
        // No expiresAt
      };
      
      expect(manager.needsRefresh(credential)).toBe(false);
      expect(manager.isExpired(credential)).toBe(false);
    });
  });

  describe('State Cleanup', () => {
    it('should clean up expired states', async () => {
      const manager = new OAuth2Manager({ 
        logger: mockLogger,
        stateExpirationMinutes: 0.0001, // Very short expiration (6ms)
      });
      manager.registerProvider(validProviderConfig);
      
      // Create some states
      manager.initiateFlow('test-provider');
      manager.initiateFlow('test-provider');
      
      // Wait for expiration
      await new Promise(resolve => setTimeout(resolve, 20));
      
      const cleaned = manager.cleanupExpiredStates();
      
      expect(cleaned).toBe(2);
    });
  });


  describe('OAuth2 Provider Presets', () => {
    it('should create Google provider config', () => {
      const config = OAuth2Providers.google({
        clientId: 'google-client-id',
        clientSecret: 'google-client-secret',
        redirectUri: 'https://app.example.com/callback',
      });
      
      expect(config.name).toBe('google');
      expect(config.authorizationUrl).toContain('accounts.google.com');
      expect(config.tokenUrl).toContain('googleapis.com');
      expect(config.additionalParams?.access_type).toBe('offline');
    });

    it('should create GitHub provider config', () => {
      const config = OAuth2Providers.github({
        clientId: 'github-client-id',
        clientSecret: 'github-client-secret',
        redirectUri: 'https://app.example.com/callback',
      });
      
      expect(config.name).toBe('github');
      expect(config.authorizationUrl).toContain('github.com');
    });

    it('should create Microsoft provider config', () => {
      const config = OAuth2Providers.microsoft({
        clientId: 'ms-client-id',
        clientSecret: 'ms-client-secret',
        redirectUri: 'https://app.example.com/callback',
        tenantId: 'my-tenant',
      });
      
      expect(config.name).toBe('microsoft');
      expect(config.authorizationUrl).toContain('my-tenant');
    });

    it('should create Slack provider config', () => {
      const config = OAuth2Providers.slack({
        clientId: 'slack-client-id',
        clientSecret: 'slack-client-secret',
        redirectUri: 'https://app.example.com/callback',
      });
      
      expect(config.name).toBe('slack');
      expect(config.authorizationUrl).toContain('slack.com');
    });

    it('should create Salesforce provider config', () => {
      const config = OAuth2Providers.salesforce({
        clientId: 'sf-client-id',
        clientSecret: 'sf-client-secret',
        redirectUri: 'https://app.example.com/callback',
      });
      
      expect(config.name).toBe('salesforce');
      expect(config.authorizationUrl).toContain('salesforce.com');
    });

    it('should pass through custom provider config', () => {
      const customConfig: OAuth2ProviderConfig = {
        name: 'custom',
        authorizationUrl: 'https://custom.example.com/auth',
        tokenUrl: 'https://custom.example.com/token',
        clientId: 'custom-id',
        clientSecret: 'custom-secret',
        redirectUri: 'https://app.example.com/callback',
      };
      
      const config = OAuth2Providers.custom(customConfig);
      
      expect(config).toEqual(customConfig);
    });
  });

  describe('OAuth2AutoRefresher', () => {
    it('should schedule auto-refresh', async () => {
      jest.useFakeTimers();
      
      const mockResponse: OAuth2TokenResponse = {
        access_token: 'new-token',
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: 'new-refresh',
      };
      const mockHttpClient = createMockHttpClient(mockResponse);
      
      const manager = new OAuth2Manager({ 
        logger: mockLogger,
        httpClient: mockHttpClient,
      });
      manager.registerProvider(validProviderConfig);
      
      const refresher = new OAuth2AutoRefresher(manager, mockLogger);
      const onRefresh = jest.fn();
      
      const credential: OAuth2Credential = {
        type: 'oauth2',
        data: {
          accessToken: 'old-token',
          refreshToken: 'old-refresh',
          tokenType: 'Bearer',
        },
        expiresAt: new Date(Date.now() + 400 * 1000), // Expires in 400 seconds
      };
      
      refresher.startAutoRefresh('test-key', 'test-provider', credential, onRefresh, 300);
      
      // Fast-forward past the refresh time (400 - 300 = 100 seconds)
      jest.advanceTimersByTime(101 * 1000);
      
      // Allow async operations to complete
      await Promise.resolve();
      
      // Cleanup
      refresher.stopAll();
      jest.useRealTimers();
    });

    it('should stop auto-refresh', () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      const refresher = new OAuth2AutoRefresher(manager, mockLogger);
      
      const credential: OAuth2Credential = {
        type: 'oauth2',
        data: {
          accessToken: 'token',
          refreshToken: 'refresh',
          tokenType: 'Bearer',
        },
        expiresAt: new Date(Date.now() + 3600 * 1000),
      };
      
      refresher.startAutoRefresh('test-key', 'test-provider', credential, jest.fn());
      refresher.stopAutoRefresh('test-key');
      
      // Should not throw
      refresher.stopAll();
    });

    it('should warn when no refresh token available', () => {
      const manager = new OAuth2Manager({ logger: mockLogger });
      const refresher = new OAuth2AutoRefresher(manager, mockLogger);
      
      const credential: OAuth2Credential = {
        type: 'oauth2',
        data: {
          accessToken: 'token',
          tokenType: 'Bearer',
          // No refreshToken
        },
        expiresAt: new Date(Date.now() + 3600 * 1000),
      };
      
      refresher.startAutoRefresh('test-key', 'test-provider', credential, jest.fn());
      
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining('no refresh token')
      );
    });
  });
});
