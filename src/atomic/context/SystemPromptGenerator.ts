import { BaseContextProvider } from './ContextProvider';

/**
 * Configuration for system prompt generation
 */
export interface SystemPromptConfig {
  /** Background information about the agent's role and capabilities */
  background?: string[];
  /** Step-by-step instructions for the agent to follow */
  steps?: string[];
  /** Instructions for formatting output */
  outputInstructions?: string[];
  /** Custom sections with title and content */
  customSections?: Array<{ title: string; content: string[] }>;
}

/**
 * Generates structured system prompts for atomic agents.
 * Combines static configuration with dynamic context from providers.
 * 
 * @example
 * ```typescript
 * const generator = new SystemPromptGenerator({
 *   background: [
 *     'You are a helpful assistant.',
 *     'You specialize in answering questions about programming.',
 *   ],
 *   steps: [
 *     'Analyze the user question.',
 *     'Provide a clear, concise answer.',
 *     'Include code examples when relevant.',
 *   ],
 *   outputInstructions: [
 *     'Use markdown formatting.',
 *     'Keep responses under 500 words.',
 *   ],
 * });
 * 
 * const prompt = generator.generate(contextProviders);
 * ```
 */
export class SystemPromptGenerator {
  private config: SystemPromptConfig;

  constructor(config: SystemPromptConfig = {}) {
    this.config = config;
  }

  /**
   * Generate the complete system prompt
   */
  generate(contextProviders?: Map<string, BaseContextProvider>): string {
    const sections: string[] = [];

    // Background section
    if (this.config.background?.length) {
      sections.push('# Background');
      sections.push(this.config.background.join('\n'));
    }

    // Steps section
    if (this.config.steps?.length) {
      sections.push('\n# Steps');
      this.config.steps.forEach((step, i) => {
        sections.push(`${i + 1}. ${step}`);
      });
    }

    // Output instructions
    if (this.config.outputInstructions?.length) {
      sections.push('\n# Output Instructions');
      sections.push(this.config.outputInstructions.join('\n'));
    }

    // Custom sections
    if (this.config.customSections?.length) {
      for (const section of this.config.customSections) {
        sections.push(`\n# ${section.title}`);
        sections.push(section.content.join('\n'));
      }
    }

    // Dynamic context from providers
    if (contextProviders && contextProviders.size > 0) {
      sections.push('\n# Dynamic Context');
      for (const [name, provider] of contextProviders) {
        const info = provider.getInfo();
        if (info) {
          sections.push(`\n## ${provider.title || name}`);
          sections.push(info);
        }
      }
    }

    return sections.join('\n');
  }

  /**
   * Generate prompt with output schema instructions
   */
  generateWithSchema(
    contextProviders?: Map<string, BaseContextProvider>,
    outputSchemaDescription?: string
  ): string {
    let prompt = this.generate(contextProviders);

    if (outputSchemaDescription) {
      prompt += '\n\n# Response Format\n';
      prompt += 'You must respond with valid JSON matching the following schema:\n';
      prompt += '```json\n' + outputSchemaDescription + '\n```';
    }

    return prompt;
  }

  /**
   * Get the current configuration
   */
  getConfig(): SystemPromptConfig {
    return { ...this.config };
  }

  /**
   * Update the configuration
   */
  updateConfig(updates: Partial<SystemPromptConfig>): void {
    this.config = { ...this.config, ...updates };
  }

  /**
   * Add a background statement
   */
  addBackground(statement: string): void {
    if (!this.config.background) {
      this.config.background = [];
    }
    this.config.background.push(statement);
  }

  /**
   * Add a step
   */
  addStep(step: string): void {
    if (!this.config.steps) {
      this.config.steps = [];
    }
    this.config.steps.push(step);
  }

  /**
   * Add an output instruction
   */
  addOutputInstruction(instruction: string): void {
    if (!this.config.outputInstructions) {
      this.config.outputInstructions = [];
    }
    this.config.outputInstructions.push(instruction);
  }

  /**
   * Add a custom section
   */
  addCustomSection(title: string, content: string[]): void {
    if (!this.config.customSections) {
      this.config.customSections = [];
    }
    this.config.customSections.push({ title, content });
  }

  /**
   * Create a copy of this generator
   */
  clone(): SystemPromptGenerator {
    return new SystemPromptGenerator({
      background: this.config.background ? [...this.config.background] : undefined,
      steps: this.config.steps ? [...this.config.steps] : undefined,
      outputInstructions: this.config.outputInstructions ? [...this.config.outputInstructions] : undefined,
      customSections: this.config.customSections?.map(s => ({
        title: s.title,
        content: [...s.content],
      })),
    });
  }
}

/**
 * Create a simple system prompt generator from a single string
 */
export function createSimplePromptGenerator(systemPrompt: string): SystemPromptGenerator {
  return new SystemPromptGenerator({
    background: [systemPrompt],
  });
}
