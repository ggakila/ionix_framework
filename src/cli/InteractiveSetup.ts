import * as readline from 'readline';
import * as fs from 'fs';
import * as path from 'path';
import inquirer from 'inquirer';
import ora from 'ora';
import boxen from 'boxen';
import figlet from 'figlet';
import { AnimationEngine } from './animations/AnimationEngine';
import { PixelArt } from './animations/PixelArt';
import { colors } from './animations/ColorTheme';
import { ModelRegistry, ModelInfo } from './models/ModelRegistry';

export interface SetupOptions {
  projectName: string;
  llmProviders: string[];
  selectedModels: Record<string, string>; // provider -> model mapping
  integrations: string[];
  features: string[];
  agentPersonality: string;
  typescript: boolean;
  git: boolean;
  deployment: string[];
  security: string[];
}

export interface PromptChoice {
  value: string;
  label: string;
  description?: string;
  selected?: boolean;
}

// Available LLM providers with pixel art icons
export const LLM_PROVIDERS: PromptChoice[] = [
  { value: 'openai', label: '▓▓▓ OpenAI', description: 'GPT-4o, GPT-4, GPT-3.5 (requires OPENAI_API_KEY)' },
  { value: 'anthropic', label: '███ Anthropic', description: 'Claude 3.5, Claude 3 Opus/Haiku (requires ANTHROPIC_API_KEY)' },
  { value: 'gemini', label: '◆◆◆ Google Gemini', description: 'Gemini 2.0, Gemini 1.5 Pro/Flash (requires GEMINI_API_KEY)' },
  { value: 'local', label: '▒▒▒ Local Model', description: 'Llama, CodeLlama, Mistral (no API key needed)' },
];

// Available integrations with pixel art icons
export const INTEGRATIONS: PromptChoice[] = [
  { value: 'http', label: '▓▓▓ HTTP/REST', description: 'Make HTTP requests to APIs', selected: true },
  { value: 'webhook', label: '▒▒▒ Webhooks', description: 'Receive and send webhooks' },
  { value: 'scheduler', label: '███ Scheduler', description: 'Cron jobs and scheduled tasks' },
  { value: 'email', label: '▓▓▓ Email', description: 'Send emails via SMTP' },
  { value: 'slack', label: '▒▒▒ Slack', description: 'Slack messaging integration' },
  { value: 'whatsapp', label: '███ WhatsApp', description: 'WhatsApp Business API' },
  { value: 'telegram', label: '▓▓▓ Telegram', description: 'Telegram Bot API' },
  { value: 'google-docs', label: '▒▒▒ Google Docs', description: 'Google Docs API' },
  { value: 'google-sheets', label: '███ Google Sheets', description: 'Google Sheets API' },
  { value: 'google-drive', label: '▓▓▓ Google Drive', description: 'Google Drive API' },
  { value: 'sql', label: '▒▒▒ SQL Database', description: 'PostgreSQL, MySQL, SQLite' },
  { value: 'mongodb', label: '███ MongoDB', description: 'MongoDB connector' },
  { value: 'redis', label: '▓▓▓ Redis', description: 'Redis cache/store' },
  { value: 's3', label: '▒▒▒ Amazon S3', description: 'S3 file storage' },
  { value: 'filesystem', label: '███ File System', description: 'Local file operations' },
];

// Available features with pixel art icons
export const FEATURES: PromptChoice[] = [
  { value: 'workflows', label: '▓▓▓ Workflows', description: 'DAG-based workflow execution', selected: true },
  { value: 'agents', label: '███ AI Agents', description: 'Autonomous AI agents with tool use', selected: true },
  { value: 'credentials', label: '▒▒▒ Credential Manager', description: 'Encrypted credential storage' },
  { value: 'security', label: '▓▓▓ Security', description: 'RBAC, rate limiting, audit logs' },
  { value: 'plugins', label: '███ Plugin System', description: 'Extensible plugin architecture' },
  { value: 'payments', label: '▒▒▒ Payments', description: 'Stripe, PayPal, M-Pesa integration' },
];

// Deployment options with pixel art icons
export const DEPLOYMENT_OPTIONS: PromptChoice[] = [
  { value: 'docker', label: '▓▓▓ Docker', description: 'Containerized deployment with Dockerfile' },
  { value: 'docker-compose', label: '███ Docker Compose', description: 'Multi-service setup with databases' },
  { value: 'kubernetes', label: '▒▒▒ Kubernetes', description: 'K8s manifests for production deployment' },
  { value: 'railway', label: '▓▓▓ Railway', description: 'One-click Railway deployment' },
  { value: 'vercel', label: '███ Vercel', description: 'Serverless deployment on Vercel' },
  { value: 'aws-lambda', label: '▒▒▒ AWS Lambda', description: 'Serverless functions on AWS' },
  { value: 'systemd', label: '▓▓▓ Systemd Service', description: 'Linux service configuration' },
];

// Security enhancements with pixel art icons
export const SECURITY_OPTIONS: PromptChoice[] = [
  { value: 'https-only', label: '▓▓▓ HTTPS Only', description: 'Force HTTPS and security headers', selected: true },
  { value: 'api-keys', label: '███ API Key Authentication', description: 'Secure API access with keys' },
  { value: 'jwt', label: '▒▒▒ JWT Authentication', description: 'JSON Web Token authentication' },
  { value: 'rate-limiting', label: '▓▓▓ Rate Limiting', description: 'Prevent API abuse and DoS attacks' },
  { value: 'input-validation', label: '███ Input Validation', description: 'Strict input sanitization' },
  { value: 'audit-logging', label: '▒▒▒ Audit Logging', description: 'Security event logging' },
  { value: 'secrets-manager', label: '▓▓▓ Secrets Manager', description: 'External secrets management' },
];

// Agent personality presets
export const AGENT_PERSONALITIES: PromptChoice[] = [
  { value: 'helpful', label: 'Helpful Assistant', description: 'Friendly and supportive' },
  { value: 'professional', label: 'Professional', description: 'Formal and business-focused' },
  { value: 'concise', label: 'Concise', description: 'Brief and to-the-point' },
  { value: 'creative', label: 'Creative', description: 'Imaginative and exploratory' },
  { value: 'custom', label: 'Custom', description: 'Define your own personality' },
];

export class InteractivePrompt {
  private rl: readline.Interface;

  constructor() {
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
  }

  async text(question: string, defaultValue?: string): Promise<string> {
    const prompt = defaultValue ? `${question} (${defaultValue}): ` : `${question}: `;
    return new Promise((resolve) => {
      this.rl.question(prompt, (answer) => {
        resolve(answer.trim() || defaultValue || '');
      });
    });
  }

  async confirm(question: string, defaultValue = true): Promise<boolean> {
    const hint = defaultValue ? '(Y/n)' : '(y/N)';
    return new Promise((resolve) => {
      this.rl.question(`${question} ${hint}: `, (answer) => {
        const normalized = answer.trim().toLowerCase();
        if (normalized === '') resolve(defaultValue);
        else resolve(normalized === 'y' || normalized === 'yes');
      });
    });
  }

  async select(question: string, choices: PromptChoice[]): Promise<string> {
    console.log(`\n${question}`);
    choices.forEach((choice, index) => {
      const desc = choice.description ? ` - ${choice.description}` : '';
      console.log(`  ${index + 1}. ${choice.label}${desc}`);
    });

    return new Promise((resolve) => {
      const ask = () => {
        this.rl.question('\nEnter number: ', (answer) => {
          const index = parseInt(answer.trim(), 10) - 1;
          if (index >= 0 && index < choices.length) {
            resolve(choices[index].value);
          } else {
            console.log('Invalid selection. Please try again.');
            ask();
          }
        });
      };
      ask();
    });
  }

  async multiSelect(question: string, choices: PromptChoice[]): Promise<string[]> {
    console.log(`\n${question}`);
    console.log('(Enter numbers separated by commas, or "all" for all, "none" to skip)\n');
    
    choices.forEach((choice, index) => {
      const selected = choice.selected ? '✓' : ' ';
      const desc = choice.description ? ` - ${choice.description}` : '';
      console.log(`  [${selected}] ${index + 1}. ${choice.label}${desc}`);
    });

    return new Promise((resolve) => {
      const ask = () => {
        this.rl.question('\nEnter numbers (e.g., 1,2,3) or "all"/"none": ', (answer) => {
          const normalized = answer.trim().toLowerCase();
          
          if (normalized === 'all') {
            resolve(choices.map(c => c.value));
            return;
          }
          if (normalized === '' || normalized === 'none') {
            resolve(choices.filter(c => c.selected).map(c => c.value));
            return;
          }

          const indices = normalized.split(',').map(s => parseInt(s.trim(), 10) - 1);
          const valid = indices.every(i => i >= 0 && i < choices.length);
          
          if (valid) {
            resolve(indices.map(i => choices[i].value));
          } else {
            console.log('Invalid selection. Please try again.');
            ask();
          }
        });
      };
      ask();
    });
  }

  close(): void {
    this.rl.close();
  }
}

export class SetupWizard {
  private animationEngine: AnimationEngine;

  constructor() {
    this.animationEngine = new AnimationEngine();
  }

  async run(projectName?: string): Promise<SetupOptions> {
    // Show animated logo
    await this.animationEngine.playLogo(2000);
    
    console.log();
    console.log(colors.brandGradient('Welcome to Ionix Framework Setup!'));
    console.log(colors.muted('Let\'s create your AI-powered application...'));
    console.log();

    // Project name
    const name = await this.getProjectName(projectName);

    // LLM Providers
    await this.showSectionHeader('▓▓▓ LLM Providers', 'Choose your AI language models');
    const llmProviders = await this.selectLLMProviders();

    // Model Selection for each provider
    const selectedModels: Record<string, string> = {};
    for (const provider of llmProviders) {
      const model = await this.selectModelForProvider(provider);
      selectedModels[provider] = model;
    }

    // Integrations
    await this.showSectionHeader('███ Integrations', 'Connect to external services');
    const integrations = await this.selectIntegrations();

    // Features
    await this.showSectionHeader('▒▒▒ Features', 'Enable powerful capabilities');
    const features = await this.selectFeatures();

    // Agent personality
    await this.showSectionHeader('▓▓▓ Agent Configuration', 'Customize your AI agent');
    const agentPersonality = await this.selectAgentPersonality();

    // TypeScript
    const typescript = await this.confirmTypeScript();

    // Deployment options
    await this.showSectionHeader('███ Deployment', 'Choose deployment targets');
    const deployment = await this.selectDeployment();

    // Security options
    await this.showSectionHeader('▒▒▒ Security', 'Protect your application');
    const security = await this.selectSecurity();

    // Git
    const git = await this.confirmGit();

    // Show completion animation
    await this.animationEngine.celebrationAnimation();

    return {
      projectName: name,
      llmProviders,
      selectedModels,
      integrations,
      features,
      agentPersonality,
      typescript,
      git,
      deployment,
      security,
    };
  }

