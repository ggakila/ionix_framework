import { ToolSpec, ToolResult, Logger } from '../types/tool';

export interface MessagingConfig {
  provider: 'whatsapp' | 'slack' | 'telegram';
  apiKey?: string;
  apiSecret?: string;
  webhookSecret?: string;
  baseUrl?: string;
}

export interface MessagePayload {
  to: string;
  text?: string;
  template?: string;
  templateParams?: Record<string, string>;
  attachments?: MessageAttachment[];
}

export interface MessageAttachment {
  type: 'image' | 'document' | 'audio' | 'video';
  url?: string;
  data?: string;
  filename?: string;
  mimeType?: string;
}

export interface IncomingMessage {
  id: string;
  from: string;
  text?: string;
  timestamp: Date;
  platform: string;
  attachments?: MessageAttachment[];
  metadata?: Record<string, unknown>;
}

export const whatsappToolSpec: ToolSpec = {
  name: 'whatsapp',
  version: '1.0.0',
  description: 'Send and receive WhatsApp messages via Business API',
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['send', 'sendTemplate', 'getStatus'],
        description: 'WhatsApp action',
      },
      to: { type: 'string', description: 'Recipient phone number' },
      text: { type: 'string', description: 'Message text' },
      template: { type: 'string', description: 'Template name' },
      templateParams: { type: 'object', description: 'Template parameters' },
      messageId: { type: 'string', description: 'Message ID for status check' },
    },
    required: ['action'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      success: { type: 'boolean' },
      messageId: { type: 'string' },
      status: { type: 'string' },
    },
  },
};

export class WhatsAppTool {
  private config: MessagingConfig;
  private logger: Logger;
  private sentMessages: Map<string, MessagePayload> = new Map();

  constructor(config: MessagingConfig, logger: Logger) {
    this.config = { ...config, provider: 'whatsapp' };
    this.logger = logger;
  }

  async execute(input: {
    action: 'send' | 'sendTemplate' | 'getStatus';
    to?: string;
    text?: string;
    template?: string;
    templateParams?: Record<string, string>;
    messageId?: string;
  }): Promise<ToolResult> {
    try {
      switch (input.action) {
        case 'send':
          return this.sendMessage(input.to!, input.text!);
        case 'sendTemplate':
          return this.sendTemplate(input.to!, input.template!, input.templateParams);
        case 'getStatus':
          return this.getMessageStatus(input.messageId!);
        default:
          return { success: false, error: `Unknown action: ${input.action}` };
      }
    } catch (error) {
      this.logger.error('WhatsApp error', error as Error);
      return { success: false, error: (error as Error).message };
    }
  }


  private async sendMessage(to: string, text: string): Promise<ToolResult> {
    if (!to || !text) {
      return { success: false, error: 'Recipient and text are required' };
    }

    // Validate phone number format
    if (!this.isValidPhoneNumber(to)) {
      return { success: false, error: 'Invalid phone number format' };
    }

    const messageId = `wa_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    // In production, this would call the WhatsApp Business API
    this.sentMessages.set(messageId, { to, text });
    
    this.logger.info('WhatsApp message sent', { messageId, to });
    
    return {
      success: true,
      data: {
        messageId,
        status: 'sent',
        timestamp: new Date().toISOString(),
      },
    };
  }

  private async sendTemplate(
    to: string,
    template: string,
    params?: Record<string, string>
  ): Promise<ToolResult> {
    if (!to || !template) {
      return { success: false, error: 'Recipient and template are required' };
    }

    if (!this.isValidPhoneNumber(to)) {
      return { success: false, error: 'Invalid phone number format' };
    }

    const messageId = `wa_tpl_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    this.sentMessages.set(messageId, { to, template, templateParams: params });
    
    this.logger.info('WhatsApp template sent', { messageId, to, template });
    
    return {
      success: true,
      data: {
        messageId,
        status: 'sent',
        template,
        timestamp: new Date().toISOString(),
      },
    };
  }

