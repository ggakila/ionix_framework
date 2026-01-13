export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  description: string;
  contextWindow: number;
  pricing: 'free' | 'low' | 'medium' | 'high';
  useCase: string[];
  recommended: boolean;
}

export class ModelRegistry {
  private static models: Map<string, ModelInfo[]> = new Map();

  static {
    // Initialize all provider models
    this.initializeModels();
  }

  private static initializeModels(): void {
    // OpenAI Models
    this.models.set('openai', [
      {
        id: 'gpt-4o',
        name: 'GPT-4o',
        provider: 'openai',
        description: 'Most capable multimodal model with vision and audio',
        contextWindow: 128000,
        pricing: 'high',
        useCase: ['general', 'multimodal', 'complex-reasoning'],
        recommended: true
      },
      {
        id: 'gpt-4-turbo',
        name: 'GPT-4 Turbo',
        provider: 'openai',
        description: 'Fast and cost-effective GPT-4 variant',
        contextWindow: 128000,
        pricing: 'medium',
        useCase: ['general', 'coding', 'analysis'],
        recommended: false
      },
      {
        id: 'gpt-4',
        name: 'GPT-4',
        provider: 'openai',
        description: 'Original GPT-4 model with excellent reasoning',
        contextWindow: 8192,
        pricing: 'high',
        useCase: ['complex-reasoning', 'creative-writing'],
        recommended: false
      },
      {
        id: 'gpt-3.5-turbo',
        name: 'GPT-3.5 Turbo',
        provider: 'openai',
        description: 'Fast and affordable model for simple tasks',
        contextWindow: 16385,
        pricing: 'low',
        useCase: ['simple-tasks', 'chatbots', 'basic-coding'],
        recommended: false
      }
    ]);

    // Anthropic Models
    this.models.set('anthropic', [
      {
        id: 'claude-3-5-sonnet-20241022',
        name: 'Claude 3.5 Sonnet',
        provider: 'anthropic',
        description: 'Best balance of intelligence, speed, and cost',
        contextWindow: 200000,
        pricing: 'medium',
        useCase: ['general', 'coding', 'analysis', 'writing'],
        recommended: true
      },
      {
        id: 'claude-3-opus-20240229',
        name: 'Claude 3 Opus',
        provider: 'anthropic',
        description: 'Most powerful model for complex tasks',
        contextWindow: 200000,
        pricing: 'high',
        useCase: ['complex-reasoning', 'research', 'creative-writing'],
        recommended: false
      },
      {
        id: 'claude-3-haiku-20240307',
        name: 'Claude 3 Haiku',
        provider: 'anthropic',
        description: 'Fastest model for simple tasks',
        contextWindow: 200000,
        pricing: 'low',
        useCase: ['simple-tasks', 'quick-responses', 'basic-analysis'],
        recommended: false
      }
    ]);

    // Google Gemini Models
    this.models.set('gemini', [
      {
        id: 'gemini-2.0-flash-exp',
        name: 'Gemini 2.0 Flash',
        provider: 'gemini',
        description: 'Latest experimental model with enhanced capabilities',
        contextWindow: 1000000,
        pricing: 'medium',
        useCase: ['general', 'multimodal', 'long-context'],
        recommended: true
      },
      {
        id: 'gemini-1.5-pro',
        name: 'Gemini 1.5 Pro',
        provider: 'gemini',
        description: 'Most capable production model with 1M context',
        contextWindow: 1000000,
        pricing: 'high',
        useCase: ['complex-reasoning', 'long-documents', 'multimodal'],
        recommended: false
      },
      {
        id: 'gemini-1.5-flash',
        name: 'Gemini 1.5 Flash',
        provider: 'gemini',
        description: 'Fast and efficient model for most tasks',
        contextWindow: 1000000,
        pricing: 'low',
        useCase: ['general', 'quick-tasks', 'chatbots'],
        recommended: false
      }
    ]);

    // Local Models
    this.models.set('local', [
      {
        id: 'llama3.1:8b',
        name: 'Llama 3.1 8B',
        provider: 'local',
        description: 'Latest Llama model, good balance of size and capability',
        contextWindow: 128000,
        pricing: 'free',
        useCase: ['general', 'coding', 'local-deployment'],
        recommended: true
      },
      {
        id: 'llama3:8b',
        name: 'Llama 3 8B',
        provider: 'local',
        description: 'Stable Llama 3 model for general use',
        contextWindow: 8192,
        pricing: 'free',
        useCase: ['general', 'chatbots'],
        recommended: false
      },
      {
        id: 'codellama:7b',
        name: 'Code Llama 7B',
        provider: 'local',
        description: 'Specialized model for code generation',
        contextWindow: 16384,
        pricing: 'free',
        useCase: ['coding', 'code-completion'],
        recommended: false
      },
      {
        id: 'mistral:7b',
        name: 'Mistral 7B',
        provider: 'local',
        description: 'Efficient model with good performance',
        contextWindow: 32768,
        pricing: 'free',
        useCase: ['general', 'efficient-inference'],
        recommended: false
      }
    ]);
  }

  static getModelsForProvider(provider: string): ModelInfo[] {
    return this.models.get(provider) || [];
  }

  static getModelInfo(modelId: string): ModelInfo | undefined {
    for (const models of this.models.values()) {
      const model = models.find(m => m.id === modelId);
      if (model) return model;
    }
    return undefined;
  }

  static getRecommendedModel(provider: string): ModelInfo | undefined {
    const models = this.getModelsForProvider(provider);
    return models.find(m => m.recommended) || models[0];
  }

  static getAllProviders(): string[] {
    return Array.from(this.models.keys());
  }

  static formatModelForDisplay(model: ModelInfo): string {
    const pricingEmoji = {
      free: '🆓',
      low: '💰',
      medium: '💰💰',
      high: '💰💰💰'
    };

    const contextK = Math.round(model.contextWindow / 1000);
    const contextDisplay = contextK >= 1000 ? `${Math.round(contextK / 1000)}M` : `${contextK}K`;
    
    return `${model.name} ${model.recommended ? '⭐' : ''} - ${model.description} (${contextDisplay} context, ${pricingEmoji[model.pricing]})`;
  }

  static getPricingDisplay(pricing: ModelInfo['pricing']): string {
    const displays = {
      free: '🆓 Free',
      low: '💰 Low cost',
      medium: '💰💰 Medium cost', 
      high: '💰💰💰 High cost'
    };
    return displays[pricing];
  }
}