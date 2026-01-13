import { createCipheriv, createDecipheriv, randomBytes, scryptSync, CipherGCM, DecipherGCM } from 'crypto';
import { Credential, OAuth2Credential } from '../types/credential';
import { Logger } from '../types/tool';
import { SecurityError, ValidationError, ErrorCodes } from '../types/error';
import { OAuth2Manager, OAuth2ProviderConfig } from './OAuth2Manager';

export interface CredentialStore {
  save(key: string, data: string): Promise<void>;
  load(key: string): Promise<string | null>;
  delete(key: string): Promise<void>;
  list(): Promise<string[]>;
}

export interface CredentialManagerConfig {
  encryptionKey: string;
  store: CredentialStore;
  logger: Logger;
  oauth2Manager?: OAuth2Manager;
}

export class InMemoryCredentialStore implements CredentialStore {
  private store: Map<string, string> = new Map();

  async save(key: string, data: string): Promise<void> {
    this.store.set(key, data);
  }

  async load(key: string): Promise<string | null> {
    return this.store.get(key) || null;
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async list(): Promise<string[]> {
    return Array.from(this.store.keys());
  }

  clear(): void {
    this.store.clear();
  }
}

export class CredentialManager {
  private store: CredentialStore;
  private logger: Logger;
  private encryptionKey: Buffer;
  private algorithm = 'aes-256-gcm';
  private oauth2Manager?: OAuth2Manager;

  constructor(config: CredentialManagerConfig) {
    this.store = config.store;
    this.logger = config.logger;
    this.oauth2Manager = config.oauth2Manager;
    // Derive a 32-byte key from the provided encryption key
    this.encryptionKey = scryptSync(config.encryptionKey, 'ionix-salt', 32);
  }

  setOAuth2Manager(manager: OAuth2Manager): void {
    this.oauth2Manager = manager;
  }

  getOAuth2Manager(): OAuth2Manager | undefined {
    return this.oauth2Manager;
  }

  async setCredential(scope: string, credential: Credential): Promise<void> {
    this.validateCredential(credential);
    this.validateScope(scope);

    const key = this.getScopeKey(scope);
    const encrypted = this.encrypt(JSON.stringify(credential));
    
    await this.store.save(key, encrypted);
    this.logger.info(`Credential stored for scope: ${scope}`, { type: credential.type });
  }

  async getCredential(scope: string): Promise<Credential | null> {
    this.validateScope(scope);

    const key = this.getScopeKey(scope);
    const encrypted = await this.store.load(key);
    
    if (!encrypted) {
      return null;
    }

    try {
      const decrypted = this.decrypt(encrypted);
      const credential = JSON.parse(decrypted) as Credential;

      // Check expiration
      if (credential.expiresAt && new Date(credential.expiresAt) < new Date()) {
        this.logger.warn(`Credential expired for scope: ${scope}`);
        // For OAuth2, try to refresh
        if (credential.type === 'oauth2') {
          return this.handleExpiredOAuth2(scope, credential as OAuth2Credential);
        }
        return null;
      }

      return credential;
    } catch (error) {
      this.logger.error(`Failed to decrypt credential for scope: ${scope}`, error as Error);
      throw new SecurityError('Failed to decrypt credential', ErrorCodes.INVALID_CREDENTIALS);
    }
  }

  async deleteCredential(scope: string): Promise<void> {
    this.validateScope(scope);
    const key = this.getScopeKey(scope);
    await this.store.delete(key);
    this.logger.info(`Credential deleted for scope: ${scope}`);
  }

  async listCredentials(): Promise<string[]> {
    const keys = await this.store.list();
    return keys
      .filter(k => k.startsWith('credential:'))
      .map(k => k.replace('credential:', ''));
  }

  async injectCredentials(scope: string): Promise<Record<string, unknown>> {
    const credential = await this.getCredential(scope);
    
    if (!credential) {
      return {};
    }

    // Return only the data needed for the tool, not the full credential
    return this.extractCredentialData(credential);
  }

  async hasValidCredential(scope: string): Promise<boolean> {
    const credential = await this.getCredential(scope);
    return credential !== null;
  }

  async refreshOAuth2Token(scope: string, providerName?: string): Promise<OAuth2Credential | null> {
    const credential = await this.getCredential(scope);
    
    if (!credential || credential.type !== 'oauth2') {
      return null;
    }

    const oauth2 = credential as OAuth2Credential;
    
    if (!oauth2.data.refreshToken) {
      this.logger.warn(`No refresh token available for scope: ${scope}`);
      return null;
    }

    // If we have an OAuth2Manager and provider name, use it for refresh
    if (this.oauth2Manager && providerName) {
      try {
        const refreshed = await this.oauth2Manager.refreshToken(providerName, oauth2);
        // Store the refreshed credential
        await this.setCredential(scope, refreshed);
        this.logger.info(`OAuth2 token refreshed for scope: ${scope}`);
        return refreshed;
      } catch (error) {
        this.logger.error(`OAuth2 token refresh failed for scope: ${scope}`, error as Error);
        throw error;
      }
    }

    // Fallback: return existing credential if no OAuth2Manager
    this.logger.debug(`OAuth2 token refresh requested for scope: ${scope} (no OAuth2Manager configured)`);
    return oauth2;
  }

  initiateOAuth2Flow(providerName: string, scopes?: string[]): string {
    if (!this.oauth2Manager) {
      throw new ValidationError(
        'OAuth2Manager not configured',
        ErrorCodes.MISSING_CONFIG
      );
    }
    return this.oauth2Manager.initiateFlow(providerName, scopes);
  }