  private async getMessageStatus(messageId: string): Promise<ToolResult> {
    if (!messageId) {
      return { success: false, error: 'Message ID is required' };
    }

    const message = this.sentMessages.get(messageId);
    
    if (!message) {
      return { success: false, error: 'Message not found' };
    }

    return {
      success: true,
      data: {
        messageId,
        status: 'delivered',
        to: message.to,
      },
    };
  }

  private isValidPhoneNumber(phone: string): boolean {
    // Basic validation: starts with + and contains only digits
    return /^\+?[1-9]\d{6,14}$/.test(phone.replace(/[\s-]/g, ''));
  }

  getSentMessages(): Map<string, MessagePayload> {
    return new Map(this.sentMessages);
  }

  clearSentMessages(): void {
    this.sentMessages.clear();
  }
}

export const slackToolSpec: ToolSpec = {
  name: 'slack',
  version: '1.0.0',
  description: 'Send messages and interact with Slack workspaces',
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['sendMessage', 'sendBlock', 'updateMessage', 'deleteMessage', 'listChannels'],
        description: 'Slack action',
      },
      channel: { type: 'string', description: 'Channel ID or name' },
      text: { type: 'string', description: 'Message text' },
      blocks: { type: 'array', description: 'Block Kit blocks' },
      messageTs: { type: 'string', description: 'Message timestamp for updates' },
      threadTs: { type: 'string', description: 'Thread timestamp for replies' },
    },
    required: ['action'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      success: { type: 'boolean' },
      messageTs: { type: 'string' },
      channel: { type: 'string' },
    },
  },
};

export class SlackTool {
  private config: MessagingConfig;
  private logger: Logger;
  private messages: Map<string, { channel: string; text: string; blocks?: unknown[] }> = new Map();
  private channels: Map<string, { id: string; name: string }> = new Map();

  constructor(config: MessagingConfig, logger: Logger) {
    this.config = { ...config, provider: 'slack' };
    this.logger = logger;
    
    // Initialize with some default channels for testing
    this.channels.set('general', { id: 'C001', name: 'general' });
    this.channels.set('random', { id: 'C002', name: 'random' });
  }

  async execute(input: {
    action: 'sendMessage' | 'sendBlock' | 'updateMessage' | 'deleteMessage' | 'listChannels';
    channel?: string;
    text?: string;
    blocks?: unknown[];
    messageTs?: string;
    threadTs?: string;
  }): Promise<ToolResult> {
    try {
      switch (input.action) {
        case 'sendMessage':
          return this.sendMessage(input.channel!, input.text!, input.threadTs);
        case 'sendBlock':
          return this.sendBlockMessage(input.channel!, input.blocks!, input.text);
        case 'updateMessage':
          return this.updateMessage(input.channel!, input.messageTs!, input.text!, input.blocks);
        case 'deleteMessage':
          return this.deleteMessage(input.channel!, input.messageTs!);
        case 'listChannels':
          return this.listChannels();
        default:
          return { success: false, error: `Unknown action: ${input.action}` };
      }
    } catch (error) {
      this.logger.error('Slack error', error as Error);
      return { success: false, error: (error as Error).message };
    }
  }

  private async sendMessage(channel: string, text: string, threadTs?: string): Promise<ToolResult> {
    if (!channel || !text) {
      return { success: false, error: 'Channel and text are required' };
    }

    const messageTs = `${Date.now()}.${Math.random().toString(36).substr(2, 6)}`;
    
    this.messages.set(messageTs, { channel, text });
    
    this.logger.info('Slack message sent', { channel, messageTs });
    
    return {
      success: true,
      data: {
        ok: true,
        channel,
        ts: messageTs,
        message: { text },
        threadTs,
      },
    };
  }

  private async sendBlockMessage(
    channel: string,
    blocks: unknown[],
    text?: string
  ): Promise<ToolResult> {
    if (!channel || !blocks || blocks.length === 0) {
      return { success: false, error: 'Channel and blocks are required' };
    }

    const messageTs = `${Date.now()}.${Math.random().toString(36).substr(2, 6)}`;
    
    this.messages.set(messageTs, { channel, text: text || '', blocks });
    
    this.logger.info('Slack block message sent', { channel, messageTs });
    
    return {
      success: true,
      data: {
        ok: true,
        channel,
        ts: messageTs,
        message: { blocks, text },
      },
    };
  }

