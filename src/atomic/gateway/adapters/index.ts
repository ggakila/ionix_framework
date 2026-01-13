// Base adapter
export {
  BasePlatformAdapter,
  PlatformMessage,
  SessionData,
} from './BasePlatformAdapter';

// WhatsApp adapter
export {
  WhatsAppAdapter,
  WhatsAppAdapterConfig,
  WhatsAppIncomingMessage,
  WhatsAppOutgoingMessage,
} from './WhatsAppAdapter';

// Telegram adapter
export {
  TelegramAdapter,
  TelegramAdapterConfig,
  TelegramUpdate,
  TelegramMessage,
  TelegramOutgoingMessage,
  TelegramUser,
  TelegramChat,
  TelegramReplyMarkup,
} from './TelegramAdapter';

// Slack adapter
export {
  SlackAdapter,
  SlackAdapterConfig,
  SlackEvent,
  SlackMessageEvent,
  SlackAppMentionEvent,
  SlackOutgoingMessage,
  SlackInteractivePayload,
  SlackBlock,
  SlackAttachment,
} from './SlackAdapter';
