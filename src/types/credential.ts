import { ToolContext } from './tool';

export interface CredentialManager {
  // Credential storage
  setCredential(scope: string, credential: Credential): Promise<void>;
  getCredential(scope: string): Promise<Credential | null>;
  deleteCredential(scope: string): Promise<void>;
  listCredentials(): Promise<string[]>;
  
  // Runtime injection
  injectCredentials(context: ToolContext): Promise<Record<string, unknown>>;
  
  // OAuth2 support
  initiateOAuth2Flow(provider: string, scopes: string[]): Promise<string>;
  completeOAuth2Flow(code: string, state: string): Promise<Credential>;
  refreshToken(credential: OAuth2Credential): Promise<OAuth2Credential>;
}

export interface Credential {
  type: 'api_key' | 'oauth2' | 'basic_auth' | 'custom';
  data: Record<string, unknown>;
  expiresAt?: Date;
  scopes?: string[];
}

export interface OAuth2Credential extends Credential {
  type: 'oauth2';
  data: {
    accessToken: string;
    refreshToken?: string;
    tokenType: string;
    expiresIn?: number;
  };
}

export interface CredentialBackend {
  name: string;
  initialize(config: Record<string, unknown>): Promise<void>;
  store(scope: string, credential: Credential): Promise<void>;
  retrieve(scope: string): Promise<Credential | null>;
  delete(scope: string): Promise<void>;
  list(): Promise<string[]>;
}