  private async getProjectName(defaultName?: string): Promise<string> {
    if (defaultName) return defaultName;

    const { name } = await inquirer.prompt([
      {
        type: 'input',
        name: 'name',
        message: colors.brandGradient('What is your project name?'),
        default: 'my-ionix-app',
        validate: (input: string) => {
          if (!input.trim()) return 'Project name is required';
          if (!/^[a-z0-9-_]+$/i.test(input)) return 'Project name can only contain letters, numbers, hyphens, and underscores';
          return true;
        }
      }
    ]);

    return name;
  }

  private async selectLLMProviders(): Promise<string[]> {
    const { providers } = await inquirer.prompt([
      {
        type: 'checkbox',
        name: 'providers',
        message: colors.brandGradient('Which LLM providers would you like to use?'),
        choices: LLM_PROVIDERS.map(p => ({
          name: `${p.label} - ${colors.muted(p.description || '')}`,
          value: p.value,
          checked: p.selected || false
        })),
        validate: (choices: string[]) => {
          if (choices.length === 0) return 'Please select at least one LLM provider';
          return true;
        }
      }
    ]);

    return providers;
  }

  private async selectModelForProvider(provider: string): Promise<string> {
    const models = ModelRegistry.getModelsForProvider(provider);
    const providerName = LLM_PROVIDERS.find(p => p.value === provider)?.label || provider;

    console.log();
    console.log(colors.brandGradient(`▓▓▓ Select model for ${providerName}:`));
    console.log();

    const { model } = await inquirer.prompt([
      {
        type: 'list',
        name: 'model',
        message: colors.brandGradient(`Choose a model for ${providerName}:`),
        choices: models.map(m => ({
          name: this.formatModelChoice(m),
          value: m.id,
        })),
        default: ModelRegistry.getRecommendedModel(provider)?.id
      }
    ]);

    return model;
  }

  private formatModelChoice(model: ModelInfo): string {
    const star = model.recommended ? colors.warning('⭐ ') : '   ';
    const name = colors.bold(model.name);
    const pricing = ModelRegistry.getPricingDisplay(model.pricing);
    const context = colors.muted(`(${Math.round(model.contextWindow / 1000)}K context)`);
    const description = colors.muted(model.description);
    
    return `${star}${name} ${pricing} ${context}\n     ${description}`;
  }

  private async selectIntegrations(): Promise<string[]> {
    const { integrations } = await inquirer.prompt([
      {
        type: 'checkbox',
        name: 'integrations',
        message: colors.brandGradient('Which integrations would you like to include?'),
        choices: INTEGRATIONS.map(i => ({
          name: `${i.label} - ${colors.muted(i.description || '')}`,
          value: i.value,
          checked: i.selected || false
        }))
      }
    ]);

    return integrations;
  }

  private async selectFeatures(): Promise<string[]> {
    const { features } = await inquirer.prompt([
      {
        type: 'checkbox',
        name: 'features',
        message: colors.brandGradient('Which features would you like to enable?'),
        choices: FEATURES.map(f => ({
          name: `${f.label} - ${colors.muted(f.description || '')}`,
          value: f.value,
          checked: f.selected || false
        }))
      }
    ]);

    return features;
  }

  private async selectAgentPersonality(): Promise<string> {
    const { personality } = await inquirer.prompt([
      {
        type: 'list',
        name: 'personality',
        message: colors.brandGradient('Choose a default agent personality:'),
        choices: AGENT_PERSONALITIES.map(p => ({
          name: `${p.label} - ${colors.muted(p.description || '')}`,
          value: p.value
        }))
      }
    ]);

    if (personality === 'custom') {
      const { customPersonality } = await inquirer.prompt([
        {
          type: 'input',
          name: 'customPersonality',
          message: colors.brandGradient('Describe your agent personality:'),
          default: 'You are a helpful AI assistant.'
        }
      ]);
      return customPersonality;
    }

    return personality;
  }

  private async confirmTypeScript(): Promise<boolean> {
    const { typescript } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'typescript',
        message: colors.brandGradient('Use TypeScript?'),
        default: true
      }
    ]);

    return typescript;
  }

  private async selectDeployment(): Promise<string[]> {
    const { deployment } = await inquirer.prompt([
      {
        type: 'checkbox',
        name: 'deployment',
        message: colors.brandGradient('How would you like to deploy your application?'),
        choices: DEPLOYMENT_OPTIONS.map(d => ({
          name: `${d.label} - ${colors.muted(d.description || '')}`,
          value: d.value
        }))
      }
    ]);

    return deployment;
  }

  private async selectSecurity(): Promise<string[]> {
    const { security } = await inquirer.prompt([
      {
        type: 'checkbox',
        name: 'security',
        message: colors.brandGradient('Which security features would you like to enable?'),
        choices: SECURITY_OPTIONS.map(s => ({
          name: `${s.label} - ${colors.muted(s.description || '')}`,
          value: s.value,
          checked: s.selected || false
        }))
      }
    ]);

    return security;
  }

  private async confirmGit(): Promise<boolean> {
    const { git } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'git',
        message: colors.brandGradient('Initialize a git repository?'),
        default: true
      }
    ]);

    return git;
  }

  private async showSectionHeader(title: string, subtitle: string): Promise<void> {
    console.log();
    console.log(boxen(colors.brandGradient(title), {
      padding: { top: 0, bottom: 0, left: 1, right: 1 },
      margin: { top: 1, bottom: 0, left: 0, right: 0 },
      borderStyle: 'round',
      borderColor: 'blue'
    }));
    console.log(colors.muted(subtitle));
    console.log();
  }
}

export class ProjectGenerator {

  async generate(options: SetupOptions, targetDir: string): Promise<void> {
    const projectDir = path.join(targetDir, options.projectName);

    // Create directories
    this.createDirectories(projectDir, options);

    // Generate files
    await this.generatePackageJson(projectDir, options);
    await this.generateTsConfig(projectDir, options);
    await this.generateConfig(projectDir, options);
    await this.generateEnvFile(projectDir, options);
    await this.generateEntryPoint(projectDir, options);
    await this.generateExampleAgent(projectDir, options);

    // Generate payment examples if payments feature is selected
    if (options.features.includes('payments')) {
      await this.generatePaymentExamples(projectDir, options);
    }

    // Generate deployment files
    await this.generateDeploymentFiles(projectDir, options);

    // Generate security files
    await this.generateSecurityFiles(projectDir, options);

    if (options.git) {
      await this.generateGitIgnore(projectDir);
    }

    console.log(`\n✅ Project created at ${projectDir}`);
    this.printNextSteps(options);
  }

