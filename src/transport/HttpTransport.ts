import axios, { AxiosInstance, AxiosError } from 'axios';
import { BaseTransport } from './BaseTransport';
import { HttpTransportConfig, AuthConfig } from '../types/transport';
import { ToolSpec, ToolContext, ToolResult } from '../types/tool';
import { TransportError, ErrorCodes } from '../types/error';

export class HttpTransport extends BaseTransport {
  name = 'http';
  private client!: AxiosInstance;
  private httpConfig!: HttpTransportConfig;

  async initialize(config: HttpTransportConfig): Promise<void> {
    await super.initialize(config);
    this.httpConfig = config;

    // Create axios instance
    this.client = axios.create({
      baseURL: config.config.baseUrl,
      timeout: config.config.timeout || 30000,
      headers: this.buildHeaders(config.config.authentication),
    });

    // Add retry interceptor
    this.setupRetryInterceptor(config.config.retries || 3);
  }

  private buildHeaders(auth?: AuthConfig): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (!auth) {
      return headers;
    }

    switch (auth.type) {
      case 'bearer':
        headers['Authorization'] = `Bearer ${auth.credentials.token}`;
        break;
      case 'basic':
        const basicAuth = Buffer.from(
          `${auth.credentials.username}:${auth.credentials.password}`
        ).toString('base64');
        headers['Authorization'] = `Basic ${basicAuth}`;
        break;
      case 'api_key':
        headers[auth.credentials.headerName || 'X-API-Key'] = auth.credentials.key;
        break;
    }

    return headers;
  }

  private setupRetryInterceptor(maxRetries: number): void {
    this.client.interceptors.response.use(
      response => response,
      async error => {
        const config = error.config;
        
        if (!config || !config.retryCount) {
          config.retryCount = 0;
        }

        if (config.retryCount >= maxRetries) {
          return Promise.reject(error);
        }

        // Only retry on network errors or 5xx errors
        if (!error.response || error.response.status >= 500) {
          config.retryCount++;
          
          // Exponential backoff
          const delay = Math.pow(2, config.retryCount) * 1000;
          await new Promise(resolve => setTimeout(resolve, delay));
          
          return this.client(config);
        }

        return Promise.reject(error);
      }
    );
  }

  async execute(tool: string, input: unknown, context: ToolContext): Promise<ToolResult> {
    this.ensureInitialized();

    const startTime = Date.now();

    try {
      const response = await this.client.post(`/tools/${tool}/execute`, {
        input,
        context: {
          executionId: context.executionId,
          workflowId: context.workflowId,
          stepId: context.stepId,
        },
      });

      const toolResult: ToolResult = {
        success: true,
        data: response.data,
        metadata: {
          duration: Date.now() - startTime,
          transport: 'http',
          statusCode: response.status,
        },
      };

      this.logExecution(tool, context, toolResult);
      return toolResult;

    } catch (error) {
      const axiosError = error as AxiosError;
      
      const toolResult = this.createErrorResult(
        axiosError.message,
        {
          duration: Date.now() - startTime,
          transport: 'http',
          statusCode: axiosError.response?.status,
          errorType: axiosError.code,
        }
      );

      this.logExecution(tool, context, toolResult);
      return toolResult;
    }
  }

  async listTools(): Promise<ToolSpec[]> {
    this.ensureInitialized();

    try {
      const response = await this.client.get('/tools');
      return response.data;
    } catch (error) {
      if (this.logger) {
        this.logger.warn('Failed to list tools from HTTP transport', { error });
      }
      return [];
    }
  }

  async healthCheck(): Promise<boolean> {
    if (!this.isInitialized) {
      return false;
    }

    try {
      const response = await this.client.get('/health', { timeout: 5000 });
      return response.status === 200;
    } catch {
      return false;
    }
  }

  updateAuthentication(auth: AuthConfig): void {
    const headers = this.buildHeaders(auth);
    for (const [key, value] of Object.entries(headers)) {
      this.client.defaults.headers.common[key] = value;
    }
  }
}