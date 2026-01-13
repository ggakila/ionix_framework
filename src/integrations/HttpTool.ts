import { ToolSpec, ToolResult, Logger } from '../types/tool';

export interface HttpRequestInput {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
  queryParams?: Record<string, string>;
  timeout?: number;
  followRedirects?: boolean;
  validateStatus?: boolean;
  auth?: {
    type: 'basic' | 'bearer' | 'api_key';
    username?: string;
    password?: string;
    token?: string;
    apiKey?: string;
    apiKeyHeader?: string;
  };
}

export interface HttpResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: unknown;
  duration: number;
}

export const httpToolSpec: ToolSpec = {
  name: 'http',
  version: '1.0.0',
  description: 'Make HTTP requests to external APIs and services',
  inputSchema: {
    type: 'object',
    properties: {
      method: {
        type: 'string',
        enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'],
        description: 'HTTP method',
      },
      url: { type: 'string', description: 'Request URL' },
      headers: {
        type: 'object',
        additionalProperties: { type: 'string' },
        description: 'Request headers',
      },
      body: { description: 'Request body (for POST, PUT, PATCH)' },
      queryParams: {
        type: 'object',
        additionalProperties: { type: 'string' },
        description: 'URL query parameters',
      },
      timeout: { type: 'number', description: 'Request timeout in ms' },
      followRedirects: { type: 'boolean', description: 'Follow redirects' },
      auth: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['basic', 'bearer', 'api_key'] },
          username: { type: 'string' },
          password: { type: 'string' },
          token: { type: 'string' },
          apiKey: { type: 'string' },
          apiKeyHeader: { type: 'string' },
        },
      },
    },
    required: ['method', 'url'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      status: { type: 'number' },
      statusText: { type: 'string' },
      headers: { type: 'object' },
      body: {},
      duration: { type: 'number' },
    },
  },
};

export class HttpTool {
  private logger: Logger;
  private defaultTimeout: number;

  constructor(logger: Logger, defaultTimeout = 30000) {
    this.logger = logger;
    this.defaultTimeout = defaultTimeout;
  }

  async execute(input: HttpRequestInput): Promise<ToolResult> {
    const startTime = Date.now();

    try {
      // Build URL with query params
      const url = this.buildUrl(input.url, input.queryParams);

      // Build headers
      const headers = this.buildHeaders(input.headers, input.auth, input.body);

      // Build request options
      const options: RequestInit = {
        method: input.method,
        headers,
        redirect: input.followRedirects !== false ? 'follow' : 'manual',
      };

      // Add body for methods that support it
      if (['POST', 'PUT', 'PATCH'].includes(input.method) && input.body !== undefined) {
        options.body = typeof input.body === 'string' 
          ? input.body 
          : JSON.stringify(input.body);
      }

      // Create abort controller for timeout
      const controller = new AbortController();
      const timeout = input.timeout || this.defaultTimeout;
      const timeoutId = setTimeout(() => controller.abort(), timeout);
      options.signal = controller.signal;

      this.logger.debug(`HTTP ${input.method} ${url}`, { headers: Object.keys(headers) });

      // Make request
      const response = await fetch(url, options);
      clearTimeout(timeoutId);

      // Parse response
      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        responseHeaders[key] = value;
      });

      let body: unknown;
      const contentType = response.headers.get('content-type') || '';
      
      if (contentType.includes('application/json')) {
        body = await response.json();
      } else if (contentType.includes('text/')) {
        body = await response.text();
      } else {
        body = await response.text();
      }

      const duration = Date.now() - startTime;

      const result: HttpResponse = {
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders,
        body,
        duration,
      };

      // Check status if validation enabled
      if (input.validateStatus !== false && !response.ok) {
        return {
          success: false,
          error: `HTTP ${response.status}: ${response.statusText}`,
          data: result,
        };
      }

      this.logger.debug(`HTTP response: ${response.status}`, { duration });

      return {
        success: true,
        data: result,
      };

    } catch (error) {
      const duration = Date.now() - startTime;
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';

      this.logger.error(`HTTP request failed: ${errorMessage}`, error as Error);

      return {
        success: false,
        error: errorMessage,
        data: {
          status: 0,
          statusText: 'Error',
          headers: {},
          body: null,
          duration,
        },
      };
    }
  }

  private buildUrl(baseUrl: string, queryParams?: Record<string, string>): string {
    if (!queryParams || Object.keys(queryParams).length === 0) {
      return baseUrl;
    }

    const url = new URL(baseUrl);
    for (const [key, value] of Object.entries(queryParams)) {
      url.searchParams.append(key, value);
    }
    return url.toString();
  }

  private buildHeaders(
    customHeaders?: Record<string, string>,
    auth?: HttpRequestInput['auth'],
    body?: unknown
  ): Record<string, string> {
    const headers: Record<string, string> = {
      'User-Agent': 'Ionix/1.0',
      ...customHeaders,
    };

    // Add content-type for JSON body
    if (body !== undefined && typeof body === 'object' && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    // Add authentication
    if (auth) {
      switch (auth.type) {
        case 'basic':
          if (auth.username && auth.password) {
            const credentials = Buffer.from(`${auth.username}:${auth.password}`).toString('base64');
            headers['Authorization'] = `Basic ${credentials}`;
          }
          break;
        case 'bearer':
          if (auth.token) {
            headers['Authorization'] = `Bearer ${auth.token}`;
          }
          break;
        case 'api_key':
          if (auth.apiKey) {
            const headerName = auth.apiKeyHeader || 'X-API-Key';
            headers[headerName] = auth.apiKey;
          }
          break;
      }
    }

    return headers;
  }
}