  async completeOAuth2Flow(code: string, state: string, scope: string): Promise<OAuth2Credential> {
    if (!this.oauth2Manager) {
      throw new ValidationError(
        'OAuth2Manager not configured',
        ErrorCodes.MISSING_CONFIG
      );
    }
    
    const credential = await this.oauth2Manager.completeFlow(code, state);
    
    // Store the credential
    await this.setCredential(scope, credential);
    
    return credential;
  }

  registerOAuth2Provider(config: OAuth2ProviderConfig): void {
    if (!this.oauth2Manager) {
      throw new ValidationError(
        'OAuth2Manager not configured',
        ErrorCodes.MISSING_CONFIG
      );
    }
    this.oauth2Manager.registerProvider(config);
  }

  // Private methods

  private encrypt(plaintext: string): string {
    const iv = randomBytes(16);
    const cipher = createCipheriv(this.algorithm, this.encryptionKey, iv) as CipherGCM;
    
    let encrypted = cipher.update(plaintext, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    
    const authTag = cipher.getAuthTag();
    
    // Combine IV + authTag + encrypted data
    return iv.toString('hex') + ':' + authTag.toString('hex') + ':' + encrypted;
  }

  private decrypt(ciphertext: string): string {
    const parts = ciphertext.split(':');
    if (parts.length !== 3) {
      throw new SecurityError('Invalid encrypted data format', ErrorCodes.INVALID_CREDENTIALS);
    }

    const iv = Buffer.from(parts[0], 'hex');
    const authTag = Buffer.from(parts[1], 'hex');
    const encrypted = parts[2];

    const decipher = createDecipheriv(this.algorithm, this.encryptionKey, iv) as DecipherGCM;
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
  }

  private validateCredential(credential: Credential): void {
    if (!credential.type) {
      throw new ValidationError('Credential type is required', ErrorCodes.MISSING_REQUIRED_FIELD);
    }

    const validTypes = ['api_key', 'oauth2', 'basic_auth', 'custom'];
    if (!validTypes.includes(credential.type)) {
      throw new ValidationError(`Invalid credential type: ${credential.type}`, ErrorCodes.INVALID_FORMAT);
    }

    if (!credential.data || typeof credential.data !== 'object') {
      throw new ValidationError('Credential data is required', ErrorCodes.MISSING_REQUIRED_FIELD);
    }

    // Type-specific validation
    switch (credential.type) {
      case 'api_key':
        if (!credential.data.key) {
          throw new ValidationError('API key credential requires key field', ErrorCodes.MISSING_REQUIRED_FIELD);
        }
        break;
      case 'oauth2':
        if (!credential.data.accessToken) {
          throw new ValidationError('OAuth2 credential requires accessToken', ErrorCodes.MISSING_REQUIRED_FIELD);
        }
        break;
      case 'basic_auth':
        if (!credential.data.username || !credential.data.password) {
          throw new ValidationError('Basic auth requires username and password', ErrorCodes.MISSING_REQUIRED_FIELD);
        }
        break;
    }
  }

  private validateScope(scope: string): void {
    if (!scope || typeof scope !== 'string') {
      throw new ValidationError('Scope is required', ErrorCodes.MISSING_REQUIRED_FIELD);
    }

    // Scope format: provider:resource or provider:resource:action
    if (!/^[a-zA-Z][a-zA-Z0-9_-]*(:[a-zA-Z][a-zA-Z0-9_-]*)*$/.test(scope)) {
      throw new ValidationError(
        'Invalid scope format. Use format: provider:resource[:action]',
        ErrorCodes.INVALID_FORMAT
      );
    }
  }

  private getScopeKey(scope: string): string {
    return `credential:${scope}`;
  }

  private extractCredentialData(credential: Credential): Record<string, unknown> {
    switch (credential.type) {
      case 'api_key':
        return { apiKey: credential.data.key };
      case 'oauth2':
        return { 
          accessToken: credential.data.accessToken,
          tokenType: credential.data.tokenType || 'Bearer',
        };
      case 'basic_auth':
        return {
          username: credential.data.username,
          password: credential.data.password,
        };
      case 'custom':
        return credential.data;
      default:
        return {};
    }
  }

  private async handleExpiredOAuth2(
    scope: string, 
    credential: OAuth2Credential
  ): Promise<OAuth2Credential | null> {
    if (!credential.data.refreshToken) {
      await this.deleteCredential(scope);
      return null;
    }

    // Extract provider name from scope if possible (format: provider:resource)
    const parts = scope.split(':');
    const providerName = parts[0];

    // Attempt refresh
    try {
      const refreshed = await this.refreshOAuth2Token(scope, providerName);
      return refreshed;
    } catch (error) {
      this.logger.error(`Failed to refresh expired OAuth2 token for scope: ${scope}`, error as Error);
      await this.deleteCredential(scope);
      return null;
    }
  }
}

export class CredentialScopeResolver {

  static matches(scope: string, pattern: string): boolean {
    // Exact match
    if (scope === pattern) return true;

    // Wildcard match
    if (pattern.endsWith(':*')) {
      const prefix = pattern.slice(0, -2);
      return scope.startsWith(prefix + ':') || scope === prefix;
    }

    return false;
  }

  static findBestMatch(scope: string, availableScopes: string[]): string | null {
    // First try exact match
    if (availableScopes.includes(scope)) {
      return scope;
    }

    // Then try wildcard matches, preferring more specific ones
    const matches = availableScopes
      .filter(s => this.matches(scope, s))
      .sort((a, b) => b.length - a.length);

    return matches[0] || null;
  }

  static parse(scope: string): { provider: string; resource?: string; action?: string } {
    const parts = scope.split(':');
    return {
      provider: parts[0],
      resource: parts[1],
      action: parts[2],
    };
  }
}