  private createDirectories(projectDir: string, options: SetupOptions): void {
    const dirs = [
      projectDir,
      path.join(projectDir, 'src'),
      path.join(projectDir, 'src', 'agents'),
    ];

    if (options.features.includes('workflows')) {
      dirs.push(path.join(projectDir, 'src', 'workflows'));
    }
    if (options.integrations.length > 0) {
      dirs.push(path.join(projectDir, 'src', 'tools'));
    }

    for (const dir of dirs) {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
  }

  private async generatePackageJson(projectDir: string, options: SetupOptions): Promise<void> {
    const dependencies: Record<string, string> = {
      '@ggakila/ionix-framework': '^0.1.0',
    };

    const devDependencies: Record<string, string> = {
      jest: '^29.0.0',
    };

    // Add TypeScript dependencies
    if (options.typescript) {
      devDependencies['@types/node'] = '^20.0.0';
      devDependencies['typescript'] = '^5.0.0';
      devDependencies['ts-node'] = '^10.0.0';
      devDependencies['@types/jest'] = '^29.0.0';
    }

    // Add security dependencies
    if (options.security.includes('input-validation')) {
      dependencies['joi'] = '^17.11.0';
      if (options.typescript) {
        devDependencies['@types/joi'] = '^17.2.0';
      }
    }

    if (options.security.includes('jwt')) {
      dependencies['jsonwebtoken'] = '^9.0.2';
      if (options.typescript) {
        devDependencies['@types/jsonwebtoken'] = '^9.0.5';
      }
    }

    if (options.security.includes('rate-limiting')) {
      dependencies['express-rate-limit'] = '^7.1.5';
    }

    // Add deployment dependencies
    if (options.deployment.includes('aws-lambda')) {
      dependencies['aws-lambda'] = '^1.0.7';
      if (options.typescript) {
        devDependencies['@types/aws-lambda'] = '^8.10.130';
      }
    }

    // Add integration-specific dependencies
    if (options.integrations.includes('email')) {
      dependencies['nodemailer'] = '^6.9.7';
      if (options.typescript) {
        devDependencies['@types/nodemailer'] = '^6.4.14';
      }
    }

    const scripts: Record<string, string> = {
      test: 'jest',
    };

    if (options.typescript) {
      scripts.build = 'tsc';
      scripts.start = 'node dist/index.js';
      scripts.dev = 'ts-node src/index.ts';
      scripts['type-check'] = 'tsc --noEmit';
    } else {
      scripts.start = 'node src/index.js';
      scripts.dev = 'nodemon src/index.js';
      devDependencies.nodemon = '^3.0.2';
    }

    // Add deployment scripts
    if (options.deployment.includes('docker')) {
      scripts['docker:build'] = `docker build -t ${options.projectName} .`;
      scripts['docker:run'] = `docker run -p 3000:3000 ${options.projectName}`;
    }

    if (options.deployment.includes('docker-compose')) {
      scripts['compose:up'] = 'docker-compose up -d';
      scripts['compose:down'] = 'docker-compose down';
      scripts['compose:logs'] = 'docker-compose logs -f';
    }

    if (options.deployment.includes('kubernetes')) {
      scripts['k8s:deploy'] = 'kubectl apply -f k8s/';
      scripts['k8s:delete'] = 'kubectl delete -f k8s/';
    }

    // Add security scripts
    if (options.security.length > 0) {
      scripts['security:audit'] = 'npm audit';
      scripts['security:fix'] = 'npm audit fix';
    }

    const pkg = {
      name: options.projectName,
      version: '1.0.0',
      description: 'Ionix AI Agent Project',
      main: options.typescript ? 'dist/index.js' : 'src/index.js',
      scripts,
      dependencies,
      devDependencies,
      engines: {
        node: '>=18.0.0',
      },
      keywords: [
        'ionix',
        'ai',
        'agent',
        'automation',
        ...options.integrations,
        ...options.features,
      ],
    };

    fs.writeFileSync(
      path.join(projectDir, 'package.json'),
      JSON.stringify(pkg, null, 2)
    );
  }

  private async generateTsConfig(projectDir: string, options: SetupOptions): Promise<void> {
    if (!options.typescript) return;

    const tsconfig = {
      compilerOptions: {
        target: 'ES2020',
        module: 'commonjs',
        lib: ['ES2020'],
        outDir: './dist',
        rootDir: './src',
        strict: true,
        esModuleInterop: true,
        skipLibCheck: true,
        forceConsistentCasingInFileNames: true,
        declaration: true,
      },
      include: ['src/**/*'],
      exclude: ['node_modules', 'dist'],
    };

    fs.writeFileSync(
      path.join(projectDir, 'tsconfig.json'),
      JSON.stringify(tsconfig, null, 2)
    );
  }

  private async generateConfig(projectDir: string, options: SetupOptions): Promise<void> {
    const ext = options.typescript ? 'ts' : 'js';
    const exportKeyword = options.typescript ? 'export default' : 'module.exports =';

    const llmConfig = this.generateLLMConfig(options);
    const integrationsConfig = this.generateIntegrationsConfig(options);

    const content = `/**
 * Ionix Configuration
 * Generated by create-ionix
 */
${exportKeyword} {
  runtime: {
    name: '${options.projectName}',
    version: '1.0.0',
  },
  llm: {
    defaultProvider: '${options.llmProviders[0] || 'openai'}',
    providers: {
${llmConfig}
    },
  },
  integrations: {
${integrationsConfig}
  },
  features: {
    workflows: ${options.features.includes('workflows')},
    agents: ${options.features.includes('agents')},
    credentials: ${options.features.includes('credentials')},
    security: ${options.features.includes('security')},
    plugins: ${options.features.includes('plugins')},
    payments: ${options.features.includes('payments')},
  },
  agent: {
    defaultPersonality: '${this.escapeString(options.agentPersonality)}',
  },
};
`;

    fs.writeFileSync(path.join(projectDir, 'src', `config.${ext}`), content);
  }

  private generateLLMConfig(options: SetupOptions): string {
    const configs: string[] = [];

    if (options.llmProviders.includes('openai')) {
      configs.push(`      openai: {
        apiKey: process.env.OPENAI_API_KEY,
        model: '${options.selectedModels.openai || 'gpt-4o'}',
      }`);
    }
    if (options.llmProviders.includes('anthropic')) {
      configs.push(`      anthropic: {
        apiKey: process.env.ANTHROPIC_API_KEY,
        model: '${options.selectedModels.anthropic || 'claude-3-5-sonnet-20241022'}',
      }`);
    }
    if (options.llmProviders.includes('gemini')) {
      configs.push(`      gemini: {
        apiKey: process.env.GEMINI_API_KEY,
        model: '${options.selectedModels.gemini || 'gemini-2.0-flash-exp'}',
      }`);
    }
    if (options.llmProviders.includes('local')) {
      configs.push(`      local: {
        baseUrl: process.env.LOCAL_LLM_URL || 'http://localhost:11434',
        model: '${options.selectedModels.local || 'llama3.1:8b'}',
      }`);
    }

    return configs.join(',\n');
  }

  private generateIntegrationsConfig(options: SetupOptions): string {
    const configs: string[] = [];

    for (const integration of options.integrations) {
      configs.push(`    '${integration}': { enabled: true }`);
    }

    return configs.join(',\n');
  }

  private async generateEnvFile(projectDir: string, options: SetupOptions): Promise<void> {
    const lines: string[] = ['# Ionix Environment Variables', '# Generated based on your selections', ''];

    // Core application settings
    lines.push('# Application Configuration');
    lines.push(`NODE_ENV=development`);
    lines.push(`PORT=3000`);
    lines.push('');

    // LLM Provider configurations (only selected ones)
    if (options.llmProviders.includes('openai')) {
      lines.push('# OpenAI Configuration');
      lines.push('OPENAI_API_KEY=your-openai-api-key-here');
      lines.push('# Optional: OPENAI_ORG_ID=your-org-id');
      lines.push('');
    }
    if (options.llmProviders.includes('anthropic')) {
      lines.push('# Anthropic Configuration');
      lines.push('ANTHROPIC_API_KEY=your-anthropic-api-key-here');
      lines.push('');
    }
    if (options.llmProviders.includes('gemini')) {
      lines.push('# Google Gemini Configuration');
      lines.push('GEMINI_API_KEY=your-gemini-api-key-here');
      lines.push('# Get your API key from: https://makersuite.google.com/app/apikey');
      lines.push('');
    }
    if (options.llmProviders.includes('local')) {
      lines.push('# Local LLM Configuration');
      lines.push('LOCAL_LLM_URL=http://localhost:11434');
      lines.push('# For Ollama: LOCAL_LLM_MODEL=llama2');
      lines.push('');
    }

    // Integration-specific env vars (only selected ones)
    if (options.integrations.includes('email')) {
      lines.push('# Email Configuration (SMTP)');
      lines.push('SMTP_HOST=smtp.gmail.com');
      lines.push('SMTP_PORT=587');
      lines.push('SMTP_SECURE=false');
      lines.push('SMTP_USER=your-email@gmail.com');
      lines.push('SMTP_PASS=your-app-password');
      lines.push('');
    }
    
    if (options.integrations.includes('slack')) {
      lines.push('# Slack Configuration');
      lines.push('SLACK_BOT_TOKEN=xoxb-your-bot-token');
      lines.push('SLACK_SIGNING_SECRET=your-signing-secret');
      lines.push('');
    }
    
    if (options.integrations.includes('whatsapp')) {
      lines.push('# WhatsApp Business API');
      lines.push('WHATSAPP_TOKEN=your-whatsapp-token');
      lines.push('WHATSAPP_PHONE_ID=your-phone-number-id');
      lines.push('WHATSAPP_VERIFY_TOKEN=your-verify-token');
      lines.push('');
    }
    
    if (options.integrations.includes('telegram')) {
      lines.push('# Telegram Bot Configuration');
      lines.push('TELEGRAM_BOT_TOKEN=your-bot-token');
      lines.push('');
    }
    
    if (options.integrations.includes('google-docs') || 
        options.integrations.includes('google-sheets') || 
        options.integrations.includes('google-drive')) {
      lines.push('# Google Workspace Configuration');
      lines.push('GOOGLE_CLIENT_ID=your-client-id');
      lines.push('GOOGLE_CLIENT_SECRET=your-client-secret');
      lines.push('GOOGLE_REDIRECT_URI=http://localhost:3000/auth/google/callback');
      lines.push('# Service Account (alternative to OAuth)');
      lines.push('# GOOGLE_SERVICE_ACCOUNT_KEY=path/to/service-account.json');
      lines.push('');
    }
    
    if (options.integrations.includes('sql')) {
      lines.push('# Database Configuration');
      lines.push('DATABASE_URL=postgresql://user:password@localhost:5432/ionix_db');
      lines.push('# Alternative formats:');
      lines.push('# DATABASE_URL=mysql://user:password@localhost:3306/ionix_db');
      lines.push('# DATABASE_URL=sqlite:./data/ionix.db');
      lines.push('');
    }
    
    if (options.integrations.includes('mongodb')) {
      lines.push('# MongoDB Configuration');
      lines.push('MONGODB_URI=mongodb://localhost:27017/ionix');
      lines.push('# For MongoDB Atlas:');
      lines.push('# MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/ionix');
      lines.push('');
    }
    
    if (options.integrations.includes('redis')) {
      lines.push('# Redis Configuration');
      lines.push('REDIS_URL=redis://localhost:6379');
      lines.push('# For Redis Cloud:');
      lines.push('# REDIS_URL=redis://user:password@host:port');
      lines.push('');
    }
    
    if (options.integrations.includes('s3')) {
      lines.push('# AWS S3 Configuration');
      lines.push('AWS_ACCESS_KEY_ID=your-access-key-id');
      lines.push('AWS_SECRET_ACCESS_KEY=your-secret-access-key');
      lines.push('AWS_REGION=us-east-1');
      lines.push('S3_BUCKET_NAME=your-bucket-name');
      lines.push('');
    }

    // Payment integrations (only if selected)
    if (options.features.includes('payments')) {
      lines.push('# Payment Configuration');
      lines.push('# Stripe');
      lines.push('STRIPE_SECRET_KEY=sk_test_your-stripe-secret-key');
      lines.push('STRIPE_PUBLISHABLE_KEY=pk_test_your-stripe-publishable-key');
      lines.push('STRIPE_WEBHOOK_SECRET=whsec_your-webhook-secret');
      lines.push('');
      lines.push('# PayPal Configuration');
      lines.push('PAYPAL_CLIENT_ID=your-paypal-client-id');
      lines.push('PAYPAL_CLIENT_SECRET=your-paypal-client-secret');
      lines.push('PAYPAL_MODE=sandbox # or live');
      lines.push('');
      lines.push('# M-Pesa Configuration (Safaricom)');
      lines.push('MPESA_CONSUMER_KEY=your-mpesa-consumer-key');
      lines.push('MPESA_CONSUMER_SECRET=your-mpesa-consumer-secret');
      lines.push('MPESA_SHORTCODE=174379 # Your business shortcode');
      lines.push('MPESA_PASSKEY=your-mpesa-passkey');
      lines.push('MPESA_ENVIRONMENT=sandbox # or production');
      lines.push('MPESA_CALLBACK_URL=https://yourdomain.com/api/mpesa/callback');
      lines.push('MPESA_WEBHOOK_URL=https://yourdomain.com/api/mpesa/webhook');
      lines.push('');
    }

    // Security configurations (only if selected)
    if (options.security.includes('jwt')) {
      lines.push('# JWT Configuration');
      lines.push('JWT_SECRET=your-super-secret-jwt-key-change-this-in-production');
      lines.push('JWT_EXPIRES_IN=24h');
      lines.push('');
    }
    
    if (options.security.includes('api-keys')) {
      lines.push('# API Key Configuration');
      lines.push('API_KEY_HEADER=X-API-Key');
      lines.push('MASTER_API_KEY=your-master-api-key-change-this');
      lines.push('');
    }
    
    if (options.security.includes('rate-limiting')) {
      lines.push('# Rate Limiting Configuration');
      lines.push('RATE_LIMIT_WINDOW_MS=900000 # 15 minutes');
      lines.push('RATE_LIMIT_MAX_REQUESTS=100');
      lines.push('');
    }
    
    if (options.security.includes('secrets-manager')) {
      lines.push('# External Secrets Manager');
      lines.push('# AWS Secrets Manager');
      lines.push('# AWS_SECRETS_REGION=us-east-1');
      lines.push('# HashiCorp Vault');
      lines.push('# VAULT_ADDR=https://vault.example.com');
      lines.push('# VAULT_TOKEN=your-vault-token');
      lines.push('');
    }

    // Credential manager (only if selected)
    if (options.features.includes('credentials')) {
      lines.push('# Credential Manager');
      lines.push('CREDENTIAL_ENCRYPTION_KEY=your-32-character-encryption-key-here');
      lines.push('');
    }

    // Deployment-specific variables
    if (options.deployment.includes('docker') || options.deployment.includes('docker-compose')) {
      lines.push('# Docker Configuration');
      lines.push('DOCKER_REGISTRY=your-registry.com');
      lines.push('IMAGE_TAG=latest');
      lines.push('');
    }
    
    if (options.deployment.includes('kubernetes')) {
      lines.push('# Kubernetes Configuration');
      lines.push('K8S_NAMESPACE=ionix');
      lines.push('K8S_SERVICE_ACCOUNT=ionix-service');
      lines.push('');
    }

    // Monitoring and logging (recommended for production)
    if (options.security.includes('audit-logging') || options.deployment.length > 0) {
      lines.push('# Monitoring & Logging');
      lines.push('LOG_LEVEL=info # debug, info, warn, error');
      lines.push('# SENTRY_DSN=your-sentry-dsn-for-error-tracking');
      lines.push('# DATADOG_API_KEY=your-datadog-api-key');
      lines.push('');
    }

    fs.writeFileSync(path.join(projectDir, '.env.example'), lines.join('\n'));
    
    // Create actual .env with placeholder values
    const envContent = lines
      .map(line => {
        if (line.includes('=') && !line.startsWith('#')) {
          // Keep the structure but make values obviously placeholder
          return line.replace(/=.*/, '=CHANGE_ME');
        }
        return line;
      })
      .join('\n');
    
    fs.writeFileSync(path.join(projectDir, '.env'), envContent);
  }

  private async generateEntryPoint(projectDir: string, options: SetupOptions): Promise<void> {
    const ext = options.typescript ? 'ts' : 'js';
    const importStyle = options.typescript 
      ? "import { IonixRuntime } from '@ggakila/ionix-framework';\nimport config from './config';"
      : "const { IonixRuntime } = require('@ggakila/ionix-framework');\nconst config = require('./config');";

    const content = `/**
 * Ionix Application Entry Point
 * Generated by create-ionix
 */
${importStyle}

async function main() {
  console.log('▓▓▓ Starting ${options.projectName}...');
  
  const runtime = new IonixRuntime(config);
  await runtime.start();
  
  console.log('✅ Ionix runtime started successfully');
  console.log('📦 Loaded providers:', ${options.typescript ? 'config.llm.providers' : 'Object.keys(config.llm.providers)'});
  
  // Graceful shutdown
  process.on('SIGINT', async () => {
    console.log('\\n🛑 Shutting down...');
    await runtime.stop();
    process.exit(0);
  });
}

main().catch((error) => {
  console.error('❌ Failed to start:', error);
  process.exit(1);
});
`;

    fs.writeFileSync(path.join(projectDir, 'src', `index.${ext}`), content);
  }

  private async generateExampleAgent(projectDir: string, options: SetupOptions): Promise<void> {
    if (!options.features.includes('agents')) return;

    const ext = options.typescript ? 'ts' : 'js';
    const exportStyle = options.typescript ? 'export const' : 'module.exports.myAgent =';
    const typeAnnotation = options.typescript ? ': AgentConfig' : '';
    const importLine = options.typescript 
      ? "import { AgentConfig } from '@ggakila/ionix-framework';\n\n"
      : '';

    const personality = this.getPersonalityPrompt(options.agentPersonality);

    const content = `/**
 * Example AI Agent
 * Generated by create-ionix
 */
${importLine}${exportStyle} myAgent${typeAnnotation} = {
  name: 'my-agent',
  description: 'Your custom AI agent',
  llmProvider: '${options.llmProviders[0] || 'openai'}',
  model: '${options.selectedModels[options.llmProviders[0]] || this.getDefaultModel(options.llmProviders[0])}',
  systemPrompt: \`${personality}\`,
  allowedTools: [${options.integrations.map(i => `'${i}'`).join(', ')}],
  maxIterations: 10,
  temperature: 0.7,
};
`;

    fs.writeFileSync(path.join(projectDir, 'src', 'agents', `myAgent.${ext}`), content);
  }

  private async generateGitIgnore(projectDir: string): Promise<void> {
    const content = `# Dependencies
node_modules/

# Build output
dist/

# Environment
.env
.env.local
.env.production

# IDE
.idea/
.vscode/
*.swp
*.swo

# OS
.DS_Store
Thumbs.db

# Logs
*.log
npm-debug.log*
logs/

# Test coverage
coverage/

# Runtime data
pids/
*.pid
*.seed
*.pid.lock

# Docker
.dockerignore

# Secrets
secrets/
*.pem
*.key
service-account.json
`;

    fs.writeFileSync(path.join(projectDir, '.gitignore'), content);
  }

  private async generateDeploymentFiles(projectDir: string, options: SetupOptions): Promise<void> {
    if (options.deployment.includes('docker')) {
      await this.generateDockerfile(projectDir, options);
      await this.generateDockerIgnore(projectDir);
    }

    if (options.deployment.includes('docker-compose')) {
      await this.generateDockerCompose(projectDir, options);
    }

    if (options.deployment.includes('kubernetes')) {
      await this.generateKubernetesManifests(projectDir, options);
    }

    if (options.deployment.includes('railway')) {
      await this.generateRailwayConfig(projectDir, options);
    }

    if (options.deployment.includes('vercel')) {
      await this.generateVercelConfig(projectDir, options);
    }

    if (options.deployment.includes('aws-lambda')) {
      await this.generateLambdaConfig(projectDir, options);
    }

    if (options.deployment.includes('systemd')) {
      await this.generateSystemdService(projectDir, options);
    }
  }

  private async generateDockerfile(projectDir: string, options: SetupOptions): Promise<void> {
    const content = `# Multi-stage Docker build for ${options.projectName}
FROM node:18-alpine AS builder

WORKDIR /app

# Copy package files
COPY package*.json ./
${options.typescript ? 'COPY tsconfig.json ./' : ''}

# Install dependencies
RUN npm ci --only=production && npm cache clean --force

# Copy source code
COPY src/ ./src/

# Build application
${options.typescript ? 'RUN npm run build' : ''}

# Production stage
FROM node:18-alpine AS production

# Create non-root user
RUN addgroup -g 1001 -S ionix && \\
    adduser -S ionix -u 1001

WORKDIR /app

# Copy built application
COPY --from=builder /app/node_modules ./node_modules
${options.typescript ? 
  'COPY --from=builder /app/dist ./dist' : 
  'COPY --from=builder /app/src ./src'
}
COPY --from=builder /app/package*.json ./

# Set ownership
RUN chown -R ionix:ionix /app
USER ionix

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \\
  CMD node -e "require('http').get('http://localhost:3000/health', (res) => { process.exit(res.statusCode === 200 ? 0 : 1) })"

# Expose port
EXPOSE 3000

# Start application
CMD ["npm", "start"]
`;

    fs.writeFileSync(path.join(projectDir, 'Dockerfile'), content);
  }

  private async generateDockerIgnore(projectDir: string): Promise<void> {
    const content = `node_modules
npm-debug.log
.env
.env.local
.git
.gitignore
README.md
Dockerfile
.dockerignore
coverage
.nyc_output
`;

    fs.writeFileSync(path.join(projectDir, '.dockerignore'), content);
  }

  private async generateDockerCompose(projectDir: string, options: SetupOptions): Promise<void> {
    const services: string[] = [];
    
    // Main application service
    services.push(`  ${options.projectName}:
    build: .
    ports:
      - "3000:3000"
    environment:
      - NODE_ENV=production
    env_file:
      - .env
    depends_on:${options.integrations.includes('sql') ? '\n      - postgres' : ''}${options.integrations.includes('redis') ? '\n      - redis' : ''}${options.integrations.includes('mongodb') ? '\n      - mongodb' : ''}
    restart: unless-stopped
    networks:
      - ionix-network`);

    // Add database services based on integrations
    if (options.integrations.includes('sql')) {
      services.push(`  postgres:
    image: postgres:15-alpine
    environment:
      POSTGRES_DB: ionix
      POSTGRES_USER: ionix
      POSTGRES_PASSWORD: ionix_password
    volumes:
      - postgres_data:/var/lib/postgresql/data
    ports:
      - "5432:5432"
    restart: unless-stopped
    networks:
      - ionix-network`);
    }

    if (options.integrations.includes('redis')) {
      services.push(`  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"
    volumes:
      - redis_data:/data
    restart: unless-stopped
    networks:
      - ionix-network`);
    }

    if (options.integrations.includes('mongodb')) {
      services.push(`  mongodb:
    image: mongo:6
    environment:
      MONGO_INITDB_ROOT_USERNAME: ionix
      MONGO_INITDB_ROOT_PASSWORD: ionix_password
    volumes:
      - mongodb_data:/data/db
    ports:
      - "27017:27017"
    restart: unless-stopped
    networks:
      - ionix-network`);
    }

    // Add monitoring if security features are enabled
    if (options.security.includes('audit-logging')) {
      services.push(`  # Uncomment for monitoring
  # grafana:
  #   image: grafana/grafana:latest
  #   ports:
  #     - "3001:3000"
  #   environment:
  #     - GF_SECURITY_ADMIN_PASSWORD=admin
  #   networks:
  #     - ionix-network`);
    }

    const volumes: string[] = [];
    if (options.integrations.includes('sql')) volumes.push('  postgres_data:');
    if (options.integrations.includes('redis')) volumes.push('  redis_data:');
    if (options.integrations.includes('mongodb')) volumes.push('  mongodb_data:');

    const content = `version: '3.8'

services:
${services.join('\n\n')}

${volumes.length > 0 ? `volumes:\n${volumes.join('\n')}\n` : ''}
networks:
  ionix-network:
    driver: bridge
`;

    fs.writeFileSync(path.join(projectDir, 'docker-compose.yml'), content);
  }

  private async generateKubernetesManifests(projectDir: string, options: SetupOptions): Promise<void> {
    const k8sDir = path.join(projectDir, 'k8s');
    if (!fs.existsSync(k8sDir)) {
      fs.mkdirSync(k8sDir, { recursive: true });
    }

    // Namespace
    const namespace = `apiVersion: v1
kind: Namespace
metadata:
  name: ionix
`;

    // Deployment
    const deployment = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ${options.projectName}
  namespace: ionix
spec:
  replicas: 3
  selector:
    matchLabels:
      app: ${options.projectName}
  template:
    metadata:
      labels:
        app: ${options.projectName}
    spec:
      containers:
      - name: ${options.projectName}
        image: ${options.projectName}:latest
        ports:
        - containerPort: 3000
        env:
        - name: NODE_ENV
          value: "production"
        envFrom:
        - secretRef:
            name: ${options.projectName}-secrets
        resources:
          requests:
            memory: "256Mi"
            cpu: "250m"
          limits:
            memory: "512Mi"
            cpu: "500m"
        livenessProbe:
          httpGet:
            path: /health
            port: 3000
          initialDelaySeconds: 30
          periodSeconds: 10
        readinessProbe:
          httpGet:
            path: /ready
            port: 3000
          initialDelaySeconds: 5
          periodSeconds: 5
`;

    // Service
    const service = `apiVersion: v1
kind: Service
metadata:
  name: ${options.projectName}-service
  namespace: ionix
spec:
  selector:
    app: ${options.projectName}
  ports:
  - protocol: TCP
    port: 80
    targetPort: 3000
  type: ClusterIP
`;

    // Ingress
    const ingress = `apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: ${options.projectName}-ingress
  namespace: ionix
  annotations:
    kubernetes.io/ingress.class: nginx
    cert-manager.io/cluster-issuer: letsencrypt-prod
spec:
  tls:
  - hosts:
    - ${options.projectName}.yourdomain.com
    secretName: ${options.projectName}-tls
  rules:
  - host: ${options.projectName}.yourdomain.com
    http:
      paths:
      - path: /
        pathType: Prefix
        backend:
          service:
            name: ${options.projectName}-service
            port:
              number: 80
`;

    fs.writeFileSync(path.join(k8sDir, '01-namespace.yaml'), namespace);
    fs.writeFileSync(path.join(k8sDir, '02-deployment.yaml'), deployment);
    fs.writeFileSync(path.join(k8sDir, '03-service.yaml'), service);
    fs.writeFileSync(path.join(k8sDir, '04-ingress.yaml'), ingress);
  }

  private async generateRailwayConfig(projectDir: string, options: SetupOptions): Promise<void> {
    const content = `{
  "build": {
    "builder": "NIXPACKS"
  },
  "deploy": {
    "startCommand": "npm start",
    "healthcheckPath": "/health",
    "healthcheckTimeout": 300,
    "restartPolicyType": "ON_FAILURE",
    "restartPolicyMaxRetries": 10
  }
}
`;

    fs.writeFileSync(path.join(projectDir, 'railway.json'), content);
  }

  private async generateVercelConfig(projectDir: string, options: SetupOptions): Promise<void> {
    const content = `{
  "version": 2,
  "builds": [
    {
      "src": "${options.typescript ? 'dist/index.js' : 'src/index.js'}",
      "use": "@vercel/node"
    }
  ],
  "routes": [
    {
      "src": "/(.*)",
      "dest": "${options.typescript ? 'dist/index.js' : 'src/index.js'}"
    }
  ],
  "env": {
    "NODE_ENV": "production"
  }
}
`;

    fs.writeFileSync(path.join(projectDir, 'vercel.json'), content);
  }

  private async generateLambdaConfig(projectDir: string, options: SetupOptions): Promise<void> {
    const content = `{
  "name": "${options.projectName}",
  "description": "Ionix application deployed on AWS Lambda",
  "runtime": "nodejs18.x",
  "handler": "${options.typescript ? 'dist/lambda.handler' : 'src/lambda.handler'}",
  "timeout": 30,
  "memorySize": 512,
  "environment": {
    "NODE_ENV": "production"
  },
  "layers": [],
  "events": [
    {
      "http": {
        "path": "/{proxy+}",
        "method": "ANY",
        "cors": true
      }
    }
  ]
}
`;

    fs.writeFileSync(path.join(projectDir, 'serverless.yml'), content);

    // Create Lambda handler
    const ext = options.typescript ? 'ts' : 'js';
    const lambdaHandler = `/**
 * AWS Lambda Handler
 */
${options.typescript ? "import { APIGatewayProxyEvent, APIGatewayProxyResult, Context } from 'aws-lambda';" : ""}

export const handler = async (event${options.typescript ? ': APIGatewayProxyEvent' : ''}, context${options.typescript ? ': Context' : ''})${options.typescript ? ': Promise<APIGatewayProxyResult>' : ''} => {
  // Initialize your Ionix runtime here
  // This is a basic example - adapt based on your needs
  
  return {
    statusCode: 200,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    },
    body: JSON.stringify({
      message: 'Ionix Lambda function is running',
      event: event.path,
    }),
  };
};
`;

    fs.writeFileSync(path.join(projectDir, 'src', `lambda.${ext}`), lambdaHandler);
  }

  private async generateSystemdService(projectDir: string, options: SetupOptions): Promise<void> {
    const content = `[Unit]
Description=${options.projectName} - Ionix Application
After=network.target

[Service]
Type=simple
User=ionix
WorkingDirectory=/opt/${options.projectName}
ExecStart=/usr/bin/npm start
Restart=on-failure
RestartSec=10
StandardOutput=syslog
StandardError=syslog
SyslogIdentifier=${options.projectName}
Environment=NODE_ENV=production
EnvironmentFile=/opt/${options.projectName}/.env

[Install]
WantedBy=multi-user.target
`;

    fs.writeFileSync(path.join(projectDir, `${options.projectName}.service`), content);

    // Create installation script
    const installScript = `#!/bin/bash
# Installation script for ${options.projectName}

set -e

echo "Installing ${options.projectName} as systemd service..."

# Create user
sudo useradd -r -s /bin/false ionix || true

# Create directory
sudo mkdir -p /opt/${options.projectName}
sudo cp -r . /opt/${options.projectName}/
sudo chown -R ionix:ionix /opt/${options.projectName}

# Install service
sudo cp ${options.projectName}.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable ${options.projectName}

echo "Installation complete!"
echo "Start the service with: sudo systemctl start ${options.projectName}"
echo "Check status with: sudo systemctl status ${options.projectName}"
`;

    fs.writeFileSync(path.join(projectDir, 'install.sh'), installScript);
    
    // Make install script executable (on Unix systems)
    try {
      fs.chmodSync(path.join(projectDir, 'install.sh'), 0o755);
    } catch (error) {
      // Ignore on Windows
    }
  }

  private async generateSecurityFiles(projectDir: string, options: SetupOptions): Promise<void> {
    if (options.security.includes('https-only')) {
      await this.generateSecurityHeaders(projectDir);
    }

    if (options.security.includes('input-validation')) {
      await this.generateValidationSchemas(projectDir, options);
    }

    if (options.security.includes('audit-logging')) {
      await this.generateAuditConfig(projectDir);
    }

    // Generate security documentation
    await this.generateSecurityDocs(projectDir, options);
  }

  private async generateSecurityHeaders(projectDir: string): Promise<void> {
    const ext = 'ts'; // Always generate TypeScript for middleware
    const content = `/**
 * Security Headers Middleware
 * Implements security best practices
 */
import { Request, Response, NextFunction } from 'express';

export function securityHeaders(req: Request, res: Response, next: NextFunction): void {
  // Force HTTPS
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  
  // Prevent clickjacking
  res.setHeader('X-Frame-Options', 'DENY');
  
  // Prevent MIME type sniffing
  res.setHeader('X-Content-Type-Options', 'nosniff');
  
  // XSS Protection
  res.setHeader('X-XSS-Protection', '1; mode=block');
  
  // Content Security Policy
  res.setHeader('Content-Security-Policy', 
    "default-src 'self'; " +
    "script-src 'self' 'unsafe-inline'; " +
    "style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: https:; " +
    "connect-src 'self'; " +
    "font-src 'self'; " +
    "object-src 'none'; " +
    "media-src 'self'; " +
    "frame-src 'none';"
  );
  
  // Referrer Policy
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  
  // Permissions Policy
  res.setHeader('Permissions-Policy', 
    'camera=(), microphone=(), geolocation=(), payment=()'
  );

  next();
}
`;

    const middlewareDir = path.join(projectDir, 'src', 'middleware');
    if (!fs.existsSync(middlewareDir)) {
      fs.mkdirSync(middlewareDir, { recursive: true });
    }
    
    fs.writeFileSync(path.join(middlewareDir, `security.${ext}`), content);
  }

  private async generateValidationSchemas(projectDir: string, options: SetupOptions): Promise<void> {
    const ext = options.typescript ? 'ts' : 'js';
    const content = `/**
 * Input Validation Schemas
 * Define validation rules for all inputs
 */
${options.typescript ? "import Joi from 'joi';" : "const Joi = require('joi');"}

// Common validation patterns
const patterns = {
  email: Joi.string().email().required(),
  password: Joi.string().min(8).pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[@$!%*?&])[A-Za-z\\d@$!%*?&]/).required(),
  apiKey: Joi.string().alphanum().length(32).required(),
  uuid: Joi.string().uuid().required(),
};

