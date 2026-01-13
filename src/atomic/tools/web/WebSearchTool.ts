/**
 * Web Search Tool - Search the web for information
 */

import { z } from 'zod';
import { BaseIOSchema, Schema } from '../../schema/BaseIOSchema';
import { AtomicTool } from '../../tool/AtomicTool';
import { ToolConfig } from '../../tool/ToolTypes';

// Input schema
export const WebSearchInputSchemaZ = z.object({
  query: z.string().describe('Search query'),
  maxResults: z.number().optional().default(10).describe('Maximum results to return'),
  language: z.string().optional().describe('Language code for results (e.g., "en", "es")'),
  region: z.string().optional().describe('Region code for results (e.g., "us", "uk")'),
});

@Schema(WebSearchInputSchemaZ)
export class WebSearchInputSchema extends BaseIOSchema {
  query: string;
  maxResults: number;
  language?: string;
  region?: string;

  constructor(data: z.infer<typeof WebSearchInputSchemaZ>) {
    super();
    this.query = data.query;
    this.maxResults = data.maxResults ?? 10;
    this.language = data.language;
    this.region = data.region;
  }
}

// Output schema
export const WebSearchResultZ = z.object({
  title: z.string(),
  url: z.string(),
  snippet: z.string(),
  publishedDate: z.string().optional(),
  source: z.string().optional(),
});

export const WebSearchOutputSchemaZ = z.object({
  results: z.array(WebSearchResultZ),
  totalResults: z.number(),
  query: z.string(),
  searchTime: z.number().optional(),
});

@Schema(WebSearchOutputSchemaZ)
export class WebSearchOutputSchema extends BaseIOSchema {
  results: Array<{
    title: string;
    url: string;
    snippet: string;
    publishedDate?: string;
    source?: string;
  }>;
  totalResults: number;
  query: string;
  searchTime?: number;

  constructor(data: z.infer<typeof WebSearchOutputSchemaZ>) {
    super();
    this.results = data.results;
    this.totalResults = data.totalResults;
    this.query = data.query;
    this.searchTime = data.searchTime;
  }
}

// Search result type
export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  publishedDate?: string;
  source?: string;
}

// Search provider interface
export interface SearchProvider {
  search(query: string, options: SearchOptions): Promise<SearchResult[]>;
}

export interface SearchOptions {
  maxResults: number;
  language?: string;
  region?: string;
}

// Tool configuration
export interface WebSearchConfig extends ToolConfig {
  provider: 'google' | 'bing' | 'duckduckgo' | 'searxng' | 'custom';
  apiKey?: string;
  baseUrl?: string;
  customProvider?: SearchProvider;
}

/**
 * DuckDuckGo search provider (no API key required)
 */