  private async updateMessage(
    channel: string,
    messageTs: string,
    text: string,
    blocks?: unknown[]
  ): Promise<ToolResult> {
    if (!channel || !messageTs || !text) {
      return { success: false, error: 'Channel, messageTs, and text are required' };
    }

    const existing = this.messages.get(messageTs);
    if (!existing) {
      return { success: false, error: 'Message not found' };
    }

    this.messages.set(messageTs, { channel, text, blocks });
    
    this.logger.info('Slack message updated', { channel, messageTs });
    
    return {
      success: true,
      data: {
        ok: true,
        channel,
        ts: messageTs,
        text,
      },
    };
  }

  private async deleteMessage(channel: string, messageTs: string): Promise<ToolResult> {
    if (!channel || !messageTs) {
      return { success: false, error: 'Channel and messageTs are required' };
    }

    const deleted = this.messages.delete(messageTs);
    
    if (!deleted) {
      return { success: false, error: 'Message not found' };
    }

    this.logger.info('Slack message deleted', { channel, messageTs });
    
    return {
      success: true,
      data: {
        ok: true,
        channel,
        ts: messageTs,
      },
    };
  }

  private async listChannels(): Promise<ToolResult> {
    const channels = Array.from(this.channels.values());
    
    return {
      success: true,
      data: {
        ok: true,
        channels,
      },
    };
  }

  getMessages(): Map<string, { channel: string; text: string; blocks?: unknown[] }> {
    return new Map(this.messages);
  }

  addChannel(id: string, name: string): void {
    this.channels.set(name, { id, name });
  }

  clearMessages(): void {
    this.messages.clear();
  }
}

export const telegramToolSpec: ToolSpec = {
  name: 'telegram',
  version: '1.0.0',
  description: 'Send messages and interact with Telegram via Bot API',
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['sendMessage', 'sendPhoto', 'sendDocument', 'editMessage', 'deleteMessage', 'getUpdates'],
        description: 'Telegram action',
      },
      chatId: { type: 'string', description: 'Chat ID' },
      text: { type: 'string', description: 'Message text' },
      parseMode: { type: 'string', enum: ['HTML', 'Markdown', 'MarkdownV2'], description: 'Parse mode' },
      messageId: { type: 'number', description: 'Message ID for edits/deletes' },
      photo: { type: 'string', description: 'Photo URL or file_id' },
      document: { type: 'string', description: 'Document URL or file_id' },
      caption: { type: 'string', description: 'Media caption' },
      replyMarkup: { type: 'object', description: 'Inline keyboard or reply keyboard' },
    },
    required: ['action'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      success: { type: 'boolean' },
      messageId: { type: 'number' },
      chatId: { type: 'string' },
    },
  },
};

export class TelegramTool {
  private config: MessagingConfig;
  private logger: Logger;
  private messages: Map<number, { chatId: string; text: string; type: string }> = new Map();
  private messageIdCounter = 1;
  private updates: Array<{ updateId: number; message: unknown }> = [];

  constructor(config: MessagingConfig, logger: Logger) {
    this.config = { ...config, provider: 'telegram' };
    this.logger = logger;
  }

  async execute(input: {
    action: 'sendMessage' | 'sendPhoto' | 'sendDocument' | 'editMessage' | 'deleteMessage' | 'getUpdates';
    chatId?: string;
    text?: string;
    parseMode?: 'HTML' | 'Markdown' | 'MarkdownV2';
    messageId?: number;
    photo?: string;
    document?: string;
    caption?: string;
    replyMarkup?: unknown;
  }): Promise<ToolResult> {
    try {
      switch (input.action) {
        case 'sendMessage':
          return this.sendMessage(input.chatId!, input.text!, input.parseMode, input.replyMarkup);
        case 'sendPhoto':
          return this.sendPhoto(input.chatId!, input.photo!, input.caption);
        case 'sendDocument':
          return this.sendDocument(input.chatId!, input.document!, input.caption);
        case 'editMessage':
          return this.editMessage(input.chatId!, input.messageId!, input.text!);
        case 'deleteMessage':
          return this.deleteMessage(input.chatId!, input.messageId!);
        case 'getUpdates':
          return this.getUpdates();
        default:
          return { success: false, error: `Unknown action: ${input.action}` };
      }
    } catch (error) {
      this.logger.error('Telegram error', error as Error);
      return { success: false, error: (error as Error).message };
    }
  }