// Agent configuration validation
export const agentConfigSchema = Joi.object({
  name: Joi.string().alphanum().min(3).max(50).required(),
  description: Joi.string().max(500),
  llmProvider: Joi.string().valid('openai', 'anthropic', 'local').required(),
  model: Joi.string().required(),
  systemPrompt: Joi.string().max(2000).required(),
  temperature: Joi.number().min(0).max(2).default(0.7),
  maxIterations: Joi.number().integer().min(1).max(50).default(10),
});

// Workflow validation
export const workflowSchema = Joi.object({
  id: Joi.string().alphanum().required(),
  name: Joi.string().min(3).max(100).required(),
  version: Joi.string().pattern(/^\\d+\\.\\d+\\.\\d+$/).required(),
  steps: Joi.array().items(Joi.object({
    id: Joi.string().required(),
    name: Joi.string().required(),
    type: Joi.string().valid('tool', 'condition', 'loop').required(),
    config: Joi.object().required(),
  })).min(1).required(),
});

// API request validation
export const apiRequestSchema = Joi.object({
  method: Joi.string().valid('GET', 'POST', 'PUT', 'DELETE', 'PATCH').required(),
  url: Joi.string().uri().required(),
  headers: Joi.object().pattern(Joi.string(), Joi.string()),
  body: Joi.any(),
  timeout: Joi.number().integer().min(1000).max(30000).default(10000),
});