class DuckDuckGoProvider implements SearchProvider {
  async search(query: string, options: SearchOptions): Promise<SearchResult[]> {
    // DuckDuckGo Instant Answer API
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
    
    try {
      const response = await fetch(url);
      const data = await response.json() as {
        Abstract?: string;
        Heading?: string;
        AbstractURL?: string;
        AbstractSource?: string;
        RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
      };
      
      const results: SearchResult[] = [];
      
      // Add abstract if available
      if (data.Abstract) {
        results.push({
          title: data.Heading || query,
          url: data.AbstractURL || `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
          snippet: data.Abstract,
          source: data.AbstractSource,
        });
      }
      
      // Add related topics
      if (data.RelatedTopics) {
        for (const topic of data.RelatedTopics.slice(0, options.maxResults - results.length)) {
          if (topic.Text && topic.FirstURL) {
            results.push({
              title: topic.Text.split(' - ')[0] || topic.Text.substring(0, 50),
              url: topic.FirstURL,
              snippet: topic.Text,
            });
          }
        }
      }
      
      return results.slice(0, options.maxResults);
    } catch (error) {
      throw new Error(`DuckDuckGo search failed: ${(error as Error).message}`);
    }
  }
}

/**
 * SearXNG search provider (self-hosted)
 */
class SearXNGProvider implements SearchProvider {
  constructor(private baseUrl: string) {}

  async search(query: string, options: SearchOptions): Promise<SearchResult[]> {
    const params = new URLSearchParams({
      q: query,
      format: 'json',
      language: options.language || 'en',
    });
    
    try {
      const response = await fetch(`${this.baseUrl}/search?${params}`);
      const data = await response.json() as {
        results?: Array<{
          title: string;
          url: string;
          content?: string;
          description?: string;
          publishedDate?: string;
          engine?: string;
        }>;
      };
      
      return (data.results || []).slice(0, options.maxResults).map((r) => ({
        title: r.title,
        url: r.url,
        snippet: r.content || r.description || '',
        publishedDate: r.publishedDate,
        source: r.engine,
      }));
    } catch (error) {
      throw new Error(`SearXNG search failed: ${(error as Error).message}`);
    }
  }
}

/**
 * Google Custom Search provider
 */
class GoogleSearchProvider implements SearchProvider {
  constructor(private apiKey: string, private searchEngineId?: string) {}

  async search(query: string, options: SearchOptions): Promise<SearchResult[]> {
    const params = new URLSearchParams({
      key: this.apiKey,
      q: query,
      num: Math.min(options.maxResults, 10).toString(),
    });
    
    if (this.searchEngineId) {
      params.set('cx', this.searchEngineId);
    }
    if (options.language) {
      params.set('lr', `lang_${options.language}`);
    }
    
    try {
      const response = await fetch(`https://www.googleapis.com/customsearch/v1?${params}`);
      const data = await response.json() as {
        error?: { message: string };
        items?: Array<{
          title: string;
          link: string;
          snippet: string;
        }>;
      };
      
      if (data.error) {
        throw new Error(data.error.message);
      }
      
      return (data.items || []).map((item) => ({
        title: item.title,
        url: item.link,
        snippet: item.snippet,
        source: 'google',
      }));
    } catch (error) {
      throw new Error(`Google search failed: ${(error as Error).message}`);
    }
  }
}

/**
 * Bing Search provider
 */
class BingSearchProvider implements SearchProvider {
  constructor(private apiKey: string) {}

  async search(query: string, options: SearchOptions): Promise<SearchResult[]> {
    const params = new URLSearchParams({
      q: query,
      count: options.maxResults.toString(),
    });
    
    if (options.language) {
      params.set('setLang', options.language);
    }
    if (options.region) {
      params.set('mkt', `${options.language || 'en'}-${options.region.toUpperCase()}`);
    }
    
    try {
      const response = await fetch(`https://api.bing.microsoft.com/v7.0/search?${params}`, {
        headers: {
          'Ocp-Apim-Subscription-Key': this.apiKey,
        },
      });
      const data = await response.json() as {
        error?: { message: string };
        webPages?: {
          value?: Array<{
            name: string;
            url: string;
            snippet: string;
            dateLastCrawled?: string;
          }>;
        };
      };
      
      if (data.error) {
        throw new Error(data.error.message);
      }
      
      return (data.webPages?.value || []).map((item) => ({
        title: item.name,
        url: item.url,
        snippet: item.snippet,
        publishedDate: item.dateLastCrawled,
        source: 'bing',
      }));
    } catch (error) {
      throw new Error(`Bing search failed: ${(error as Error).message}`);
    }
  }
}

/**
 * Web Search Tool
 */
export class WebSearchTool extends AtomicTool<
  WebSearchInputSchema,
  WebSearchOutputSchema,
  WebSearchConfig
> {
  readonly name = 'web.search';
  readonly description = 'Search the web for information using various search providers';
  readonly inputSchemaClass = WebSearchInputSchema;
  readonly outputSchemaClass = WebSearchOutputSchema;

  private provider: SearchProvider;

  constructor(config: WebSearchConfig) {
    super(config);
    this.provider = this.createProvider(config);
  }

  private createProvider(config: WebSearchConfig): SearchProvider {
    switch (config.provider) {
      case 'google':
        if (!config.apiKey) {
          throw new Error('Google search requires an API key');
        }
        return new GoogleSearchProvider(config.apiKey);
      
      case 'bing':
        if (!config.apiKey) {
          throw new Error('Bing search requires an API key');
        }
        return new BingSearchProvider(config.apiKey);
      
      case 'duckduckgo':
        return new DuckDuckGoProvider();
      
      case 'searxng':
        if (!config.baseUrl) {
          throw new Error('SearXNG requires a base URL');
        }
        return new SearXNGProvider(config.baseUrl);
      
      case 'custom':
        if (!config.customProvider) {
          throw new Error('Custom provider requires a customProvider implementation');
        }
        return config.customProvider;
      
      default:
        throw new Error(`Unknown search provider: ${config.provider}`);
    }
  }

  async run(input: WebSearchInputSchema): Promise<WebSearchOutputSchema> {
    const startTime = Date.now();
    
    const results = await this.provider.search(input.query, {
      maxResults: input.maxResults,
      language: input.language,
      region: input.region,
    });
    
    return new WebSearchOutputSchema({
      results,
      totalResults: results.length,
      query: input.query,
      searchTime: Date.now() - startTime,
    });
  }
}

/**
 * Create a web search tool with the specified provider
 */
export function createWebSearchTool(config: WebSearchConfig): WebSearchTool {
  return new WebSearchTool(config);
}
