import { z } from 'zod';
import { BaseIOSchema, Schema } from './BaseIOSchema';

/**
 * Zod schema for web search input
 */
export const WebSearchInputSchemaZ = z.object({
  query: z.string().min(1).describe('Search query'),
  max_results: z.number().int().positive().default(10).describe('Maximum results to return'),
  language: z.string().optional().describe('Language code (e.g., "en", "es")'),
  region: z.string().optional().describe('Region code (e.g., "us", "uk")'),
  safe_search: z.boolean().optional().default(true).describe('Enable safe search'),
});

/**
 * Input schema for web search operations.
 */
@Schema(WebSearchInputSchemaZ)
export class WebSearchInputSchema extends BaseIOSchema {
  readonly query: string;
  readonly max_results: number;
  readonly language?: string;
  readonly region?: string;
  readonly safe_search?: boolean;

  constructor(data: z.infer<typeof WebSearchInputSchemaZ>) {
    super();
    this.query = data.query;
    this.max_results = data.max_results ?? 10;
    this.language = data.language;
    this.region = data.region;
    this.safe_search = data.safe_search ?? true;
  }
}

/**
 * Zod schema for a single search result
 */
export const SearchResultZ = z.object({
  title: z.string().describe('Title of the search result'),
  url: z.string().url().describe('URL of the result'),
  snippet: z.string().describe('Brief excerpt or description'),
  published_date: z.string().optional().describe('Publication date if available'),
  domain: z.string().optional().describe('Domain of the result'),
});

/**
 * Zod schema for web search output
 */
export const WebSearchOutputSchemaZ = z.object({
  results: z.array(SearchResultZ).describe('List of search results'),
  total_results: z.number().int().nonnegative().describe('Total number of results found'),
  query: z.string().describe('The original search query'),
  search_time_ms: z.number().optional().describe('Search execution time in milliseconds'),
});

/**
 * Output schema for web search operations.
 */
@Schema(WebSearchOutputSchemaZ)
export class WebSearchOutputSchema extends BaseIOSchema {
  readonly results: Array<{
    title: string;
    url: string;
    snippet: string;
    published_date?: string;
    domain?: string;
  }>;
  readonly total_results: number;
  readonly query: string;
  readonly search_time_ms?: number;

  constructor(data: z.infer<typeof WebSearchOutputSchemaZ>) {
    super();
    this.results = data.results;
    this.total_results = data.total_results;
    this.query = data.query;
    this.search_time_ms = data.search_time_ms;
  }
}

/**
 * Zod schema for web fetch input
 */
export const WebFetchInputSchemaZ = z.object({
  url: z.string().url().describe('URL to fetch'),
  extract_text: z.boolean().optional().default(true).describe('Extract text content'),
  include_metadata: z.boolean().optional().default(true).describe('Include page metadata'),
  timeout_ms: z.number().int().positive().optional().default(30000).describe('Request timeout'),
});

/**
 * Input schema for web fetch operations.
 */
@Schema(WebFetchInputSchemaZ)
export class WebFetchInputSchema extends BaseIOSchema {
  readonly url: string;
  readonly extract_text: boolean;
  readonly include_metadata: boolean;
  readonly timeout_ms: number;

  constructor(data: z.infer<typeof WebFetchInputSchemaZ>) {
    super();
    this.url = data.url;
    this.extract_text = data.extract_text ?? true;
    this.include_metadata = data.include_metadata ?? true;
    this.timeout_ms = data.timeout_ms ?? 30000;
  }
}

/**
 * Zod schema for web fetch output
 */
export const WebFetchOutputSchemaZ = z.object({
  url: z.string().url().describe('The fetched URL'),
  title: z.string().optional().describe('Page title'),
  content: z.string().describe('Extracted text content'),
  html: z.string().optional().describe('Raw HTML if requested'),
  metadata: z.object({
    description: z.string().optional(),
    author: z.string().optional(),
    published_date: z.string().optional(),
    language: z.string().optional(),
    word_count: z.number().optional(),
  }).optional().describe('Page metadata'),
  status_code: z.number().int().describe('HTTP status code'),
  fetch_time_ms: z.number().optional().describe('Fetch time in milliseconds'),
  error: z.string().optional().describe('Error message if fetch failed'),
});

/**
 * Output schema for web fetch operations.
 */
@Schema(WebFetchOutputSchemaZ)
export class WebFetchOutputSchema extends BaseIOSchema {
  readonly url: string;
  readonly title?: string;
  readonly content: string;
  readonly html?: string;
  readonly metadata?: {
    description?: string;
    author?: string;
    published_date?: string;
    language?: string;
    word_count?: number;
  };
  readonly status_code: number;
  readonly fetch_time_ms?: number;
  readonly error?: string;

  constructor(data: z.infer<typeof WebFetchOutputSchemaZ>) {
    super();
    this.url = data.url;
    this.title = data.title;
    this.content = data.content;
    this.html = data.html;
    this.metadata = data.metadata;
    this.status_code = data.status_code;
    this.fetch_time_ms = data.fetch_time_ms;
    this.error = data.error;
  }
}

/**
 * Zod schema for web scrape input
 */
export const WebScrapeInputSchemaZ = z.object({
  url: z.string().url().describe('URL to scrape'),
  selectors: z.record(z.string(), z.string()).describe('CSS selectors to extract (key: name, value: selector)'),
  wait_for: z.string().optional().describe('CSS selector to wait for before scraping'),
  timeout_ms: z.number().int().positive().optional().default(30000).describe('Request timeout'),
});

/**
 * Input schema for web scrape operations.
 */
@Schema(WebScrapeInputSchemaZ)
export class WebScrapeInputSchema extends BaseIOSchema {
  readonly url: string;
  readonly selectors: Record<string, string>;
  readonly wait_for?: string;
  readonly timeout_ms: number;

  constructor(data: z.infer<typeof WebScrapeInputSchemaZ>) {
    super();
    this.url = data.url;
    this.selectors = data.selectors;
    this.wait_for = data.wait_for;
    this.timeout_ms = data.timeout_ms ?? 30000;
  }
}

/**
 * Zod schema for web scrape output
 */
export const WebScrapeOutputSchemaZ = z.object({
  url: z.string().url().describe('The scraped URL'),
  data: z.record(z.string(), z.union([z.string(), z.array(z.string())])).describe('Extracted data by selector name'),
  status_code: z.number().int().describe('HTTP status code'),
  scrape_time_ms: z.number().optional().describe('Scrape time in milliseconds'),
  error: z.string().optional().describe('Error message if scrape failed'),
});

/**
 * Output schema for web scrape operations.
 */
@Schema(WebScrapeOutputSchemaZ)
export class WebScrapeOutputSchema extends BaseIOSchema {
  readonly url: string;
  readonly data: Record<string, string | string[]>;
  readonly status_code: number;
  readonly scrape_time_ms?: number;
  readonly error?: string;

  constructor(data: z.infer<typeof WebScrapeOutputSchemaZ>) {
    super();
    this.url = data.url;
    this.data = data.data;
    this.status_code = data.status_code;
    this.scrape_time_ms = data.scrape_time_ms;
    this.error = data.error;
  }
}
