/**
 * Tool Installation CLI (shadcn-style)
 * Allows installing tools from a registry with `ionix add <tool-name>`
 * 
 * Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6
 */

import * as fs from 'fs';
import * as path from 'path';
import inquirer from 'inquirer';

/**
 * Tool definition in the registry
 */
export interface ToolDefinition {
  name: string;
  description: string;
  category: string;
  version: string;
  requiredCredentials?: string[];
  dependencies?: string[];
  files: ToolFile[];
}

/**
 * File to be installed for a tool
 */
export interface ToolFile {
  path: string;
  content: string;
}

/**
 * Result of tool installation
 */
export interface InstallResult {
  success: boolean;
  toolName: string;
  message: string;
  filesCreated?: string[];
  credentialsNeeded?: string[];
}

/**
 * Built-in tool registry
 * In a real implementation, this would be fetched from a remote registry
 */
export const TOOL_REGISTRY: ToolDefinition[] = [
  {
    name: 'http',
    description: 'Make HTTP requests to external APIs',
    category: 'networking',
    version: '1.0.0',
    files: [
      {
        path: 'src/tools/http.ts',
        content: `/**
 * HTTP Tool - Make HTTP requests to external APIs
 * Installed via: ionix add http
 */
import { ToolSpec, ToolResult } from '@ggakila/ionix-framework';

export const httpTool: ToolSpec = {
  name: 'http',
  description: 'Make HTTP requests to external APIs',
  inputSchema: {
    type: 'object',
    properties: {
      method: { 
        type: 'string', 
        enum: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
        description: 'HTTP method' 
      },
      url: { type: 'string', description: 'URL to request' },
      headers: { 
        type: 'object', 
        additionalProperties: { type: 'string' },
        description: 'Request headers' 
      },
      body: { type: 'object', description: 'Request body (for POST/PUT/PATCH)' },
    },
    required: ['method', 'url'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      status: { type: 'number' },
      data: { type: 'object' },
      headers: { type: 'object' },
    },
  },
};

export async function execute(input: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
}): Promise<ToolResult> {
  try {
    const response = await fetch(input.url, {
      method: input.method,
      headers: {
        'Content-Type': 'application/json',
        ...input.headers,
      },
      body: input.body ? JSON.stringify(input.body) : undefined,
    });

    const data = await response.json().catch(() => null);

    return {
      success: true,
      data: {
        status: response.status,
        data,
        headers: Object.fromEntries(response.headers.entries()),
      },
    };
  } catch (error) {
    return {
      success: false,
      error: \`HTTP request failed: \${(error as Error).message}\`,
    };
  }
}
`,
      },
    ],
  },
  {
    name: 'file-system',
    description: 'Read and write files on the local filesystem',
    category: 'filesystem',
    version: '1.0.0',
    files: [
      {
        path: 'src/tools/file-system.ts',
        content: `/**
 * File System Tool - Read and write files
 * Installed via: ionix add file-system
 */
import * as fs from 'fs/promises';
import * as path from 'path';
import { ToolSpec, ToolResult } from '@ggakila/ionix-framework';

export const fileSystemTool: ToolSpec = {
  name: 'file-system',
  description: 'Read and write files on the local filesystem',
  inputSchema: {
    type: 'object',
    properties: {
      operation: { 
        type: 'string', 
        enum: ['read', 'write', 'append', 'delete', 'list'],
        description: 'File operation to perform' 
      },
      path: { type: 'string', description: 'File or directory path' },
      content: { type: 'string', description: 'Content to write (for write/append)' },
    },
    required: ['operation', 'path'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      success: { type: 'boolean' },
      data: { type: 'string' },
    },
  },
};

export async function execute(input: {
  operation: 'read' | 'write' | 'append' | 'delete' | 'list';
  path: string;
  content?: string;
}): Promise<ToolResult> {
  try {
    const filePath = path.resolve(input.path);

    switch (input.operation) {
      case 'read': {
        const content = await fs.readFile(filePath, 'utf-8');
        return { success: true, data: { content } };
      }
      case 'write': {
        await fs.writeFile(filePath, input.content || '', 'utf-8');
        return { success: true, data: { message: 'File written successfully' } };
      }
      case 'append': {
        await fs.appendFile(filePath, input.content || '', 'utf-8');
        return { success: true, data: { message: 'Content appended successfully' } };
      }
      case 'delete': {
        await fs.unlink(filePath);
        return { success: true, data: { message: 'File deleted successfully' } };
      }
      case 'list': {
        const files = await fs.readdir(filePath);
        return { success: true, data: { files } };
      }
      default:
        return { success: false, error: 'Unknown operation' };
    }
  } catch (error) {
    return {
      success: false,
      error: \`File operation failed: \${(error as Error).message}\`,
    };
  }
}
`,
      },
    ],
  },
  {
    name: 'slack',
    description: 'Send messages to Slack channels',
    category: 'messaging',
    version: '1.0.0',
    requiredCredentials: ['SLACK_BOT_TOKEN'],
    files: [
      {
        path: 'src/tools/slack.ts',
        content: `/**
 * Slack Tool - Send messages to Slack channels
 * Installed via: ionix add slack
 * 
 * Required credentials: SLACK_BOT_TOKEN
 */
import { ToolSpec, ToolResult } from '@ggakila/ionix-framework';

export const slackTool: ToolSpec = {
  name: 'slack',
  description: 'Send messages to Slack channels',
  inputSchema: {
    type: 'object',
    properties: {
      channel: { type: 'string', description: 'Slack channel ID or name' },
      text: { type: 'string', description: 'Message text' },
      blocks: { type: 'array', description: 'Slack Block Kit blocks (optional)' },
    },
    required: ['channel', 'text'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
      ts: { type: 'string' },
      channel: { type: 'string' },
    },
  },
};

export async function execute(input: {
  channel: string;
  text: string;
  blocks?: unknown[];
}): Promise<ToolResult> {
  const token = process.env.SLACK_BOT_TOKEN;
  
  if (!token) {
    return {
      success: false,
      error: 'SLACK_BOT_TOKEN environment variable is not set',
    };
  }

  try {
    const response = await fetch('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      headers: {
        'Authorization': \`Bearer \${token}\`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        channel: input.channel,
        text: input.text,
        blocks: input.blocks,
      }),
    });

    const data = await response.json();

    if (!data.ok) {
      return {
        success: false,
        error: \`Slack API error: \${data.error}\`,
      };
    }

    return {
      success: true,
      data: {
        ok: data.ok,
        ts: data.ts,
        channel: data.channel,
      },
    };
  } catch (error) {
    return {
      success: false,
      error: \`Slack request failed: \${(error as Error).message}\`,
    };
  }
}
`,
      },
    ],
  },
  {
    name: 'email',
    description: 'Send emails via SMTP',
    category: 'messaging',
    version: '1.0.0',
    requiredCredentials: ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'],
    dependencies: ['nodemailer'],
    files: [
      {
        path: 'src/tools/email.ts',
        content: `/**
 * Email Tool - Send emails via SMTP
 * Installed via: ionix add email
 * 
 * Required credentials: SMTP_HOST, SMTP_USER, SMTP_PASS
 */
import * as nodemailer from 'nodemailer';
import { ToolSpec, ToolResult } from '@ggakila/ionix-framework';

export const emailTool: ToolSpec = {
  name: 'email',
  description: 'Send emails via SMTP',
  inputSchema: {
    type: 'object',
    properties: {
      to: { type: 'string', description: 'Recipient email address' },
      subject: { type: 'string', description: 'Email subject' },
      text: { type: 'string', description: 'Plain text body' },
      html: { type: 'string', description: 'HTML body (optional)' },
    },
    required: ['to', 'subject', 'text'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      messageId: { type: 'string' },
      accepted: { type: 'array' },
    },
  },
};

export async function execute(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<ToolResult> {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  
  if (!host || !user || !pass) {
    return {
      success: false,
      error: 'SMTP credentials not configured. Set SMTP_HOST, SMTP_USER, SMTP_PASS',
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port: parseInt(process.env.SMTP_PORT || '587'),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user, pass },
    });

    const info = await transporter.sendMail({
      from: user,
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
    });

    return {
      success: true,
      data: {
        messageId: info.messageId,
        accepted: info.accepted,
      },
    };
  } catch (error) {
    return {
      success: false,
      error: \`Email send failed: \${(error as Error).message}\`,
    };
  }
}
`,
      },
    ],
  },
  {
    name: 'database',
    description: 'Execute SQL queries on PostgreSQL/MySQL/SQLite',
    category: 'database',
    version: '1.0.0',
    requiredCredentials: ['DATABASE_URL'],
    files: [
      {
        path: 'src/tools/database.ts',
        content: `/**
 * Database Tool - Execute SQL queries
 * Installed via: ionix add database
 * 
 * Required credentials: DATABASE_URL
 */
import { ToolSpec, ToolResult } from '@ggakila/ionix-framework';

export const databaseTool: ToolSpec = {
  name: 'database',
  description: 'Execute SQL queries on PostgreSQL/MySQL/SQLite',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'SQL query to execute' },
      params: { type: 'array', description: 'Query parameters (for parameterized queries)' },
    },
    required: ['query'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      rows: { type: 'array' },
      rowCount: { type: 'number' },
    },
  },
};

export async function execute(input: {
  query: string;
  params?: unknown[];
}): Promise<ToolResult> {
  const databaseUrl = process.env.DATABASE_URL;
  
  if (!databaseUrl) {
    return {
      success: false,
      error: 'DATABASE_URL environment variable is not set',
    };
  }

  // Note: This is a placeholder. In a real implementation,
  // you would use a database driver like pg, mysql2, or better-sqlite3
  return {
    success: false,
    error: 'Database tool requires additional setup. Install a database driver (pg, mysql2, or better-sqlite3) and configure the connection.',
  };
}
`,
      },
    ],
  },
  {
    name: 'web-scraper',
    description: 'Scrape content from web pages',
    category: 'web',
    version: '1.0.0',
    files: [
      {
        path: 'src/tools/web-scraper.ts',
        content: `/**
 * Web Scraper Tool - Scrape content from web pages
 * Installed via: ionix add web-scraper
 */
import { ToolSpec, ToolResult } from '@ggakila/ionix-framework';

export const webScraperTool: ToolSpec = {
  name: 'web-scraper',
  description: 'Scrape content from web pages',
  inputSchema: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'URL to scrape' },
      selector: { type: 'string', description: 'CSS selector to extract (optional)' },
    },
    required: ['url'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      content: { type: 'string' },
      title: { type: 'string' },
    },
  },
};

export async function execute(input: {
  url: string;
  selector?: string;
}): Promise<ToolResult> {
  try {
    const response = await fetch(input.url, {
      headers: {
        'User-Agent': 'Ionix Web Scraper/1.0',
      },
    });

    if (!response.ok) {
      return {
        success: false,
        error: \`Failed to fetch URL: HTTP \${response.status}\`,
      };
    }

    const html = await response.text();
    
    // Extract title
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\\/title>/i);
    const title = titleMatch ? titleMatch[1].trim() : '';

    // Simple text extraction (remove HTML tags)
    const textContent = html
      .replace(/<script[^>]*>[\\s\\S]*?<\\/script>/gi, '')
      .replace(/<style[^>]*>[\\s\\S]*?<\\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\\s+/g, ' ')
      .trim();

    return {
      success: true,
      data: {
        content: textContent.slice(0, 10000), // Limit content size
        title,
      },
    };
  } catch (error) {
    return {
      success: false,
      error: \`Web scraping failed: \${(error as Error).message}\`,
    };
  }
}
`,
      },
    ],
  },
];

