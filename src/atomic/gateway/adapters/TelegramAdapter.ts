/**
 * Telegram Platform Adapter
 */

import { AgentRouter } from '../AgentRouter';
import { BasePlatformAdapter, PlatformMessage } from './BasePlatformAdapter';
import { BasicChatInputSchema, BasicChatOutputSchema } from '../../schema/ChatSchemas';

/**
 * Telegram incoming update (simplified)
 */
export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

/**
 * Telegram message format
 */
export interface TelegramMessage {
  message_id: number;
  from?: TelegramUser;
  chat: TelegramChat;
  date: number;
  text?: string;
  photo?: TelegramPhotoSize[];
  audio?: TelegramAudio;
  video?: TelegramVideo;
  document?: TelegramDocument;
  location?: TelegramLocation;
  contact?: TelegramContact;
  caption?: string;
  reply_to_message?: TelegramMessage;
}

export interface TelegramUser {
  id: number;
  is_bot: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export interface TelegramChat {
  id: number;
  type: 'private' | 'group' | 'supergroup' | 'channel';
  title?: string;
  username?: string;
  first_name?: string;
  last_name?: string;
}

export interface TelegramPhotoSize {
  file_id: string;
  file_unique_id: string;
  width: number;
  height: number;
  file_size?: number;
}

export interface TelegramAudio {
  file_id: string;
  file_unique_id: string;
  duration: number;
  performer?: string;
  title?: string;
}

export interface TelegramVideo {
  file_id: string;
  file_unique_id: string;
  width: number;
  height: number;
  duration: number;
}

export interface TelegramDocument {
  file_id: string;
  file_unique_id: string;
  file_name?: string;
  mime_type?: string;
}

export interface TelegramLocation {
  longitude: number;
  latitude: number;
}

export interface TelegramContact {
  phone_number: string;
  first_name: string;
  last_name?: string;
  user_id?: number;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
}

/**
 * Telegram outgoing message format
 */
export interface TelegramOutgoingMessage {
  chat_id: number | string;
  text: string;
  parse_mode?: 'HTML' | 'Markdown' | 'MarkdownV2';
  disable_web_page_preview?: boolean;
  disable_notification?: boolean;
  reply_to_message_id?: number;
  reply_markup?: TelegramReplyMarkup;
}

export interface TelegramReplyMarkup {
  inline_keyboard?: Array<Array<{ text: string; callback_data?: string; url?: string }>>;
  keyboard?: Array<Array<{ text: string }>>;
  remove_keyboard?: boolean;
  one_time_keyboard?: boolean;
  resize_keyboard?: boolean;
}

/**
 * Telegram adapter configuration
 */
export interface TelegramAdapterConfig {
  sessionTimeout?: number;
  parseMode?: 'HTML' | 'Markdown' | 'MarkdownV2';
}

/**
 * Telegram Platform Adapter
 */
export class TelegramAdapter extends BasePlatformAdapter {
  private parseMode?: 'HTML' | 'Markdown' | 'MarkdownV2';

  constructor(router: AgentRouter, config?: TelegramAdapterConfig) {
    super(router, { sessionTimeout: config?.sessionTimeout });
    this.parseMode = config?.parseMode;
  }

  /**
   * Convert Telegram message to agent input
   */
  toAgentInput(message: PlatformMessage): BasicChatInputSchema {
    return new BasicChatInputSchema({ chat_message: message.content });
  }

  /**
   * Convert agent output to Telegram message format
   */
  fromAgentOutput(output: BasicChatOutputSchema, message: PlatformMessage): TelegramOutgoingMessage {
    const result: TelegramOutgoingMessage = {
      chat_id: message.userId,
      text: output.chat_message,
    };
    
    if (this.parseMode) {
      result.parse_mode = this.parseMode;
    }
    
    return result;
  }

  /**
   * Parse incoming Telegram update
   */
  parseIncomingUpdate(update: TelegramUpdate): PlatformMessage | null {
    // Handle regular messages
    if (update.message) {
      return this.parseMessage(update.message);
    }
    
    // Handle callback queries (button clicks)
    if (update.callback_query) {
      return this.parseCallbackQuery(update.callback_query);
    }
    
    return null;
  }

  /**
   * Parse a Telegram message
   */
  private parseMessage(message: TelegramMessage): PlatformMessage {
    let content = '';
    
    if (message.text) {
      content = message.text;
    } else if (message.photo) {
      content = message.caption || '[Photo received]';
    } else if (message.audio) {
      content = message.caption || `[Audio: ${message.audio.title || 'unknown'}]`;
    } else if (message.video) {
      content = message.caption || '[Video received]';
    } else if (message.document) {
      content = message.caption || `[Document: ${message.document.file_name || 'unknown'}]`;
    } else if (message.location) {
      content = `[Location: ${message.location.latitude}, ${message.location.longitude}]`;
    } else if (message.contact) {
      content = `[Contact: ${message.contact.first_name} ${message.contact.last_name || ''} - ${message.contact.phone_number}]`;
    } else {
      content = '[Unsupported message type]';
    }

    return {
      platform: 'telegram',
      userId: message.chat.id.toString(),
      sessionId: `telegram:${message.chat.id}`,
      content,
      timestamp: new Date(message.date * 1000),
      metadata: {
        messageId: message.message_id,
        chatType: message.chat.type,
        from: message.from,
        replyToMessageId: message.reply_to_message?.message_id,
      },
    };
  }

  /**
   * Parse a callback query (button click)
   */
  private parseCallbackQuery(query: TelegramCallbackQuery): PlatformMessage {
    return {
      platform: 'telegram',
      userId: query.message?.chat.id.toString() || query.from.id.toString(),
      sessionId: `telegram:${query.message?.chat.id || query.from.id}`,
      content: query.data || '',
      timestamp: new Date(),
      metadata: {
        callbackQueryId: query.id,
        from: query.from,
        isCallback: true,
      },
    };
  }

  /**
   * Create a message with inline keyboard
   */
  createInlineKeyboardMessage(
    chatId: number | string,
    text: string,
    buttons: Array<Array<{ text: string; callbackData?: string; url?: string }>>
  ): TelegramOutgoingMessage {
    return {
      chat_id: chatId,
      text,
      parse_mode: this.parseMode,
      reply_markup: {
        inline_keyboard: buttons.map(row =>
          row.map(btn => ({
            text: btn.text,
            callback_data: btn.callbackData,
            url: btn.url,
          }))
        ),
      },
    };
  }

  /**
   * Create a message with reply keyboard
   */
  createReplyKeyboardMessage(
    chatId: number | string,
    text: string,
    buttons: string[][],
    options?: { oneTime?: boolean; resize?: boolean }
  ): TelegramOutgoingMessage {
    return {
      chat_id: chatId,
      text,
      parse_mode: this.parseMode,
      reply_markup: {
        keyboard: buttons.map(row => row.map(text => ({ text }))),
        one_time_keyboard: options?.oneTime,
        resize_keyboard: options?.resize ?? true,
      },
    };
  }
}
