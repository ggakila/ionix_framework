/**
 * Web Fetch Tool - Fetch and parse content from URLs
 */

import { z } from 'zod';
import { BaseIOSchema, Schema } from '../../schema/BaseIOSchema';
import { AtomicTool } from '../../tool/AtomicTool';
import { ToolConfig } from '../../tool/ToolTypes';

// Input schema
export const WebFetchInputSchemaZ = z.object({
  url: z.string().url().describe('URL to fetch'),
  format: z.enum(['text', 'html', 'json', 'markdown']).optional().default('text').describe('Output format'),
  timeout: z.number().optional().default(30000).describe('Request timeout in milliseconds'),
  headers: z.record(z.string(), z.string()).optional().describe('Custom headers to send'),
  maxLength: z.number().optional().describe('Maximum content length to return'),
});

@Schema(WebFetchInputSchemaZ)
export class WebFetchInputSchema extends BaseIOSchema {
  url: string;
  format: 'text' | 'html' | 'json' | 'markdown';
  timeout: number;
  headers?: Record<string, string>;
  maxLength?: number;

  constructor(data: z.infer<typeof WebFetchInputSchemaZ>) {
    super();
    this.url = data.url;
    this.format = data.format ?? 'text';
    this.timeout = data.timeout ?? 30000;
    this.headers = data.headers;
    this.maxLength = data.maxLength;
  }
}

// Output schema
export const WebFetchOutputSchemaZ = z.object({
  url: z.string(),
  content: z.string(),
  contentType: z.string().optional(),
  statusCode: z.number(),
  title: z.string().optional(),
  description: z.string().optional(),
  fetchTime: z.number(),
  truncated: z.boolean().optional(),
});

@Schema(WebFetchOutputSchemaZ)
export class WebFetchOutputSchema extends BaseIOSchema {
  url: string;
  content: string;
  contentType?: string;
  statusCode: number;
  title?: string;
  description?: string;
  fetchTime: number;
  truncated?: boolean;

  constructor(data: z.infer<typeof WebFetchOutputSchemaZ>) {
    super();
    this.url = data.url;
    this.content = data.content;
    this.contentType = data.contentType;
    this.statusCode = data.statusCode;
    this.title = data.title;
    this.description = data.description;
    this.fetchTime = data.fetchTime;
    this.truncated = data.truncated;
  }
}

// Tool configuration
export interface WebFetchConfig extends ToolConfig {
  userAgent?: string;
  defaultTimeout?: number;
  maxContentLength?: number;
  followRedirects?: boolean;
}

/**
 * Extract title from HTML
 */
function extractTitle(html: string): string | undefined {
  const match = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  return match ? match[1].trim() : undefined;
}

/**
 * Extract meta description from HTML
 */
function extractDescription(html: string): string | undefined {
  const match = html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i) ||
                html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*name=["']description["']/i);
  return match ? match[1].trim() : undefined;
}

/**
 * Convert HTML to plain text (basic implementation)
 */
