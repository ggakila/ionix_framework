import { OAuth2Credential, Credential } from '../types/credential';
import { Logger } from '../types/tool';
import { SecurityError, ValidationError, ErrorCodes } from '../types/error';
import { randomBytes, createHash } from 'crypto';

export interface OAuth2ProviderConfig {
  name: string;
  authorizationUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes?: string[];
  additionalParams?: Record<string, string>;
  // Token refresh settings
  refreshThresholdSeconds?: number; // Refresh when token expires within this time
  usesPKCE?: boolean;
}

export interface OAuth2TokenResponse {
  access_token: string;
  token_type: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
}

export interface OAuth2State {
  provider: string;
  scopes: string[];
  redirectUri: string;
  codeVerifier?: string; // For PKCE
  createdAt: Date;
  expiresAt: Date;
}

export interface OAuth2HttpClient {
  post(url: string, data: Record<string, string>, headers?: Record<string, string>): Promise<OAuth2TokenResponse>;
}

export class DefaultOAuth2HttpClient implements OAuth2HttpClient {
  async post(url: string, data: Record<string, string>, headers?: Record<string, string>): Promise<OAuth2TokenResponse> {
    const body = new URLSearchParams(data).toString();
    
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...headers,
      },
      body,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new SecurityError(
        `OAuth2 token request failed: ${response.status} ${errorText}`,
        ErrorCodes.OAUTH2_ERROR
      );
    }

    return response.json() as Promise<OAuth2TokenResponse>;
  }
}

export interface OAuth2ManagerConfig {
  logger: Logger;
  httpClient?: OAuth2HttpClient;
  stateExpirationMinutes?: number;
}

export class OAuth2Manager {
  private providers: Map<string, OAuth2ProviderConfig> = new Map();
  private pendingStates: Map<string, OAuth2State> = new Map();
  private logger: Logger;
  private httpClient: OAuth2HttpClient;
  private stateExpirationMinutes: number;

  constructor(config: OAuth2ManagerConfig) {
    this.logger = config.logger;
    this.httpClient = config.httpClient || new DefaultOAuth2HttpClient();
    this.stateExpirationMinutes = config.stateExpirationMinutes || 10;
  }

  registerProvider(config: OAuth2ProviderConfig): void {
    this.validateProviderConfig(config);
    this.providers.set(config.name, config);
    this.logger.info(`OAuth2 provider registered: ${config.name}`);
  }

  unregisterProvider(name: string): void {
    this.providers.delete(name);
    this.logger.info(`OAuth2 provider unregistered: ${name}`);
  }

  getProvider(name: string): OAuth2ProviderConfig | undefined {
    return this.providers.get(name);
  }

  listProviders(): string[] {
    return Array.from(this.providers.keys());
  }

  initiateFlow(providerName: string, scopes?: string[]): string {
    const provider = this.providers.get(providerName);
    if (!provider) {
      throw new ValidationError(
        `OAuth2 provider not found: ${providerName}`,
        ErrorCodes.PROVIDER_NOT_FOUND
      );
    }

    // Generate state token
    const state = this.generateState();
    
    // Generate PKCE code verifier and challenge if supported
    let codeVerifier: string | undefined;
    let codeChallenge: string | undefined;
    
    if (provider.usesPKCE) {
      codeVerifier = this.generateCodeVerifier();
      codeChallenge = this.generateCodeChallenge(codeVerifier);
    }

    // Store state for verification
    const flowScopes = scopes || provider.scopes || [];
    const stateData: OAuth2State = {
      provider: providerName,
      scopes: flowScopes,
      redirectUri: provider.redirectUri,
      codeVerifier,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + this.stateExpirationMinutes * 60 * 1000),
    };
    this.pendingStates.set(state, stateData);

    // Build authorization URL
    const params = new URLSearchParams({
      client_id: provider.clientId,
      redirect_uri: provider.redirectUri,
      response_type: 'code',
      state,
      scope: flowScopes.join(' '),
      ...provider.additionalParams,
    });

    if (codeChallenge) {
      params.set('code_challenge', codeChallenge);
      params.set('code_challenge_method', 'S256');
    }

    const authUrl = `${provider.authorizationUrl}?${params.toString()}`;
    this.logger.debug(`OAuth2 flow initiated for provider: ${providerName}`, { state });
    
