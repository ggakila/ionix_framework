/**
 * Web Scrape Tool - Extract structured data from web pages using selectors
 */

import { z } from 'zod';
import { BaseIOSchema, Schema } from '../../schema/BaseIOSchema';
import { AtomicTool } from '../../tool/AtomicTool';
import { ToolConfig } from '../../tool/ToolTypes';

// Selector definition
export const SelectorDefinitionZ = z.object({
  name: z.string().describe('Name for the extracted field'),
  selector: z.string().describe('CSS selector or XPath'),
  type: z.enum(['text', 'html', 'attribute', 'list']).optional().default('text'),
  attribute: z.string().optional().describe('Attribute name when type is "attribute"'),
  multiple: z.boolean().optional().default(false).describe('Extract multiple matches'),
  transform: z.enum(['trim', 'lowercase', 'uppercase', 'number', 'none']).optional().default('trim'),
});

// Input schema
export const WebScrapeInputSchemaZ = z.object({
  url: z.string().url().describe('URL to scrape'),
  selectors: z.array(SelectorDefinitionZ).describe('Selectors to extract data'),
  timeout: z.number().optional().default(30000).describe('Request timeout in milliseconds'),
  headers: z.record(z.string(), z.string()).optional().describe('Custom headers to send'),
  waitForSelector: z.string().optional().describe('Wait for this selector before scraping'),
});

@Schema(WebScrapeInputSchemaZ)
export class WebScrapeInputSchema extends BaseIOSchema {
  url: string;
  selectors: Array<{
    name: string;
    selector: string;
    type: 'text' | 'html' | 'attribute' | 'list';
    attribute?: string;
    multiple: boolean;
    transform: 'trim' | 'lowercase' | 'uppercase' | 'number' | 'none';
  }>;
  timeout: number;
  headers?: Record<string, string>;
  waitForSelector?: string;

  constructor(data: z.infer<typeof WebScrapeInputSchemaZ>) {
    super();
    this.url = data.url;
    this.selectors = data.selectors.map(s => ({
      ...s,
      type: s.type ?? 'text',
      multiple: s.multiple ?? false,
      transform: s.transform ?? 'trim',
    }));
    this.timeout = data.timeout ?? 30000;
    this.headers = data.headers;
    this.waitForSelector = data.waitForSelector;
  }
}

// Output schema
export const WebScrapeOutputSchemaZ = z.object({
  url: z.string(),
  data: z.record(z.string(), z.union([z.string(), z.number(), z.array(z.string()), z.null()])),
  scrapeTime: z.number(),
  errors: z.array(z.object({
    selector: z.string(),
    error: z.string(),
  })).optional(),
});

@Schema(WebScrapeOutputSchemaZ)
export class WebScrapeOutputSchema extends BaseIOSchema {
  url: string;
  data: Record<string, string | number | string[] | null>;
  scrapeTime: number;
  errors?: Array<{ selector: string; error: string }>;

  constructor(data: z.infer<typeof WebScrapeOutputSchemaZ>) {
    super();
    this.url = data.url;
    this.data = data.data;
    this.scrapeTime = data.scrapeTime;
    this.errors = data.errors;
  }
}

// Tool configuration
export interface WebScrapeConfig extends ToolConfig {
  userAgent?: string;
  defaultTimeout?: number;
}

/**
 * Simple CSS selector parser for basic selectors
 * Note: For production use, consider using a proper DOM parser like cheerio
 */
class SimpleSelector {
  private html: string;

  constructor(html: string) {
    this.html = html;
  }

  /**
   * Find elements matching a simple CSS selector
   */
  select(selector: string): string[] {
    const results: string[] = [];
    
    // Handle ID selector
    if (selector.startsWith('#')) {
      const id = selector.slice(1);
      const regex = new RegExp(`<[^>]+id=["']${id}["'][^>]*>([\\s\\S]*?)<\\/`, 'gi');
      const match = regex.exec(this.html);
      if (match) results.push(match[1]);
      return results;
    }
    
    // Handle class selector
    if (selector.startsWith('.')) {
      const className = selector.slice(1);
      const regex = new RegExp(`<[^>]+class=["'][^"']*\\b${className}\\b[^"']*["'][^>]*>([\\s\\S]*?)<\\/`, 'gi');
      let match;
      while ((match = regex.exec(this.html)) !== null) {
        results.push(match[1]);
      }
      return results;
    }
    
    // Handle tag selector
    const tagRegex = new RegExp(`<${selector}[^>]*>([\\s\\S]*?)<\\/${selector}>`, 'gi');
    let match;
    while ((match = tagRegex.exec(this.html)) !== null) {
      results.push(match[1]);
    }
    
    return results;
  }

