/**
 * Slack Platform Adapter
 */

import { AgentRouter } from '../AgentRouter';
import { BasePlatformAdapter, PlatformMessage } from './BasePlatformAdapter';
import { BasicChatInputSchema, BasicChatOutputSchema } from '../../schema/ChatSchemas';

/**
 * Slack event types
 */
export interface SlackEvent {
  type: string;
  event_ts: string;
  user?: string;
  channel?: string;
  text?: string;
  ts?: string;
  thread_ts?: string;
  bot_id?: string;
  files?: SlackFile[];
  blocks?: SlackBlock[];
}

export interface SlackFile {
  id: string;
  name: string;
  mimetype: string;
  url_private?: string;
}

export interface SlackBlock {
  type: string;
  block_id?: string;
  text?: { type: string; text: string };
  elements?: unknown[];
}

/**
 * Slack message event
 */
export interface SlackMessageEvent extends SlackEvent {
  type: 'message';
  subtype?: string;
  channel: string;
  user: string;
  text: string;
  ts: string;
}

/**
 * Slack app mention event
 */
export interface SlackAppMentionEvent extends SlackEvent {
  type: 'app_mention';
  channel: string;
  user: string;
  text: string;
  ts: string;
}

/**
 * Slack outgoing message format
 */
export interface SlackOutgoingMessage {
  channel: string;
  text: string;
  thread_ts?: string;
  mrkdwn?: boolean;
  blocks?: SlackBlock[];
  attachments?: SlackAttachment[];
  unfurl_links?: boolean;
  unfurl_media?: boolean;
}

export interface SlackAttachment {
  color?: string;
  fallback?: string;
  title?: string;
  title_link?: string;
  text?: string;
  fields?: Array<{ title: string; value: string; short?: boolean }>;
  footer?: string;
  ts?: number;
}

/**
 * Slack interactive payload (button clicks, etc.)
 */
export interface SlackInteractivePayload {
  type: 'block_actions' | 'view_submission' | 'shortcut';
  user: { id: string; username: string; name: string };
  channel?: { id: string; name: string };
  message?: { ts: string; text: string };
  actions?: Array<{ action_id: string; value?: string; selected_option?: { value: string } }>;
  trigger_id?: string;
  response_url?: string;
}

/**
 * Slack adapter configuration
 */
export interface SlackAdapterConfig {
  sessionTimeout?: number;
  botUserId?: string;
  replyInThread?: boolean;
}

/**
 * Slack Platform Adapter
 */
export class SlackAdapter extends BasePlatformAdapter {
  private botUserId?: string;
  private replyInThread: boolean;

  constructor(router: AgentRouter, config?: SlackAdapterConfig) {
    super(router, { sessionTimeout: config?.sessionTimeout });
    this.botUserId = config?.botUserId;
    this.replyInThread = config?.replyInThread ?? false;
  }

  /**
   * Convert Slack message to agent input
   */
  toAgentInput(message: PlatformMessage): BasicChatInputSchema {
    // Remove bot mention from the message if present
    let content = message.content;
    if (this.botUserId) {
      content = content.replace(new RegExp(`<@${this.botUserId}>\\s*`, 'g'), '').trim();
    }
    return new BasicChatInputSchema({ chat_message: content });
  }

  /**
   * Convert agent output to Slack message format
   */
  fromAgentOutput(output: BasicChatOutputSchema, message: PlatformMessage): SlackOutgoingMessage {
    const result: SlackOutgoingMessage = {
      channel: message.metadata?.channel as string || message.userId,
      text: output.chat_message,
    };
    
    // Reply in thread if configured or if original message was in a thread
    if (this.replyInThread || message.metadata?.threadTs) {
      result.thread_ts = (message.metadata?.threadTs as string) || (message.metadata?.ts as string);
    }
    
    return result;
  }

  /**
   * Parse incoming Slack event
   */
  parseIncomingEvent(event: SlackMessageEvent | SlackAppMentionEvent): PlatformMessage | null {
    // Ignore bot messages
    if ((event as any).bot_id || (event as SlackMessageEvent).subtype === 'bot_message') {
      return null;
    }

    // Determine session ID based on thread or channel
    const sessionId = event.thread_ts 
      ? `slack:${event.channel}:${event.thread_ts}`
      : `slack:${event.channel}:${event.user}`;

    return {
      platform: 'slack',
      userId: event.user,
      sessionId,
      content: event.text,
      timestamp: new Date(parseFloat(event.ts) * 1000),
      metadata: {
        channel: event.channel,
        ts: event.ts,
        threadTs: event.thread_ts,
        eventType: event.type,
      },
    };
  }

  /**
   * Parse interactive payload (button clicks, etc.)
   */
  parseInteractivePayload(payload: SlackInteractivePayload): PlatformMessage | null {
    if (!payload.channel || !payload.actions?.length) {
      return null;
    }

    const action = payload.actions[0];
    const content = action.value || action.selected_option?.value || action.action_id;

    return {
      platform: 'slack',
      userId: payload.user.id,
      sessionId: `slack:${payload.channel.id}:${payload.user.id}`,
      content,
      timestamp: new Date(),
      metadata: {
        channel: payload.channel.id,
        ts: payload.message?.ts,
        isInteractive: true,
        actionId: action.action_id,
        responseUrl: payload.response_url,
      },
    };
  }

  /**
   * Create a message with blocks
   */
  createBlockMessage(
    channel: string,
    text: string,
    blocks: SlackBlock[],
    options?: { threadTs?: string }
  ): SlackOutgoingMessage {
    return {
      channel,
      text,
      blocks,
      thread_ts: options?.threadTs,
    };
  }

  /**
   * Create a message with buttons
   */
  createButtonMessage(
    channel: string,
    text: string,
    buttons: Array<{ text: string; actionId: string; value: string; style?: 'primary' | 'danger' }>,
    options?: { threadTs?: string }
  ): SlackOutgoingMessage {
    return {
      channel,
      text,
      thread_ts: options?.threadTs,
      blocks: [
        {
          type: 'section',
          text: { type: 'mrkdwn', text },
        },
        {
          type: 'actions',
          elements: buttons.map(btn => ({
            type: 'button',
            text: { type: 'plain_text', text: btn.text },
            action_id: btn.actionId,
            value: btn.value,
            style: btn.style,
          })),
        },
      ],
    };
  }

  /**
   * Create a message with attachments
   */
  createAttachmentMessage(
    channel: string,
    text: string,
    attachments: SlackAttachment[],
    options?: { threadTs?: string }
  ): SlackOutgoingMessage {
    return {
      channel,
      text,
      attachments,
      thread_ts: options?.threadTs,
    };
  }

  /**
   * Set the bot user ID (for mention removal)
   */
  setBotUserId(botUserId: string): void {
    this.botUserId = botUserId;
  }
}