${options.typescript ? 'export default { patterns, agentConfigSchema, workflowSchema, apiRequestSchema };' : 'module.exports = { patterns, agentConfigSchema, workflowSchema, apiRequestSchema };'}
`;

    const schemasDir = path.join(projectDir, 'src', 'schemas');
    if (!fs.existsSync(schemasDir)) {
      fs.mkdirSync(schemasDir, { recursive: true });
    }
    
    fs.writeFileSync(path.join(schemasDir, `validation.${ext}`), content);
  }

  private async generateAuditConfig(projectDir: string): Promise<void> {
    const content = `/**
 * Audit Logging Configuration
 * Tracks security-relevant events
 */

export interface AuditEvent {
  timestamp: string;
  userId?: string;
  action: string;
  resource: string;
  outcome: 'success' | 'failure';
  details?: Record<string, any>;
  ipAddress?: string;
  userAgent?: string;
}

export const auditEvents = {
  // Authentication events
  LOGIN_SUCCESS: 'auth.login.success',
  LOGIN_FAILURE: 'auth.login.failure',
  LOGOUT: 'auth.logout',
  
  // API access events
  API_ACCESS: 'api.access',
  API_KEY_CREATED: 'api.key.created',
  API_KEY_REVOKED: 'api.key.revoked',
  
  // Agent events
  AGENT_CREATED: 'agent.created',
  AGENT_MODIFIED: 'agent.modified',
  AGENT_DELETED: 'agent.deleted',
  AGENT_EXECUTED: 'agent.executed',
  
  // Workflow events
  WORKFLOW_CREATED: 'workflow.created',
  WORKFLOW_EXECUTED: 'workflow.executed',
  WORKFLOW_FAILED: 'workflow.failed',
  
  // Security events
  RATE_LIMIT_EXCEEDED: 'security.rate_limit.exceeded',
  INVALID_INPUT: 'security.input.invalid',
  UNAUTHORIZED_ACCESS: 'security.access.unauthorized',
};

