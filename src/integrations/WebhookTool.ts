import { v4 as uuidv4 } from 'uuid';
import * as http from 'http';
import * as https from 'https';
import * as crypto from 'crypto';
import { ToolSpec, ToolResult, Logger } from '../types/tool';
import { EventEmitter } from 'events';

export interface WebhookConfig {
  id: string;
  path: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'ANY';
  secret?: string;
  headers?: Record<string, string>;
  responseCode?: number;
  responseBody?: unknown;
}

export interface WebhookEvent {
  id: string;
  webhookId: string;
  timestamp: Date;
  method: string;
  path: string;
  headers: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
  ip: string;
}

export interface WebhookSendInput {
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  headers?: Record<string, string>;
  body?: unknown;
  secret?: string;
  signatureHeader?: string;
}

export const webhookToolSpec: ToolSpec = {
  name: 'webhook',
  version: '1.0.0',
  description: 'Send and receive webhooks',
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['send', 'register', 'unregister', 'list'],
        description: 'Webhook action',
      },
      url: { type: 'string', description: 'Webhook URL (for send)' },
      method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'] },
      headers: { type: 'object', additionalProperties: { type: 'string' } },
      body: { description: 'Webhook payload' },
      secret: { type: 'string', description: 'Webhook secret for signing' },
      path: { type: 'string', description: 'Webhook path (for register)' },
    },
    required: ['action'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      success: { type: 'boolean' },
      webhookId: { type: 'string' },
      response: { type: 'object' },
    },
  },
};

export class WebhookManager extends EventEmitter {
  private webhooks: Map<string, WebhookConfig> = new Map();
  private server: http.Server | null = null;
  private logger: Logger;
  private port: number;
  private host: string;

  constructor(logger: Logger, port = 3000, host = '0.0.0.0') {
    super();
    this.logger = logger;
    this.port = port;
    this.host = host;
  }

  async start(): Promise<void> {
    if (this.server) {
      return;
    }

    this.server = http.createServer((req, res) => this.handleRequest(req, res));

    return new Promise((resolve, reject) => {
      this.server!.listen(this.port, this.host, () => {
        this.logger.info(`Webhook server started on ${this.host}:${this.port}`);
        resolve();
      });

      this.server!.on('error', reject);
    });
  }

  async stop(): Promise<void> {
    if (!this.server) {
      return;
    }

    return new Promise((resolve) => {
      this.server!.close(() => {
        this.server = null;
        this.logger.info('Webhook server stopped');
        resolve();
      });
    });
  }

  registerWebhook(config: Omit<WebhookConfig, 'id'>): string {
    const id = uuidv4();
    const webhook: WebhookConfig = { ...config, id };
    this.webhooks.set(id, webhook);
    this.logger.info(`Webhook registered: ${config.path}`, { webhookId: id });
    return id;
  }

  unregisterWebhook(id: string): boolean {
    const deleted = this.webhooks.delete(id);
    if (deleted) {
      this.logger.info(`Webhook unregistered`, { webhookId: id });
    }
    return deleted;
  }

  listWebhooks(): WebhookConfig[] {
    return Array.from(this.webhooks.values());
  }

  private getWebhookByPath(path: string, method: string): WebhookConfig | undefined {
    for (const webhook of this.webhooks.values()) {
      if (webhook.path === path) {
        if (webhook.method === 'ANY' || webhook.method === method) {
          return webhook;
        }
      }
    }
    return undefined;
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url || '/', `http://${req.headers.host}`);
    const path = url.pathname;
    const method = req.method || 'GET';

    // Find matching webhook
    const webhook = this.getWebhookByPath(path, method);

    if (!webhook) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Webhook not found' }));
      return;
    }

    try {
      // Parse body
      const body = await this.parseBody(req);

      // Verify signature if secret is configured
      if (webhook.secret) {
        const signature = req.headers['x-webhook-signature'] as string;
        if (!this.verifySignature(body, webhook.secret, signature)) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid signature' }));
          return;
        }
      }

      // Parse query params
      const query: Record<string, string> = {};
      url.searchParams.forEach((value, key) => {
        query[key] = value;
      });

      // Parse headers
      const headers: Record<string, string> = {};
      for (const [key, value] of Object.entries(req.headers)) {
        if (typeof value === 'string') {
          headers[key] = value;
        }
      }

      // Create event
      const event: WebhookEvent = {
        id: uuidv4(),
        webhookId: webhook.id,
        timestamp: new Date(),
        method,
        path,
        headers,
        query,
        body,
        ip: req.socket.remoteAddress || '',
      };

      // Emit event
      this.emit('webhook', event);
      this.emit(`webhook:${webhook.id}`, event);

      this.logger.debug(`Webhook received: ${path}`, { webhookId: webhook.id, eventId: event.id });

      // Send response
      const responseCode = webhook.responseCode || 200;
      const responseBody = webhook.responseBody || { success: true, eventId: event.id };

      res.writeHead(responseCode, {
        'Content-Type': 'application/json',
        ...webhook.headers,
      });
      res.end(JSON.stringify(responseBody));

    } catch (error) {
      this.logger.error('Webhook handling error', error as Error);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Internal server error' }));
    }
  }

  private parseBody(req: http.IncomingMessage): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];

      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString();
        
        if (!body) {
          resolve(null);
          return;
        }

        const contentType = req.headers['content-type'] || '';
        
        if (contentType.includes('application/json')) {
          try {
            resolve(JSON.parse(body));
          } catch {
            resolve(body);
          }
        } else {
          resolve(body);
        }
      });
      req.on('error', reject);
    });
  }

  private verifySignature(body: unknown, secret: string, signature: string): boolean {
    if (!signature) {
      return false;
    }

    const payload = typeof body === 'string' ? body : JSON.stringify(body);
    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(payload)
      .digest('hex');

    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expectedSignature)
    );
  }
}

export class WebhookSender {
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  async send(input: WebhookSendInput): Promise<ToolResult> {
    try {
      const method = input.method || 'POST';
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'User-Agent': 'Ionix-Webhook/1.0',
        ...input.headers,
      };

      // Add signature if secret provided
      let body: string | undefined;
      if (input.body !== undefined) {
        body = typeof input.body === 'string' ? input.body : JSON.stringify(input.body);

        if (input.secret) {
          const signature = crypto
            .createHmac('sha256', input.secret)
            .update(body)
            .digest('hex');
          
          const signatureHeader = input.signatureHeader || 'X-Webhook-Signature';
          headers[signatureHeader] = signature;
        }
      }

      this.logger.debug(`Sending webhook to ${input.url}`, { method });

      const response = await fetch(input.url, {
        method,
        headers,
        body,
      });

      const responseBody = await response.text();
      let parsedBody: unknown;
      try {
        parsedBody = JSON.parse(responseBody);
      } catch {
        parsedBody = responseBody;
      }

      if (!response.ok) {
        return {
          success: false,
          error: `Webhook failed: ${response.status} ${response.statusText}`,
          data: {
            status: response.status,
            body: parsedBody,
          },
        };
      }

      return {
        success: true,
        data: {
          status: response.status,
          body: parsedBody,
        },
      };

    } catch (error) {
      this.logger.error('Webhook send error', error as Error);
      return {
        success: false,
        error: (error as Error).message,
      };
    }
  }
}