  /**
   * Get attribute value from elements matching selector
   */
  selectAttribute(selector: string, attribute: string): string[] {
    const results: string[] = [];
    
    // Build regex based on selector type
    let tagPattern: string;
    if (selector.startsWith('#')) {
      const id = selector.slice(1);
      tagPattern = `<[^>]+id=["']${id}["'][^>]*>`;
    } else if (selector.startsWith('.')) {
      const className = selector.slice(1);
      tagPattern = `<[^>]+class=["'][^"']*\\b${className}\\b[^"']*["'][^>]*>`;
    } else {
      tagPattern = `<${selector}[^>]*>`;
    }
    
    const tagRegex = new RegExp(tagPattern, 'gi');
    let tagMatch;
    while ((tagMatch = tagRegex.exec(this.html)) !== null) {
      const attrRegex = new RegExp(`${attribute}=["']([^"']+)["']`, 'i');
      const attrMatch = attrRegex.exec(tagMatch[0]);
      if (attrMatch) {
        results.push(attrMatch[1]);
      }
    }
    
    return results;
  }

  /**
   * Get outer HTML of elements matching selector
   */
  selectHtml(selector: string): string[] {
    const results: string[] = [];
    
    // Handle tag selector
    let tagName = selector;
    if (selector.startsWith('#') || selector.startsWith('.')) {
      // For ID/class selectors, we need to find the tag first
      const pattern = selector.startsWith('#')
        ? `<([a-z]+)[^>]+id=["']${selector.slice(1)}["'][^>]*>[\\s\\S]*?<\\/\\1>`
        : `<([a-z]+)[^>]+class=["'][^"']*\\b${selector.slice(1)}\\b[^"']*["'][^>]*>[\\s\\S]*?<\\/\\1>`;
      
      const regex = new RegExp(pattern, 'gi');
      let match;
      while ((match = regex.exec(this.html)) !== null) {
        results.push(match[0]);
      }
      return results;
    }
    
    const regex = new RegExp(`<${tagName}[^>]*>[\\s\\S]*?<\\/${tagName}>`, 'gi');
    let match;
    while ((match = regex.exec(this.html)) !== null) {
      results.push(match[0]);
    }
    
    return results;
  }
}

/**
 * Apply transformation to extracted value
 */
function applyTransform(value: string, transform: string): string | number {
  switch (transform) {
    case 'trim':
      return value.trim();
    case 'lowercase':
      return value.toLowerCase();
    case 'uppercase':
      return value.toUpperCase();
    case 'number':
      const num = parseFloat(value.replace(/[^0-9.-]/g, ''));
      return isNaN(num) ? value : num;
    default:
      return value;
  }
}

/**
 * Strip HTML tags from string
 */
function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Web Scrape Tool
 */
export class WebScrapeTool extends AtomicTool<
  WebScrapeInputSchema,
  WebScrapeOutputSchema,
  WebScrapeConfig
> {
  readonly name = 'web.scrape';
  readonly description = 'Extract structured data from a web page using CSS selectors';
  readonly inputSchemaClass = WebScrapeInputSchema;
  readonly outputSchemaClass = WebScrapeOutputSchema;

  constructor(config: WebScrapeConfig = {}) {
    super(config);
  }

  async run(input: WebScrapeInputSchema): Promise<WebScrapeOutputSchema> {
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
      });
      
      clearTimeout(timeoutId);
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      
      const html = await response.text();
      const selector = new SimpleSelector(html);
      
      const data: Record<string, string | number | string[] | null> = {};
      const errors: Array<{ selector: string; error: string }> = [];
      
      for (const sel of input.selectors) {
        try {
          let results: string[];
          
          switch (sel.type) {
            case 'attribute':
              if (!sel.attribute) {
                throw new Error('Attribute name required for attribute type');
              }
              results = selector.selectAttribute(sel.selector, sel.attribute);
              break;
            case 'html':
              results = selector.selectHtml(sel.selector);
              break;
            case 'list':
            case 'text':
            default:
              results = selector.select(sel.selector).map(stripTags);
              break;
          }
          
          if (sel.multiple || sel.type === 'list') {
            data[sel.name] = results.map(r => 
              typeof applyTransform(r, sel.transform) === 'string' 
                ? applyTransform(r, sel.transform) as string 
                : String(applyTransform(r, sel.transform))
            );
          } else {
            const value = results[0];
            data[sel.name] = value ? applyTransform(value, sel.transform) : null;
          }
        } catch (error) {
          errors.push({
            selector: sel.selector,
            error: (error as Error).message,
          });
          data[sel.name] = null;
        }
      }
      
      return new WebScrapeOutputSchema({
        url: input.url,
        data,
        scrapeTime: Date.now() - startTime,
        errors: errors.length > 0 ? errors : undefined,
      });
    } catch (error) {
      clearTimeout(timeoutId);
      
      if ((error as Error).name === 'AbortError') {
        throw new Error(`Request timeout after ${input.timeout}ms`);
      }
      
      throw new Error(`Failed to scrape URL: ${(error as Error).message}`);
    }
  }
}

/**
 * Create a web scrape tool
 */
export function createWebScrapeTool(config?: WebScrapeConfig): WebScrapeTool {
  return new WebScrapeTool(config);
}