export class AuditLogger {
  static log(event: AuditEvent): void {
    // In production, send to your logging service
    console.log('[AUDIT]', JSON.stringify(event));
  }
  
  static logAuth(action: string, userId?: string, outcome: 'success' | 'failure' = 'success'): void {
    this.log({
      timestamp: new Date().toISOString(),
      userId,
      action,
      resource: 'authentication',
      outcome,
    });
  }
  
  static logApiAccess(endpoint: string, userId?: string, outcome: 'success' | 'failure' = 'success'): void {
    this.log({
      timestamp: new Date().toISOString(),
      userId,
      action: auditEvents.API_ACCESS,
      resource: endpoint,
      outcome,
    });
  }
}
`;

    const securityDir = path.join(projectDir, 'src', 'security');
    if (!fs.existsSync(securityDir)) {
      fs.mkdirSync(securityDir, { recursive: true });
    }
    
    fs.writeFileSync(path.join(securityDir, 'audit.ts'), content);
  }

  private async generateSecurityDocs(projectDir: string, options: SetupOptions): Promise<void> {
    const content = `# Security Guide for ${options.projectName}

## Overview

This document outlines the security measures implemented in your Ionix application.

## Implemented Security Features

${options.security.map(feature => {
  switch (feature) {
    case 'https-only':
      return '### HTTPS Only\n- Strict Transport Security headers\n- Secure cookie settings\n- Content Security Policy';
    case 'api-keys':
      return '### API Key Authentication\n- Secure API key generation\n- Key rotation capabilities\n- Rate limiting per key';
    case 'jwt':
      return '### JWT Authentication\n- Secure token generation\n- Configurable expiration\n- Refresh token support';
    case 'rate-limiting':
      return '### Rate Limiting\n- Per-IP rate limiting\n- Per-user rate limiting\n- Configurable limits';
    case 'input-validation':
      return '### Input Validation\n- Schema-based validation\n- SQL injection prevention\n- XSS protection';
    case 'audit-logging':
      return '### Audit Logging\n- Security event tracking\n- User action logging\n- Compliance reporting';
    case 'secrets-manager':
      return '### Secrets Management\n- External secrets integration\n- Encrypted storage\n- Access control';
    default:
      return `### ${feature}\n- Feature implemented`;
  }
}).join('\n\n')}

## Security Checklist

### Before Production

- [ ] Change all default passwords and API keys
- [ ] Enable HTTPS with valid SSL certificates
- [ ] Configure firewall rules
- [ ] Set up monitoring and alerting
- [ ] Review and test backup procedures
- [ ] Conduct security audit
- [ ] Update dependencies to latest versions

### Environment Variables

Ensure these environment variables are properly configured:

${options.security.includes('jwt') ? '- `JWT_SECRET`: Use a strong, random secret key' : ''}
${options.security.includes('api-keys') ? '- `MASTER_API_KEY`: Change from default value' : ''}
${options.features.includes('credentials') ? '- `CREDENTIAL_ENCRYPTION_KEY`: 32-character encryption key' : ''}

### Regular Maintenance

- [ ] Regular security updates
- [ ] Log monitoring and analysis
- [ ] Access review and cleanup
- [ ] Backup testing
- [ ] Incident response testing

## Deployment Security

${options.deployment.includes('docker') ? `
### Docker Security
- Use non-root user in containers
- Scan images for vulnerabilities
- Use minimal base images
- Keep containers updated
` : ''}

${options.deployment.includes('kubernetes') ? `
### Kubernetes Security
- Use network policies
- Enable RBAC
- Scan container images
- Use secrets for sensitive data
- Regular cluster updates
` : ''}

## Incident Response

1. **Detection**: Monitor logs and alerts
2. **Assessment**: Determine scope and impact
3. **Containment**: Isolate affected systems
4. **Recovery**: Restore normal operations
5. **Lessons Learned**: Update procedures

## Contact

For security issues, contact: security@yourcompany.com
`;

    fs.writeFileSync(path.join(projectDir, 'SECURITY.md'), content);
  }

  private async generatePaymentExamples(projectDir: string, options: SetupOptions): Promise<void> {
    const paymentsDir = path.join(projectDir, 'src', 'payments');
    if (!fs.existsSync(paymentsDir)) {
      fs.mkdirSync(paymentsDir, { recursive: true });
    }

    const ext = options.typescript ? 'ts' : 'js';
    
    // Generate payment service
    await this.generatePaymentService(paymentsDir, ext, options.typescript);
    
    // Generate M-Pesa specific example
    await this.generateMPesaExample(paymentsDir, ext, options.typescript);
    
    // Generate payment webhook handler
    await this.generatePaymentWebhooks(paymentsDir, ext, options.typescript);
    
    // Generate payment documentation
    await this.generatePaymentDocs(projectDir);
  }

  private async generatePaymentService(paymentsDir: string, ext: string, typescript: boolean): Promise<void> {
    const imports = typescript 
      ? `import { PaymentProviderRegistry, createPaymentProvider, PaymentRequest, PaymentResult } from '@ggakila/ionix-framework';
import { Logger } from '@ggakila/ionix-framework';`
      : `const { PaymentProviderRegistry, createPaymentProvider } = require('@ggakila/ionix-framework');`;

    const content = `/**
 * Payment Service
 * Handles all payment operations
 */
${imports}

export class PaymentService {
  private registry${typescript ? ': PaymentProviderRegistry' : ''};
  private logger${typescript ? ': Logger' : ''};

  constructor(logger${typescript ? ': Logger' : ''}) {
    this.logger = logger;
    this.registry = new PaymentProviderRegistry(logger);
  }