function htmlToText(html: string): string {
  return html
    // Remove scripts and styles
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    // Remove HTML comments
    .replace(/<!--[\s\S]*?-->/g, '')
    // Replace block elements with newlines
    .replace(/<\/(p|div|h[1-6]|li|tr|br)[^>]*>/gi, '\n')
    .replace(/<(br|hr)[^>]*\/?>/gi, '\n')
    // Remove remaining tags
    .replace(/<[^>]+>/g, '')
    // Decode HTML entities
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    // Clean up whitespace
    .replace(/\n\s*\n/g, '\n\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/**
 * Convert HTML to Markdown (basic implementation)
 */
function htmlToMarkdown(html: string): string {
  return html
    // Remove scripts and styles
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    // Headers
    .replace(/<h1[^>]*>([^<]+)<\/h1>/gi, '# $1\n\n')
    .replace(/<h2[^>]*>([^<]+)<\/h2>/gi, '## $1\n\n')
    .replace(/<h3[^>]*>([^<]+)<\/h3>/gi, '### $1\n\n')
    .replace(/<h4[^>]*>([^<]+)<\/h4>/gi, '#### $1\n\n')
    .replace(/<h5[^>]*>([^<]+)<\/h5>/gi, '##### $1\n\n')
    .replace(/<h6[^>]*>([^<]+)<\/h6>/gi, '###### $1\n\n')
    // Bold and italic
    .replace(/<(strong|b)[^>]*>([^<]+)<\/(strong|b)>/gi, '**$2**')
    .replace(/<(em|i)[^>]*>([^<]+)<\/(em|i)>/gi, '*$2*')
    // Links
    .replace(/<a[^>]*href=["']([^"']+)["'][^>]*>([^<]+)<\/a>/gi, '[$2]($1)')
    // Images
    .replace(/<img[^>]*src=["']([^"']+)["'][^>]*alt=["']([^"']+)["'][^>]*\/?>/gi, '![$2]($1)')
    .replace(/<img[^>]*alt=["']([^"']+)["'][^>]*src=["']([^"']+)["'][^>]*\/?>/gi, '![$1]($2)')
    // Lists
    .replace(/<li[^>]*>([^<]+)<\/li>/gi, '- $1\n')
    // Paragraphs
    .replace(/<p[^>]*>([^<]+)<\/p>/gi, '$1\n\n')
    // Line breaks
    .replace(/<br[^>]*\/?>/gi, '\n')
    // Code
    .replace(/<code[^>]*>([^<]+)<\/code>/gi, '`$1`')
    .replace(/<pre[^>]*>([^<]+)<\/pre>/gi, '```\n$1\n```\n')
    // Remove remaining tags
    .replace(/<[^>]+>/g, '')
    // Decode entities
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    // Clean up
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Web Fetch Tool
 */
export class WebFetchTool extends AtomicTool<
  WebFetchInputSchema,
  WebFetchOutputSchema,
  WebFetchConfig
> {
  readonly name = 'web.fetch';
  readonly description = 'Fetch and parse content from a URL';
  readonly inputSchemaClass = WebFetchInputSchema;
  readonly outputSchemaClass = WebFetchOutputSchema;

  constructor(config: WebFetchConfig = {}) {
    super(config);
  }

  async run(input: WebFetchInputSchema): Promise<WebFetchOutputSchema> {
    const startTime = Date.now();
    
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), input.timeout);
    
    try {
      const headers: Record<string, string> = {
        'User-Agent': this.config.userAgent || 'Mozilla/5.0 (compatible; AtomicAgent/1.0)',
        ...input.headers,
      };
      
      const response = await fetch(input.url, {
        headers,
        signal: controller.signal,
        redirect: this.config.followRedirects !== false ? 'follow' : 'manual',
      });
      
      clearTimeout(timeoutId);
      
      const contentType = response.headers.get('content-type') || '';
      let content = await response.text();
      
      // Extract metadata from HTML
      let title: string | undefined;
      let description: string | undefined;
      
      if (contentType.includes('text/html')) {
        title = extractTitle(content);
        description = extractDescription(content);
      }
      
      // Convert content based on format
      switch (input.format) {
        case 'text':
          if (contentType.includes('text/html')) {
            content = htmlToText(content);
          }
          break;
        case 'markdown':
          if (contentType.includes('text/html')) {
            content = htmlToMarkdown(content);
          }
          break;
        case 'json':
          // Try to parse as JSON, otherwise return as-is
          try {
            content = JSON.stringify(JSON.parse(content), null, 2);
          } catch {
            // Keep original content
          }
          break;
        case 'html':
          // Keep as-is
          break;
      }
      
      // Truncate if needed
      const maxLength = input.maxLength || this.config.maxContentLength;
      let truncated = false;
      if (maxLength && content.length > maxLength) {
        content = content.substring(0, maxLength);
        truncated = true;
      }
      
      return new WebFetchOutputSchema({
        url: input.url,
        content,
        contentType,
        statusCode: response.status,
        title,
        description,
        fetchTime: Date.now() - startTime,
        truncated,
      });
    } catch (error) {
      clearTimeout(timeoutId);
      
      if ((error as Error).name === 'AbortError') {
        throw new Error(`Request timeout after ${input.timeout}ms`);
      }
      
      throw new Error(`Failed to fetch URL: ${(error as Error).message}`);
    }
  }
}

/**
 * Create a web fetch tool
 */
export function createWebFetchTool(config?: WebFetchConfig): WebFetchTool {
  return new WebFetchTool(config);
}
