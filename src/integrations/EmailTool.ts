import { ToolSpec, ToolResult, Logger } from '../types/tool';

export interface EmailConfig {
  smtp?: {
    host: string;
    port: number;
    secure?: boolean;
    auth?: {
      user: string;
      pass: string;
    };
  };
  imap?: {
    host: string;
    port: number;
    secure?: boolean;
    auth: {
      user: string;
      pass: string;
    };
  };
  from?: string;
}

export interface EmailMessage {
  from?: string;
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  subject: string;
  text?: string;
  html?: string;
  attachments?: EmailAttachment[];
  headers?: Record<string, string>;
  replyTo?: string;
}

export interface EmailAttachment {
  filename: string;
  content: string | Buffer;
  contentType?: string;
  encoding?: 'base64' | 'utf8';
}

export interface ReceivedEmail {
  id: string;
  from: string;
  to: string[];
  subject: string;
  text?: string;
  html?: string;
  date: Date;
  attachments?: EmailAttachment[];
  headers: Record<string, string>;
}

export const emailToolSpec: ToolSpec = {
  name: 'email',
  version: '1.0.0',
  description: 'Send and receive emails via SMTP/IMAP',
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['send', 'fetch', 'search'],
        description: 'Email action',
      },
      to: {
        oneOf: [
          { type: 'string' },
          { type: 'array', items: { type: 'string' } },
        ],
        description: 'Recipient email address(es)',
      },
      cc: {
        oneOf: [
          { type: 'string' },
          { type: 'array', items: { type: 'string' } },
        ],
        description: 'CC recipients',
      },
      bcc: {
        oneOf: [
          { type: 'string' },
          { type: 'array', items: { type: 'string' } },
        ],
        description: 'BCC recipients',
      },
      subject: { type: 'string', description: 'Email subject' },
      text: { type: 'string', description: 'Plain text body' },
      html: { type: 'string', description: 'HTML body' },
      attachments: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            filename: { type: 'string' },
            content: { type: 'string' },
            contentType: { type: 'string' },
          },
        },
      },
      folder: { type: 'string', description: 'IMAP folder (for fetch)' },
      limit: { type: 'number', description: 'Max emails to fetch' },
      query: { type: 'string', description: 'Search query' },
    },
    required: ['action'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      success: { type: 'boolean' },
      messageId: { type: 'string' },
      emails: { type: 'array' },
    },
  },
};

export class EmailTool {
  private config: EmailConfig;
  private logger: Logger;
  private sentEmails: EmailMessage[] = [];
  private mockInbox: ReceivedEmail[] = [];

  constructor(config: EmailConfig, logger: Logger) {
    this.config = config;
    this.logger = logger;
  }

  async execute(input: {
    action: 'send' | 'fetch' | 'search';
    to?: string | string[];
    cc?: string | string[];
    bcc?: string | string[];
    subject?: string;
    text?: string;
    html?: string;
    attachments?: EmailAttachment[];
    folder?: string;
    limit?: number;
    query?: string;
  }): Promise<ToolResult> {
    try {
      switch (input.action) {
        case 'send':
          return this.sendEmail(input as EmailMessage);
        case 'fetch':
          return this.fetchEmails(input.folder, input.limit);
        case 'search':
          return this.searchEmails(input.query || '', input.folder, input.limit);
        default:
          return { success: false, error: `Unknown action: ${input.action}` };
      }
    } catch (error) {
      this.logger.error('Email error', error as Error);
      return {
        success: false,
        error: (error as Error).message,
      };
    }
  }

  async sendEmail(message: EmailMessage): Promise<ToolResult> {
    // Validate required fields
    if (!message.to) {
      return { success: false, error: 'Recipient (to) is required' };
    }
    if (!message.subject) {
      return { success: false, error: 'Subject is required' };
    }
    if (!message.text && !message.html) {
      return { success: false, error: 'Email body (text or html) is required' };
    }

    // Validate email addresses
    const recipients = Array.isArray(message.to) ? message.to : [message.to];
    for (const email of recipients) {
      if (!this.isValidEmail(email)) {
        return { success: false, error: `Invalid email address: ${email}` };
      }
    }

    // In production, this would use nodemailer
    // For now, we simulate sending
    const messageId = `<${Date.now()}.${Math.random().toString(36).slice(2)}@ionix>`;

    this.logger.info(`Sending email to ${recipients.join(', ')}`, {
      subject: message.subject,
      messageId,
    });

    // Store for testing
    this.sentEmails.push(message);

    // Simulate SMTP send
    if (this.config.smtp) {
      // In production: use nodemailer
      this.logger.debug(`SMTP: ${this.config.smtp.host}:${this.config.smtp.port}`);
    }

    return {
      success: true,
      data: {
        messageId,
        accepted: recipients,
        rejected: [],
      },
    };
  }

  async fetchEmails(folder = 'INBOX', limit = 10): Promise<ToolResult> {
    this.logger.info(`Fetching emails from ${folder}`, { limit });

    // In production, this would use imap
    if (this.config.imap) {
      // In production: use imap library
      this.logger.debug(`IMAP: ${this.config.imap.host}:${this.config.imap.port}`);
    }

    // Return mock data for testing
    const emails = this.mockInbox.slice(0, limit);

    return {
      success: true,
      data: {
        folder,
        count: emails.length,
        emails,
      },
    };
  }

  async searchEmails(query: string, folder = 'INBOX', limit = 10): Promise<ToolResult> {
    this.logger.info(`Searching emails: ${query}`, { folder, limit });

    // In production, this would use IMAP SEARCH
    const results = this.mockInbox.filter(email => {
      const searchText = `${email.subject} ${email.from} ${email.text || ''}`.toLowerCase();
      return searchText.includes(query.toLowerCase());
    }).slice(0, limit);

    return {
      success: true,
      data: {
        query,
        folder,
        count: results.length,
        emails: results,
      },
    };
  }

  addMockEmail(email: ReceivedEmail): void {
    this.mockInbox.push(email);
  }

  getSentEmails(): EmailMessage[] {
    return [...this.sentEmails];
  }

  clearSentEmails(): void {
    this.sentEmails = [];
  }

  private isValidEmail(email: string): boolean {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }
}

export class EmailTemplateEngine {
  private templates: Map<string, { subject: string; text?: string; html?: string }> = new Map();

  registerTemplate(
    name: string,
    template: { subject: string; text?: string; html?: string }
  ): void {
    this.templates.set(name, template);
  }

  render(
    templateName: string,
    variables: Record<string, string>
  ): { subject: string; text?: string; html?: string } | null {
    const template = this.templates.get(templateName);
    if (!template) {
      return null;
    }

    const render = (str: string): string => {
      return str.replace(/\{\{(\w+)\}\}/g, (_, key) => variables[key] || '');
    };

    return {
      subject: render(template.subject),
      text: template.text ? render(template.text) : undefined,
      html: template.html ? render(template.html) : undefined,
    };
  }

  listTemplates(): string[] {
    return Array.from(this.templates.keys());
  }
}