  async initialize()${typescript ? ': Promise<void>' : ''} {
    // Initialize Stripe
    if (process.env.STRIPE_SECRET_KEY) {
      const stripe = createPaymentProvider('stripe', this.logger);
      await this.registry.register(stripe, {
        name: 'stripe',
        credentials: {
          apiKey: process.env.STRIPE_SECRET_KEY,
          webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
        },
        environment: process.env.NODE_ENV === 'production' ? 'production' : 'test',
      });
    }

    // Initialize PayPal
    if (process.env.PAYPAL_CLIENT_ID) {
      const paypal = createPaymentProvider('paypal', this.logger);
      await this.registry.register(paypal, {
        name: 'paypal',
        credentials: {
          clientId: process.env.PAYPAL_CLIENT_ID,
          clientSecret: process.env.PAYPAL_CLIENT_SECRET,
        },
        environment: process.env.PAYPAL_MODE || 'sandbox',
      });
    }

    // Initialize M-Pesa
    if (process.env.MPESA_CONSUMER_KEY) {
      const mpesa = createPaymentProvider('mpesa', this.logger);
      await this.registry.register(mpesa, {
        name: 'mpesa',
        credentials: {
          consumerKey: process.env.MPESA_CONSUMER_KEY,
          consumerSecret: process.env.MPESA_CONSUMER_SECRET,
          shortcode: process.env.MPESA_SHORTCODE,
          passkey: process.env.MPESA_PASSKEY,
        },
        environment: process.env.MPESA_ENVIRONMENT || 'sandbox',
        callbackUrl: process.env.MPESA_CALLBACK_URL,
        webhookUrl: process.env.MPESA_WEBHOOK_URL,
      });
    }

    this.logger.info('Payment service initialized');
  }