  private async sendMessage(
    chatId: string,
    text: string,
    parseMode?: string,
    replyMarkup?: unknown
  ): Promise<ToolResult> {
    if (!chatId || !text) {
      return { success: false, error: 'Chat ID and text are required' };
    }

    const messageId = this.messageIdCounter++;
    
    this.messages.set(messageId, { chatId, text, type: 'text' });
    
    this.logger.info('Telegram message sent', { chatId, messageId });
    
    return {
      success: true,
      data: {
        ok: true,
        result: {
          message_id: messageId,
          chat: { id: chatId },
          text,
          date: Math.floor(Date.now() / 1000),
        },
      },
    };
  }

  private async sendPhoto(chatId: string, photo: string, caption?: string): Promise<ToolResult> {
    if (!chatId || !photo) {
      return { success: false, error: 'Chat ID and photo are required' };
    }

    const messageId = this.messageIdCounter++;
    
    this.messages.set(messageId, { chatId, text: caption || '', type: 'photo' });
    
    this.logger.info('Telegram photo sent', { chatId, messageId });
    
    return {
      success: true,
      data: {
        ok: true,
        result: {
          message_id: messageId,
          chat: { id: chatId },
          photo: [{ file_id: photo }],
          caption,
          date: Math.floor(Date.now() / 1000),
        },
      },
    };
  }

  private async sendDocument(chatId: string, document: string, caption?: string): Promise<ToolResult> {
    if (!chatId || !document) {
      return { success: false, error: 'Chat ID and document are required' };
    }

    const messageId = this.messageIdCounter++;
    
    this.messages.set(messageId, { chatId, text: caption || '', type: 'document' });
    
    this.logger.info('Telegram document sent', { chatId, messageId });
    
    return {
      success: true,
      data: {
        ok: true,
        result: {
          message_id: messageId,
          chat: { id: chatId },
          document: { file_id: document },
          caption,
          date: Math.floor(Date.now() / 1000),
        },
      },
    };
  }

  private async editMessage(chatId: string, messageId: number, text: string): Promise<ToolResult> {
    if (!chatId || !messageId || !text) {
      return { success: false, error: 'Chat ID, message ID, and text are required' };
    }

    const existing = this.messages.get(messageId);
    if (!existing || existing.chatId !== chatId) {
      return { success: false, error: 'Message not found' };
    }

    this.messages.set(messageId, { ...existing, text });
    
    this.logger.info('Telegram message edited', { chatId, messageId });
    
    return {
      success: true,
      data: {
        ok: true,
        result: {
          message_id: messageId,
          chat: { id: chatId },
          text,
          edit_date: Math.floor(Date.now() / 1000),
        },
      },
    };
  }

  private async deleteMessage(chatId: string, messageId: number): Promise<ToolResult> {
    if (!chatId || !messageId) {
      return { success: false, error: 'Chat ID and message ID are required' };
    }

    const existing = this.messages.get(messageId);
    if (!existing || existing.chatId !== chatId) {
      return { success: false, error: 'Message not found' };
    }

    this.messages.delete(messageId);
    
    this.logger.info('Telegram message deleted', { chatId, messageId });
    
    return {
      success: true,
      data: {
        ok: true,
        result: true,
      },
    };
  }

  private async getUpdates(): Promise<ToolResult> {
    return {
      success: true,
      data: {
        ok: true,
        result: this.updates,
      },
    };
  }

  // Test helpers
  addUpdate(message: unknown): void {
    this.updates.push({
      updateId: this.updates.length + 1,
      message,
    });
  }

  getMessages(): Map<number, { chatId: string; text: string; type: string }> {
    return new Map(this.messages);
  }

  clearMessages(): void {
    this.messages.clear();
    this.updates = [];
    this.messageIdCounter = 1;
  }
}