/**
 * Tool Installer class
 */
export class ToolInstaller {
  private projectDir: string;
  private registry: ToolDefinition[];

  constructor(projectDir: string = process.cwd()) {
    this.projectDir = projectDir;
    this.registry = TOOL_REGISTRY;
  }

  /**
   * List all available tools
   */
  listAvailable(): ToolDefinition[] {
    return this.registry;
  }

  /**
   * List tools by category
   */
  listByCategory(): Record<string, ToolDefinition[]> {
    const byCategory: Record<string, ToolDefinition[]> = {};
    
    for (const tool of this.registry) {
      if (!byCategory[tool.category]) {
        byCategory[tool.category] = [];
      }
      byCategory[tool.category].push(tool);
    }
    
    return byCategory;
  }

  /**
   * Get a tool by name
   */
  getTool(name: string): ToolDefinition | undefined {
    return this.registry.find(t => t.name === name);
  }

  /**
   * Check if a tool is already installed
   */
  isInstalled(toolName: string): boolean {
    const tool = this.getTool(toolName);
    if (!tool) return false;

    // Check if any of the tool's files exist
    for (const file of tool.files) {
      const filePath = path.join(this.projectDir, file.path);
      if (fs.existsSync(filePath)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Install a tool
   */
  async install(toolName: string, options?: {
    force?: boolean;
    skipCredentials?: boolean;
  }): Promise<InstallResult> {
    const tool = this.getTool(toolName);
    
    if (!tool) {
      return {
        success: false,
        toolName,
        message: `Tool '${toolName}' not found in registry. Run 'ionix add --list' to see available tools.`,
      };
    }

    // Check if already installed
    if (this.isInstalled(toolName) && !options?.force) {
      return {
        success: false,
        toolName,
        message: `Tool '${toolName}' is already installed. Use --force to overwrite.`,
      };
    }

    const filesCreated: string[] = [];
    const credentialsNeeded: string[] = [];

    try {
      // Create tool files
      for (const file of tool.files) {
        const filePath = path.join(this.projectDir, file.path);
        const dir = path.dirname(filePath);

        // Create directory if it doesn't exist
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }

        // Write file
        fs.writeFileSync(filePath, file.content, 'utf-8');
        filesCreated.push(file.path);
      }

      // Handle credentials
      if (tool.requiredCredentials && !options?.skipCredentials) {
        for (const credential of tool.requiredCredentials) {
          if (!process.env[credential]) {
            credentialsNeeded.push(credential);
          }
        }

        // Add credentials to .env.example if they don't exist
        await this.addCredentialsToEnv(tool.requiredCredentials);
      }

      // Install npm dependencies if needed
      if (tool.dependencies && tool.dependencies.length > 0) {
        await this.installDependencies(tool.dependencies);
      }

      return {
        success: true,
        toolName,
        message: `Tool '${toolName}' installed successfully!`,
        filesCreated,
        credentialsNeeded: credentialsNeeded.length > 0 ? credentialsNeeded : undefined,
      };
    } catch (error) {
      return {
        success: false,
        toolName,
        message: `Failed to install tool '${toolName}': ${(error as Error).message}`,
      };
    }
  }

  /**
   * Add credentials to .env.example
   */
  private async addCredentialsToEnv(credentials: string[]): Promise<void> {
    const envExamplePath = path.join(this.projectDir, '.env.example');
    
    let content = '';
    if (fs.existsSync(envExamplePath)) {
      content = fs.readFileSync(envExamplePath, 'utf-8');
    }

    const newCredentials: string[] = [];
    for (const credential of credentials) {
      if (!content.includes(credential)) {
        newCredentials.push(`${credential}=your-${credential.toLowerCase().replace(/_/g, '-')}-here`);
      }
    }

    if (newCredentials.length > 0) {
      const addition = '\n# Tool credentials\n' + newCredentials.join('\n') + '\n';
      fs.appendFileSync(envExamplePath, addition);
    }
  }

  /**
   * Install npm dependencies
   */
  private async installDependencies(dependencies: string[]): Promise<void> {
    // In a real implementation, this would run npm install
    // For now, we just log a message
    console.log(`Note: This tool requires the following npm packages: ${dependencies.join(', ')}`);
    console.log(`Run: npm install ${dependencies.join(' ')}`);
  }

  /**
   * Prompt for credentials interactively
   */
  async promptForCredentials(credentials: string[]): Promise<Record<string, string>> {
    const values: Record<string, string> = {};

    for (const credential of credentials) {
      const { value } = await inquirer.prompt([
        {
          type: 'password',
          name: 'value',
          message: `Enter ${credential}:`,
          mask: '*',
        },
      ]);
      values[credential] = value;
    }

    return values;
  }

  /**
   * Save credentials to .env file
   */
  async saveCredentials(credentials: Record<string, string>): Promise<void> {
    const envPath = path.join(this.projectDir, '.env');
    
    let content = '';
    if (fs.existsSync(envPath)) {
      content = fs.readFileSync(envPath, 'utf-8');
    }

    for (const [key, value] of Object.entries(credentials)) {
      // Check if key already exists
      const regex = new RegExp(`^${key}=.*$`, 'm');
      if (regex.test(content)) {
        content = content.replace(regex, `${key}=${value}`);
      } else {
        content += `\n${key}=${value}`;
      }
    }

    fs.writeFileSync(envPath, content.trim() + '\n', 'utf-8');
  }
}

/**
 * Format tool list for display
 */
export function formatToolList(tools: ToolDefinition[]): string {
  const lines: string[] = [];
  
  for (const tool of tools) {
    const credentials = tool.requiredCredentials 
      ? ` (requires: ${tool.requiredCredentials.join(', ')})`
      : '';
    lines.push(`  ${tool.name.padEnd(15)} ${tool.description}${credentials}`);
  }
  
  return lines.join('\n');
}