  async processPayment(
    providerName${typescript ? ': string' : ''}, 
    request${typescript ? ': PaymentRequest' : ''}
  )${typescript ? ': Promise<PaymentResult>' : ''} {
    const provider = this.registry.get(providerName);
    if (!provider) {
      throw new Error(\`Payment provider not found: \${providerName}\`);
    }

    return await provider.processPayment(request);
  }

  getAvailableProviders()${typescript ? ': string[]' : ''} {
    return this.registry.list();
  }

  async getPaymentStatus(
    providerName${typescript ? ': string' : ''}, 
    paymentId${typescript ? ': string' : ''}
  )${typescript ? ': Promise<string>' : ''} {
    const provider = this.registry.get(providerName);
    if (!provider) {
      throw new Error(\`Payment provider not found: \${providerName}\`);
    }

    return await provider.getPaymentStatus(paymentId);
  }
}
`;

    fs.writeFileSync(path.join(paymentsDir, `PaymentService.${ext}`), content);
  }

  private async generateMPesaExample(paymentsDir: string, ext: string, typescript: boolean): Promise<void> {
    const imports = typescript 
      ? `import { PaymentService } from './PaymentService';
import { Logger } from '@ggakila/ionix-framework';`
      : `const { PaymentService } = require('./PaymentService');`;

    const content = `/**
 * M-Pesa Payment Example
 * Complete working example for M-Pesa STK Push
 */
${imports}

export class MPesaPaymentExample {
  private paymentService${typescript ? ': PaymentService' : ''};
  private logger${typescript ? ': Logger' : ''};

  constructor(logger${typescript ? ': Logger' : ''}) {
    this.logger = logger;
    this.paymentService = new PaymentService(logger);
  }

  async initialize()${typescript ? ': Promise<void>' : ''} {
    await this.paymentService.initialize();
  }

  async processMPesaPayment(
    phoneNumber${typescript ? ': string' : ''}, 
    amount${typescript ? ': number' : ''}, 
    accountReference${typescript ? ': string' : ''} = 'Payment',
    description${typescript ? ': string' : ''} = 'Payment for services'
  )${typescript ? ': Promise<any>' : ''} {
    try {
      // Validate phone number format
      const formattedPhone = this.formatPhoneNumber(phoneNumber);
      
      const paymentRequest = {
        amount,
        currency: 'KES',
        paymentMethod: {
          type: 'mobile_money',
          provider: 'mpesa',
          details: {
            phoneNumber: formattedPhone,
            accountReference,
            transactionDesc: description,
          },
        },
        metadata: {
          phoneNumber: formattedPhone,
          accountReference,
        },
        description,
        callbackUrl: process.env.MPESA_CALLBACK_URL,
      };

      const result = await this.paymentService.processPayment('mpesa', paymentRequest);
      
      this.logger.info('M-Pesa payment initiated', {
        paymentId: result.paymentId,
        phoneNumber: formattedPhone,
        amount,
      });

      return {
        success: result.success,
        paymentId: result.paymentId,
        message: result.success 
          ? 'Payment request sent. Please check your phone for M-Pesa prompt.'
          : 'Payment failed. Please try again.',
        error: result.error,
      };
    } catch (error) {
      this.logger.error('M-Pesa payment error', error);
      throw error;
    }
  }

  async checkPaymentStatus(paymentId${typescript ? ': string' : ''})${typescript ? ': Promise<string>' : ''} {
    try {
      const status = await this.paymentService.getPaymentStatus('mpesa', paymentId);
      this.logger.info('M-Pesa payment status checked', { paymentId, status });
      return status;
    } catch (error) {
      this.logger.error('M-Pesa status check error', error);
      throw error;
    }
  }

  private formatPhoneNumber(phone${typescript ? ': string' : ''})${typescript ? ': string' : ''} {
    // Remove all non-digits
    let formatted = phone.replace(/\\D/g, '');
    
    // Handle different formats
    if (formatted.startsWith('0')) {
      // Convert 07XXXXXXXX to 2547XXXXXXXX
      formatted = '254' + formatted.slice(1);
    } else if (formatted.startsWith('7')) {
      // Convert 7XXXXXXXX to 2547XXXXXXXX
      formatted = '254' + formatted;
    } else if (!formatted.startsWith('254')) {
      // Assume it needs 254 prefix
      formatted = '254' + formatted;
    }
    
    // Validate length (should be 12 digits: 254XXXXXXXXX)
    if (formatted.length !== 12) {
      throw new Error('Invalid phone number format. Expected format: 254XXXXXXXXX');
    }
    
    return formatted;
  }

  static async example()${typescript ? ': Promise<void>' : ''} {
    const logger${typescript ? ': Logger' : ''} = {
      debug: (msg${typescript ? ': string' : ''}) => console.log(\`[DEBUG] \${msg}\`),
      info: (msg${typescript ? ': string' : ''}) => console.log(\`[INFO] \${msg}\`),
      warn: (msg${typescript ? ': string' : ''}) => console.warn(\`[WARN] \${msg}\`),
      error: (msg${typescript ? ': string' : ''}) => console.error(\`[ERROR] \${msg}\`),
    };

    const mpesa = new MPesaPaymentExample(logger);
    await mpesa.initialize();

    // Example: Process payment
    try {
      const result = await mpesa.processMPesaPayment(
        '0712345678', // Phone number
        100,          // Amount in KES
        'ORDER123',   // Account reference
        'Payment for Order #123'
      );
      
      console.log('Payment Result:', result);
      
      // Check status after a delay
      if (result.success && result.paymentId) {
        setTimeout(async () => {
          const status = await mpesa.checkPaymentStatus(result.paymentId);
          console.log('Payment Status:', status);
        }, 5000);
      }
    } catch (error) {
      console.error('Payment failed:', error);
    }
  }
}

// Uncomment to run example
// MPesaPaymentExample.example();
`;

    fs.writeFileSync(path.join(paymentsDir, `MPesaExample.${ext}`), content);
  }

  private async generatePaymentWebhooks(paymentsDir: string, ext: string, typescript: boolean): Promise<void> {
    const imports = typescript 
      ? `import { Request, Response } from 'express';
import { PaymentProviderRegistry } from '@ggakila/ionix-framework';`
      : `// const express = require('express');`;

    const content = `/**
 * Payment Webhook Handlers
 * Handle webhooks from payment providers
 */
${imports}

export class PaymentWebhookHandler {
  private registry${typescript ? ': PaymentProviderRegistry' : ''};

  constructor(registry${typescript ? ': PaymentProviderRegistry' : ''}) {
    this.registry = registry;
  }

  async handleMPesaCallback(req${typescript ? ': Request' : ''}, res${typescript ? ': Response' : ''})${typescript ? ': Promise<void>' : ''} {
    try {
      const payload = req.body;
      console.log('M-Pesa Callback received:', JSON.stringify(payload, null, 2));

      const mpesa = this.registry.get('mpesa');
      if (!mpesa) {
        throw new Error('M-Pesa provider not initialized');
      }

      // Validate and process webhook
      const isValid = await mpesa.validateWebhook(payload, '');
      if (!isValid) {
        return res.status(400).json({ error: 'Invalid webhook' });
      }

      const result = await mpesa.processWebhook(payload);
      
      if (result.processed) {
        // Handle successful payment
        const callback = payload.Body?.stkCallback;
        if (callback?.ResultCode === 0) {
          console.log('Payment successful:', {
            paymentId: callback.CheckoutRequestID,
            mpesaReceiptNumber: callback.CallbackMetadata?.Item?.find((item${typescript ? ': any' : ''}) => item.Name === 'MpesaReceiptNumber')?.Value,
            amount: callback.CallbackMetadata?.Item?.find((item${typescript ? ': any' : ''}) => item.Name === 'Amount')?.Value,
            phoneNumber: callback.CallbackMetadata?.Item?.find((item${typescript ? ': any' : ''}) => item.Name === 'PhoneNumber')?.Value,
          });
          
          // TODO: Update your database with payment success
          // await updatePaymentStatus(callback.CheckoutRequestID, 'completed');
        } else {
          console.log('Payment failed:', {
            paymentId: callback.CheckoutRequestID,
            errorCode: callback.ResultCode,
            errorMessage: callback.ResultDesc,
          });
          
          // TODO: Update your database with payment failure
          // await updatePaymentStatus(callback.CheckoutRequestID, 'failed');
        }
      }

      res.status(200).json({ message: 'Webhook processed successfully' });
    } catch (error) {
      console.error('M-Pesa webhook error:', error);
      res.status(500).json({ error: 'Webhook processing failed' });
    }
  }

  async handleStripeWebhook(req${typescript ? ': Request' : ''}, res${typescript ? ': Response' : ''})${typescript ? ': Promise<void>' : ''} {
    try {
      const signature = req.headers['stripe-signature']${typescript ? ' as string' : ''};
      const payload = req.body;

      const stripe = this.registry.get('stripe');
      if (!stripe) {
        throw new Error('Stripe provider not initialized');
      }

      const isValid = await stripe.validateWebhook(payload, signature);
      if (!isValid) {
        return res.status(400).json({ error: 'Invalid webhook signature' });
      }

      const result = await stripe.processWebhook(payload);
      console.log('Stripe webhook processed:', result);

      res.status(200).json({ received: true });
    } catch (error) {
      console.error('Stripe webhook error:', error);
      res.status(500).json({ error: 'Webhook processing failed' });
    }
  }

  async handlePayPalWebhook(req${typescript ? ': Request' : ''}, res${typescript ? ': Response' : ''})${typescript ? ': Promise<void>' : ''} {
    try {
      const payload = req.body;

      const paypal = this.registry.get('paypal');
      if (!paypal) {
        throw new Error('PayPal provider not initialized');
      }

      const result = await paypal.processWebhook(payload);
      console.log('PayPal webhook processed:', result);

      res.status(200).json({ received: true });
    } catch (error) {
      console.error('PayPal webhook error:', error);
      res.status(500).json({ error: 'Webhook processing failed' });
    }
  }
}

export function setupPaymentRoutes(app${typescript ? ': any' : ''}, webhookHandler${typescript ? ': PaymentWebhookHandler' : ''})${typescript ? ': void' : ''} {
  // M-Pesa callback endpoint
  app.post('/api/payments/mpesa/callback', (req${typescript ? ': Request' : ''}, res${typescript ? ': Response' : ''}) => {
    webhookHandler.handleMPesaCallback(req, res);
  });

  // Stripe webhook endpoint
  app.post('/api/payments/stripe/webhook', (req${typescript ? ': Request' : ''}, res${typescript ? ': Response' : ''}) => {
    webhookHandler.handleStripeWebhook(req, res);
  });

  // PayPal webhook endpoint
  app.post('/api/payments/paypal/webhook', (req${typescript ? ': Request' : ''}, res${typescript ? ': Response' : ''}) => {
    webhookHandler.handlePayPalWebhook(req, res);
  });
}
`;

    fs.writeFileSync(path.join(paymentsDir, `WebhookHandler.${ext}`), content);
  }

  private async generatePaymentDocs(projectDir: string): Promise<void> {
    const content = `# Payment Integration Guide

## Overview

This project includes complete payment integration with Stripe, PayPal, and M-Pesa (Safaricom). All providers are production-ready and only require API credentials to be configured.

## Supported Payment Providers

### 1. M-Pesa (Safaricom)
- **Type**: Mobile Money
- **Currency**: KES (Kenyan Shillings)
- **Features**: STK Push, Payment Status Checking, Webhooks
- **Use Case**: Kenya mobile payments

### 2. Stripe
- **Type**: Credit/Debit Cards, Bank Transfers
- **Currencies**: USD, EUR, GBP, CAD, AUD, JPY
- **Features**: Full payment lifecycle, refunds, webhooks
- **Use Case**: Global card payments

### 3. PayPal
- **Type**: Digital Wallet, Cards
- **Currencies**: USD, EUR, GBP, CAD, AUD
- **Features**: PayPal wallet, card processing, refunds
- **Use Case**: Global digital payments

## Quick Start

### 1. Configure Environment Variables

Copy the values from \`.env.example\` to \`.env\` and fill in your credentials:

\`\`\`bash
# M-Pesa Configuration
MPESA_CONSUMER_KEY=your-consumer-key
MPESA_CONSUMER_SECRET=your-consumer-secret
MPESA_SHORTCODE=174379
MPESA_PASSKEY=your-passkey
MPESA_ENVIRONMENT=sandbox
MPESA_CALLBACK_URL=https://yourdomain.com/api/payments/mpesa/callback
\`\`\`

### 2. Initialize Payment Service

\`\`\`typescript
import { PaymentService } from './src/payments/PaymentService';

const paymentService = new PaymentService(logger);
await paymentService.initialize();
\`\`\`

### 3. Process M-Pesa Payment

\`\`\`typescript
import { MPesaPaymentExample } from './src/payments/MPesaExample';

const mpesa = new MPesaPaymentExample(logger);
await mpesa.initialize();

const result = await mpesa.processMPesaPayment(
  '0712345678',           // Phone number
  100,                    // Amount in KES
  'ORDER123',            // Account reference
  'Payment for services' // Description
);

console.log('Payment initiated:', result);
\`\`\`

## M-Pesa Integration Details

### Getting M-Pesa Credentials

1. **Register on Safaricom Developer Portal**
   - Visit: https://developer.safaricom.co.ke/
   - Create an account and verify your email

2. **Create an App**
   - Go to "My Apps" and create a new app
   - Select "Lipa Na M-Pesa Online" product
   - Get your Consumer Key and Consumer Secret

3. **Get Shortcode and Passkey**
   - For sandbox: Use test shortcode 174379
   - For production: Apply for your business shortcode
   - Passkey is provided when you get your shortcode

### Phone Number Format

M-Pesa requires phone numbers in international format:
- ✅ Correct: \`254712345678\`
- ❌ Wrong: \`0712345678\`, \`+254712345678\`, \`712345678\`

The \`MPesaExample\` class automatically formats phone numbers for you.

### Webhook Setup

1. **Configure Callback URL**
   - Set \`MPESA_CALLBACK_URL\` to your webhook endpoint
   - Must be HTTPS in production
   - Example: \`https://yourdomain.com/api/payments/mpesa/callback\`

2. **Handle Webhooks**
   \`\`\`typescript
   import { PaymentWebhookHandler } from './src/payments/WebhookHandler';
   
   const webhookHandler = new PaymentWebhookHandler(paymentRegistry);
   app.post('/api/payments/mpesa/callback', webhookHandler.handleMPesaCallback);
   \`\`\`

### Testing M-Pesa

1. **Sandbox Testing**
   - Use test credentials from Safaricom
   - Use test phone numbers: 254708374149, 254711XXXXXX
   - No real money is charged

2. **Production Testing**
   - Use real credentials
   - Test with small amounts first
   - Real money will be charged

## Error Handling

All payment methods include comprehensive error handling:

\`\`\`typescript
try {
  const result = await mpesa.processMPesaPayment('0712345678', 100);
  if (result.success) {
    console.log('Payment initiated successfully');
  } else {
    console.error('Payment failed:', result.error);
  }
} catch (error) {
  console.error('Payment error:', error.message);
}
\`\`\`

## Security Best Practices

1. **Environment Variables**
   - Never commit API keys to version control
   - Use different credentials for sandbox/production
   - Rotate keys regularly

2. **Webhook Security**
   - Validate webhook signatures
   - Use HTTPS for all webhook URLs
   - Implement idempotency for webhook processing

3. **Error Logging**
   - Log all payment attempts
   - Monitor failed payments
   - Set up alerts for unusual activity

## Production Checklist

- [ ] M-Pesa production credentials configured
- [ ] Webhook URLs are HTTPS
- [ ] Error monitoring set up
- [ ] Payment logging implemented
- [ ] Backup payment method available
- [ ] Customer support process defined
- [ ] Refund process documented

## Support

- **M-Pesa**: developer.safaricom.co.ke
- **Stripe**: stripe.com/docs
- **PayPal**: developer.paypal.com

For implementation questions, check the example files in \`src/payments/\`.
`;

    fs.writeFileSync(path.join(projectDir, 'PAYMENTS.md'), content);
  }

  private getPersonalityPrompt(personality: string): string {
    const presets: Record<string, string> = {
      helpful: 'You are a helpful AI assistant. You are friendly, supportive, and always try to provide useful information.',
      professional: 'You are a professional AI assistant. You communicate formally and focus on business objectives.',
      concise: 'You are a concise AI assistant. You provide brief, direct answers without unnecessary elaboration.',
      creative: 'You are a creative AI assistant. You think outside the box and offer imaginative solutions.',
    };
    return presets[personality] || personality;
  }

  private getDefaultModel(provider: string): string {
    const models: Record<string, string> = {
      openai: 'gpt-4',
      anthropic: 'claude-3-opus-20240229',
      local: 'llama2',
    };
    return models[provider] || 'gpt-4';
  }

  private escapeString(str: string): string {
    return str.replace(/'/g, "\\'").replace(/\n/g, '\\n');
  }

  private printNextSteps(options: SetupOptions): void {
    const deploymentInstructions = this.getDeploymentInstructions(options);
    
    console.log(`
╔═══════════════════════════════════════════════════════════╗
║                     🎉 Success!                           ║
╚═══════════════════════════════════════════════════════════╝

Next steps:

  cd ${options.projectName}
  npm install
  
  # Configure your environment
  # Edit .env with your API keys and settings
  
  ${options.typescript ? 'npm run dev' : 'npm start'}

${deploymentInstructions}

Security Notes:
${options.security.includes('https-only') ? '  ✅ HTTPS security headers configured' : ''}
${options.security.includes('input-validation') ? '  ✅ Input validation schemas created' : ''}
${options.security.includes('jwt') ? '  ✅ JWT authentication ready' : ''}
${options.security.includes('rate-limiting') ? '  ✅ Rate limiting configured' : ''}
${options.security.includes('audit-logging') ? '  ✅ Audit logging enabled' : ''}

📚 Documentation: 
  - README.md - Getting started guide
  - SECURITY.md - Security configuration
${options.features.includes('payments') ? '  - PAYMENTS.md - Complete payment integration guide' : ''}
${options.deployment.length > 0 ? '  - Deployment files in project root' : ''}

🔗 Resources:
  - Ionix Docs: Coming soon
  - Community: Coming soon
`);
  }

  private getDeploymentInstructions(options: SetupOptions): string {
    if (options.deployment.length === 0) return '';

    const instructions: string[] = ['Deployment Options:'];

    if (options.deployment.includes('docker')) {
      instructions.push('  🐳 Docker: npm run docker:build && npm run docker:run');
    }
    if (options.deployment.includes('docker-compose')) {
      instructions.push('  🐙 Docker Compose: npm run compose:up');
    }
    if (options.deployment.includes('kubernetes')) {
      instructions.push('  ☸️  Kubernetes: npm run k8s:deploy');
    }
    if (options.deployment.includes('railway')) {
      instructions.push('  🚂 Railway: Connect your GitHub repo at railway.app');
    }
    if (options.deployment.includes('vercel')) {
      instructions.push('  ▲ Vercel: vercel --prod');
    }
    if (options.deployment.includes('aws-lambda')) {
      instructions.push('  λ AWS Lambda: Use serverless framework or AWS SAM');
    }
    if (options.deployment.includes('systemd')) {
      instructions.push('  🐧 Linux Service: sudo ./install.sh');
    }

    return instructions.join('\n');
  }
}
