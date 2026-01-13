/**
 * WhatsApp Platform Adapter
 */

import { AgentRouter } from '../AgentRouter';
import { BasePlatformAdapter, PlatformMessage } from './BasePlatformAdapter';
import { BasicChatInputSchema, BasicChatOutputSchema } from '../../schema/ChatSchemas';

/**
 * WhatsApp message format (Cloud API)
 */
export interface WhatsAppIncomingMessage {
  from: string;
  id: string;
  timestamp: string;
  type: 'text' | 'image' | 'audio' | 'video' | 'document' | 'location' | 'contacts' | 'interactive';
  text?: { body: string };
  image?: { id: string; caption?: string };
  audio?: { id: string };
  video?: { id: string; caption?: string };
  document?: { id: string; filename?: string; caption?: string };
  location?: { latitude: number; longitude: number; name?: string; address?: string };
  contacts?: Array<{ name: { formatted_name: string }; phones?: Array<{ phone: string }> }>;
  interactive?: { type: string; button_reply?: { id: string; title: string }; list_reply?: { id: string; title: string } };
}

/**
 * WhatsApp outgoing message format
 */
export interface WhatsAppOutgoingMessage {
  messaging_product: 'whatsapp';
  recipient_type: 'individual';
  to: string;
  type: 'text' | 'image' | 'audio' | 'video' | 'document' | 'template' | 'interactive';
  text?: { body: string; preview_url?: boolean };
  image?: { id?: string; link?: string; caption?: string };
  audio?: { id?: string; link?: string };
  video?: { id?: string; link?: string; caption?: string };
  document?: { id?: string; link?: string; filename?: string; caption?: string };
  template?: { name: string; language: { code: string }; components?: unknown[] };
  interactive?: unknown;
}

/**
 * WhatsApp adapter configuration
 */
export interface WhatsAppAdapterConfig {
  sessionTimeout?: number;
  defaultLanguage?: string;
}

/**
 * WhatsApp Platform Adapter
 */
export class WhatsAppAdapter extends BasePlatformAdapter {
  private defaultLanguage: string;

  constructor(router: AgentRouter, config?: WhatsAppAdapterConfig) {
    super(router, { sessionTimeout: config?.sessionTimeout });
    this.defaultLanguage = config?.defaultLanguage ?? 'en';
  }

  /**
   * Convert WhatsApp message to agent input
   */
  toAgentInput(message: PlatformMessage): BasicChatInputSchema {
    return new BasicChatInputSchema({ chat_message: message.content });
  }

  /**
   * Convert agent output to WhatsApp message format
   */
  fromAgentOutput(output: BasicChatOutputSchema, message: PlatformMessage): WhatsAppOutgoingMessage {
    return {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: message.userId,
      type: 'text',
      text: { body: output.chat_message },
    };
  }

  /**
   * Parse incoming WhatsApp webhook payload
   */
  parseIncomingMessage(payload: WhatsAppIncomingMessage, phoneNumberId?: string): PlatformMessage {
    let content = '';
    
    switch (payload.type) {
      case 'text':
        content = payload.text?.body || '';
        break;
      case 'image':
        content = payload.image?.caption || '[Image received]';
        break;
      case 'audio':
        content = '[Audio message received]';
        break;
      case 'video':
        content = payload.video?.caption || '[Video received]';
        break;
      case 'document':
        content = payload.document?.caption || `[Document: ${payload.document?.filename || 'unknown'}]`;
        break;
      case 'location':
        content = `[Location: ${payload.location?.name || ''} ${payload.location?.address || `${payload.location?.latitude}, ${payload.location?.longitude}`}]`;
        break;
      case 'contacts':
        content = `[Contact: ${payload.contacts?.[0]?.name?.formatted_name || 'unknown'}]`;
        break;
      case 'interactive':
        content = payload.interactive?.button_reply?.title || 
                  payload.interactive?.list_reply?.title || 
                  '[Interactive response]';
        break;
      default:
        content = '[Unsupported message type]';
    }

    return {
      platform: 'whatsapp',
      userId: payload.from,
      sessionId: `whatsapp:${payload.from}`,
      content,
      timestamp: new Date(parseInt(payload.timestamp) * 1000),
      metadata: {
        messageId: payload.id,
        messageType: payload.type,
        phoneNumberId,
        rawPayload: payload,
      },
    };
  }

  /**
   * Create a template message
   */
  createTemplateMessage(
    to: string,
    templateName: string,
    languageCode?: string,
    components?: unknown[]
  ): WhatsAppOutgoingMessage {
    return {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'template',
      template: {
        name: templateName,
        language: { code: languageCode || this.defaultLanguage },
        components,
      },
    };
  }

  /**
   * Create an interactive button message
   */
  createButtonMessage(
    to: string,
    bodyText: string,
    buttons: Array<{ id: string; title: string }>
  ): WhatsAppOutgoingMessage {
    return {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: bodyText },
        action: {
          buttons: buttons.map(btn => ({
            type: 'reply',
            reply: { id: btn.id, title: btn.title },
          })),
        },
      },
    };
  }
}
