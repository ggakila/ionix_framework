// HTTP Integration
export {
  HttpTool,
  HttpRequestInput,
  HttpResponse,
  httpToolSpec,
} from './HttpTool';

// Webhook Integration
export {
  WebhookManager,
  WebhookSender,
  WebhookConfig,
  WebhookEvent,
  WebhookSendInput,
  webhookToolSpec,
} from './WebhookTool';

// Scheduler Integration
export {
  SchedulerManager,
  SchedulerTool,
  CronParser,
  ScheduleConfig,
  PollingConfig,
  ScheduleEvent,
  schedulerToolSpec,
} from './SchedulerTool';

// Email Integration
export {
  EmailTool,
  EmailTemplateEngine,
  EmailConfig,
  EmailMessage,
  EmailAttachment,
  ReceivedEmail,
  emailToolSpec,
} from './EmailTool';

// Messaging Platform Integrations
export {
  WhatsAppTool,
  SlackTool,
  TelegramTool,
  MessagingConfig,
  MessagePayload,
  MessageAttachment,
  IncomingMessage,
  whatsappToolSpec,
  slackToolSpec,
  telegramToolSpec,
} from './MessagingTool';

// Google Workspace Integrations
export {
  GoogleDocsTool,
  GoogleSheetsTool,
  GoogleDriveTool,
  GoogleWorkspaceConfig,
  googleDocsToolSpec,
  googleSheetsToolSpec,
  googleDriveToolSpec,
} from './GoogleWorkspaceTool';

// Database Integrations
export {
  SQLDatabaseTool,
  MongoDBTool,
  RedisTool,
  DatabaseConfig,
  QueryResult,
  sqlDatabaseToolSpec,
  mongoDBToolSpec,
  redisToolSpec,
} from './DatabaseTool';

// File System Integrations
export {
  LocalFileSystemTool,
  S3Tool,
  FTPTool,
  FileSystemConfig,
  FileInfo,
  localFileSystemToolSpec,
  s3ToolSpec,
  ftpToolSpec,
} from './FileSystemTool';