    return authUrl;
  }

  async completeFlow(code: string, state: string): Promise<OAuth2Credential> {
    // Validate state
    const stateData = this.pendingStates.get(state);
    if (!stateData) {
      throw new SecurityError(
        'Invalid or expired OAuth2 state',
        ErrorCodes.INVALID_STATE
      );
    }

    // Check expiration
    if (new Date() > stateData.expiresAt) {
      this.pendingStates.delete(state);
      throw new SecurityError(
        'OAuth2 state has expired',
        ErrorCodes.STATE_EXPIRED
      );
    }

    // Get provider config
    const provider = this.providers.get(stateData.provider);
    if (!provider) {
      this.pendingStates.delete(state);
      throw new ValidationError(
        `OAuth2 provider not found: ${stateData.provider}`,
        ErrorCodes.PROVIDER_NOT_FOUND
      );
    }

    // Exchange code for tokens
    const tokenData: Record<string, string> = {
      grant_type: 'authorization_code',
      code,
      redirect_uri: stateData.redirectUri,
      client_id: provider.clientId,
      client_secret: provider.clientSecret,
    };

    // Add PKCE code verifier if present
    if (stateData.codeVerifier) {
      tokenData.code_verifier = stateData.codeVerifier;
    }

    try {
      const response = await this.httpClient.post(provider.tokenUrl, tokenData);
      
      // Clean up state
      this.pendingStates.delete(state);

      // Build credential
      const credential = this.buildCredential(response, stateData.scopes);
      
      this.logger.info(`OAuth2 flow completed for provider: ${stateData.provider}`);
      return credential;
    } catch (error) {
      this.pendingStates.delete(state);
      this.logger.error(`OAuth2 token exchange failed for provider: ${stateData.provider}`, error as Error);
      throw error;
    }
  }

  async refreshToken(
    providerName: string,
    credential: OAuth2Credential
  ): Promise<OAuth2Credential> {
    const provider = this.providers.get(providerName);
    if (!provider) {
      throw new ValidationError(
        `OAuth2 provider not found: ${providerName}`,
        ErrorCodes.PROVIDER_NOT_FOUND
      );
    }

    if (!credential.data.refreshToken) {
      throw new SecurityError(
        'No refresh token available',
        ErrorCodes.NO_REFRESH_TOKEN
      );
    }

    const tokenData: Record<string, string> = {
      grant_type: 'refresh_token',
      refresh_token: credential.data.refreshToken,
      client_id: provider.clientId,
      client_secret: provider.clientSecret,
    };

    try {
      const response = await this.httpClient.post(provider.tokenUrl, tokenData);
      
      // Build new credential, preserving refresh token if not returned
      const newCredential = this.buildCredential(
        response,
        credential.scopes || [],
        credential.data.refreshToken
      );
      
      this.logger.info(`OAuth2 token refreshed for provider: ${providerName}`);
      return newCredential;
    } catch (error) {
      this.logger.error(`OAuth2 token refresh failed for provider: ${providerName}`, error as Error);
      throw error;
    }
  }

  needsRefresh(credential: OAuth2Credential, thresholdSeconds?: number): boolean {
    if (!credential.expiresAt) {
      return false;
    }

    const threshold = thresholdSeconds || 300; // Default 5 minutes
    const expiresAt = new Date(credential.expiresAt);
    const refreshTime = new Date(expiresAt.getTime() - threshold * 1000);
    
    return new Date() >= refreshTime;
  }

  isExpired(credential: OAuth2Credential): boolean {
    if (!credential.expiresAt) {
      return false;
    }
    return new Date() >= new Date(credential.expiresAt);
  }


  /**
   * Get pending state data (for testing/debugging)
   */
  getPendingState(state: string): OAuth2State | undefined {
    return this.pendingStates.get(state);
  }

  cleanupExpiredStates(): number {
    const now = new Date();
    let cleaned = 0;
    
    for (const [state, data] of this.pendingStates.entries()) {
      if (now > data.expiresAt) {
        this.pendingStates.delete(state);
        cleaned++;
      }
    }
    
    if (cleaned > 0) {
      this.logger.debug(`Cleaned up ${cleaned} expired OAuth2 states`);
    }
    
    return cleaned;
  }

  // Private methods

  private validateProviderConfig(config: OAuth2ProviderConfig): void {
    if (!config.name) {
      throw new ValidationError('Provider name is required', ErrorCodes.MISSING_REQUIRED_FIELD);
    }
    if (!config.authorizationUrl) {
      throw new ValidationError('Authorization URL is required', ErrorCodes.MISSING_REQUIRED_FIELD);
    }
    if (!config.tokenUrl) {
      throw new ValidationError('Token URL is required', ErrorCodes.MISSING_REQUIRED_FIELD);
    }
    if (!config.clientId) {
      throw new ValidationError('Client ID is required', ErrorCodes.MISSING_REQUIRED_FIELD);
    }
    if (!config.clientSecret) {
      throw new ValidationError('Client secret is required', ErrorCodes.MISSING_REQUIRED_FIELD);
    }
    if (!config.redirectUri) {
      throw new ValidationError('Redirect URI is required', ErrorCodes.MISSING_REQUIRED_FIELD);
    }

    // Validate URLs
    try {
      new URL(config.authorizationUrl);
    } catch {
      throw new ValidationError('Invalid authorization URL', ErrorCodes.INVALID_FORMAT);
    }
    try {
      new URL(config.tokenUrl);
    } catch {
      throw new ValidationError('Invalid token URL', ErrorCodes.INVALID_FORMAT);
    }
    try {
      new URL(config.redirectUri);
    } catch {
      throw new ValidationError('Invalid redirect URI', ErrorCodes.INVALID_FORMAT);
    }
  }

  private generateState(): string {
    return randomBytes(32).toString('base64url');
  }

  private generateCodeVerifier(): string {
    return randomBytes(32).toString('base64url');
  }

  private generateCodeChallenge(verifier: string): string {
    return createHash('sha256')
      .update(verifier)
      .digest('base64url');
  }

  private buildCredential(
    response: OAuth2TokenResponse,
    scopes: string[],
    fallbackRefreshToken?: string
  ): OAuth2Credential {
    const expiresAt = response.expires_in
      ? new Date(Date.now() + response.expires_in * 1000)
      : undefined;

    return {
      type: 'oauth2',
      data: {
        accessToken: response.access_token,
        refreshToken: response.refresh_token || fallbackRefreshToken,
        tokenType: response.token_type || 'Bearer',
        expiresIn: response.expires_in,
      },
      expiresAt,
      scopes: response.scope ? response.scope.split(' ') : scopes,
    };
  }
}

