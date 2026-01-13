/**
 * Base class for context providers that inject dynamic information
 * into agent system prompts at runtime.
 * 
 * @example
 * ```typescript
 * class WeatherProvider extends BaseContextProvider {
 *   title = 'Current Weather';
 *   
 *   getInfo(): string {
 *     return `Temperature: 72°F, Conditions: Sunny`;
 *   }
 * }
 * 
 * agent.registerContextProvider('weather', new WeatherProvider());
 * ```
 */
export abstract class BaseContextProvider {
  /**
   * Title for this context section in the system prompt
   */
  abstract readonly title: string;

  /**
   * Get the dynamic context information.
   * Return empty string if no context is available.
   */
  abstract getInfo(): string;
}

/**
 * Context provider that returns the current date and time
 */
export class CurrentTimeProvider extends BaseContextProvider {
  readonly title = 'Current Time';

  getInfo(): string {
    const now = new Date();
    return `Current date and time: ${now.toISOString()}\nTimezone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`;
  }
}

/**
 * Context provider for search results
 */
export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export class SearchResultsProvider extends BaseContextProvider {
  readonly title = 'Search Results';
  private results: SearchResult[] = [];

  setResults(results: SearchResult[]): void {
    this.results = results;
  }

  clearResults(): void {
    this.results = [];
  }

  getInfo(): string {
    if (this.results.length === 0) {
      return 'No search results available.';
    }

    return this.results
      .map((r, i) => `${i + 1}. ${r.title}\n   ${r.snippet}\n   URL: ${r.url}`)
      .join('\n\n');
  }
}

/**
 * Context provider for custom key-value data
 */
export class DataContextProvider extends BaseContextProvider {
  readonly title: string;
  private data: Record<string, unknown> = {};

  constructor(title: string) {
    super();
    this.title = title;
  }

  set(key: string, value: unknown): void {
    this.data[key] = value;
  }

  get(key: string): unknown {
    return this.data[key];
  }

  delete(key: string): void {
    delete this.data[key];
  }

  clear(): void {
    this.data = {};
  }

  getInfo(): string {
    const entries = Object.entries(this.data);
    if (entries.length === 0) {
      return 'No data available.';
    }

    return entries
      .map(([key, value]) => `- ${key}: ${JSON.stringify(value)}`)
      .join('\n');
  }
}

/**
 * Context provider that combines multiple providers
 */
export class CompositeContextProvider extends BaseContextProvider {
  readonly title: string;
  private providers: BaseContextProvider[] = [];

  constructor(title: string) {
    super();
    this.title = title;
  }

  addProvider(provider: BaseContextProvider): void {
    this.providers.push(provider);
  }

  removeProvider(provider: BaseContextProvider): void {
    const index = this.providers.indexOf(provider);
    if (index !== -1) {
      this.providers.splice(index, 1);
    }
  }

  getInfo(): string {
    const sections = this.providers
      .map(p => {
        const info = p.getInfo();
        if (!info) return '';
        return `### ${p.title}\n${info}`;
      })
      .filter(s => s.length > 0);

    return sections.join('\n\n');
  }
}

/**
 * Context provider that executes a function to get context
 */
export class FunctionContextProvider extends BaseContextProvider {
  readonly title: string;
  private fn: () => string;

  constructor(title: string, fn: () => string) {
    super();
    this.title = title;
    this.fn = fn;
  }

  getInfo(): string {
    return this.fn();
  }
}