export const OAuth2Providers = {

  google: (config: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    scopes?: string[];
  }): OAuth2ProviderConfig => ({
    name: 'google',
    authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri,
    scopes: config.scopes || ['openid', 'email', 'profile'],
    additionalParams: {
      access_type: 'offline',
      prompt: 'consent',
    },
  }),

  github: (config: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    scopes?: string[];
  }): OAuth2ProviderConfig => ({
    name: 'github',
    authorizationUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri,
    scopes: config.scopes || ['read:user', 'user:email'],
  }),

  /**
   * Microsoft/Azure AD OAuth2 configuration
   */
  microsoft: (config: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    tenantId?: string;
    scopes?: string[];
  }): OAuth2ProviderConfig => {
    const tenant = config.tenantId || 'common';
    return {
      name: 'microsoft',
      authorizationUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
      tokenUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: config.redirectUri,
      scopes: config.scopes || ['openid', 'email', 'profile', 'offline_access'],
    };
  },

  slack: (config: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    scopes?: string[];
  }): OAuth2ProviderConfig => ({
    name: 'slack',
    authorizationUrl: 'https://slack.com/oauth/v2/authorize',
    tokenUrl: 'https://slack.com/api/oauth.v2.access',
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri,
    scopes: config.scopes || ['channels:read', 'chat:write'],
  }),

  salesforce: (config: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    instanceUrl?: string;
    scopes?: string[];
  }): OAuth2ProviderConfig => {
    const baseUrl = config.instanceUrl || 'https://login.salesforce.com';
    return {
      name: 'salesforce',
      authorizationUrl: `${baseUrl}/services/oauth2/authorize`,
      tokenUrl: `${baseUrl}/services/oauth2/token`,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: config.redirectUri,
      scopes: config.scopes || ['api', 'refresh_token'],
    };
  },

  custom: (config: OAuth2ProviderConfig): OAuth2ProviderConfig => config,
};

export class OAuth2AutoRefresher {
  private oauth2Manager: OAuth2Manager;
  private refreshCallbacks: Map<string, (credential: OAuth2Credential) => Promise<void>> = new Map();
  private refreshTimers: Map<string, NodeJS.Timeout> = new Map();
  private logger: Logger;

  constructor(oauth2Manager: OAuth2Manager, logger: Logger) {
    this.oauth2Manager = oauth2Manager;
    this.logger = logger;
  }

  startAutoRefresh(
    key: string,
    providerName: string,
    credential: OAuth2Credential,
    onRefresh: (credential: OAuth2Credential) => Promise<void>,
    thresholdSeconds: number = 300
  ): void {
    // Clear any existing timer
    this.stopAutoRefresh(key);

    if (!credential.data.refreshToken) {
      this.logger.warn(`Cannot auto-refresh credential ${key}: no refresh token`);
      return;
    }

    if (!credential.expiresAt) {
      this.logger.warn(`Cannot auto-refresh credential ${key}: no expiration time`);
      return;
    }

    this.refreshCallbacks.set(key, onRefresh);

    // Calculate when to refresh
    const expiresAt = new Date(credential.expiresAt);
    const refreshAt = new Date(expiresAt.getTime() - thresholdSeconds * 1000);
    const delay = Math.max(0, refreshAt.getTime() - Date.now());

    this.logger.debug(`Scheduling auto-refresh for ${key} in ${Math.round(delay / 1000)}s`);

    const timer = setTimeout(async () => {
      try {
        const newCredential = await this.oauth2Manager.refreshToken(providerName, credential);
        const callback = this.refreshCallbacks.get(key);
        if (callback) {
          await callback(newCredential);
        }
        // Schedule next refresh
        this.startAutoRefresh(key, providerName, newCredential, onRefresh, thresholdSeconds);
      } catch (error) {
        this.logger.error(`Auto-refresh failed for ${key}`, error as Error);
        this.stopAutoRefresh(key);
      }
    }, delay);

    this.refreshTimers.set(key, timer);
  }

  stopAutoRefresh(key: string): void {
    const timer = this.refreshTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.refreshTimers.delete(key);
    }
    this.refreshCallbacks.delete(key);
  }

  stopAll(): void {
    for (const timer of this.refreshTimers.values()) {
      clearTimeout(timer);
    }
    this.refreshTimers.clear();
    this.refreshCallbacks.clear();
  }
}
