import * as fs from 'fs';
import * as path from 'path';
import { Command, CommandContext, CommandResult } from '../CLI';
import { SetupWizard, ProjectGenerator } from '../InteractiveSetup';

const TEMPLATES = {
  workflow: `/**
 * Example Workflow Definition
 */
import { WorkflowDefinition } from '@ggakila/ionix-framework';

export const myWorkflow: WorkflowDefinition = {
  id: 'my-workflow',
  name: 'My Workflow',
  version: '1.0.0',
  steps: [
    {
      id: 'step1',
      name: 'First Step',
      type: 'tool',
      tool: 'http',
      config: {
        method: 'GET',
        url: 'https://api.example.com/data',
      },
    },
  ],
};
`,

  tool: `/**
 * Example Tool Implementation
 */
import { ToolSpec, ToolResult } from '@ggakila/ionix-framework';

export const myTool: ToolSpec = {
  name: 'my-tool',
  description: 'A custom tool',
  inputSchema: {
    type: 'object',
    properties: {
      input: { type: 'string', description: 'Input value' },
    },
    required: ['input'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      result: { type: 'string' },
    },
  },
};

export async function execute(input: { input: string }): Promise<ToolResult> {
  return {
    success: true,
    data: { result: \`Processed: \${input.input}\` },
  };
}
`,

  agent: `/**
 * Example Agent Configuration
 */
import { AgentConfig } from '@ggakila/ionix-framework';

export const myAgent: AgentConfig = {
  name: 'my-agent',
  description: 'A custom AI agent',
  llmProvider: 'openai',
  model: 'gpt-4',
  systemPrompt: 'You are a helpful assistant.',
  allowedTools: ['*'],
  maxIterations: 10,
  temperature: 0.7,
};
`,

  config: `/**
 * Ionix Configuration
 */
export default {
  runtime: {
    name: 'my-ionix-app',
    version: '1.0.0',
  },
  llm: {
    defaultProvider: 'openai',
    providers: {
      openai: {
        apiKey: process.env.OPENAI_API_KEY,
      },
    },
  },
  tools: {
    directory: './tools',
  },
  workflows: {
    directory: './workflows',
  },
  agents: {
    directory: './agents',
  },
};
`,

  packageJson: (name: string) => JSON.stringify({
    name,
    version: '1.0.0',
    description: 'Ionix project',
    main: 'dist/index.js',
    scripts: {
      build: 'tsc',
      start: 'node dist/index.js',
      dev: 'ts-node src/index.ts',
      test: 'jest',
    },
    dependencies: {
      '@ggakila/ionix-framework': '^0.1.0',
    },
    devDependencies: {
      '@types/node': '^20.0.0',
      typescript: '^5.0.0',
      'ts-node': '^10.0.0',
      jest: '^29.0.0',
      '@types/jest': '^29.0.0',
    },
  }, null, 2),

  tsconfig: JSON.stringify({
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
  }, null, 2),

  indexTs: `/**
 * Ionix Application Entry Point
 */
import { IonixRuntime } from '@ggakila/ionix-framework';
import config from './config';

async function main() {
  const runtime = new IonixRuntime(config);
  
  await runtime.start();
  
  console.log('Ionix runtime started');
  
  // Handle shutdown
  process.on('SIGINT', async () => {
    await runtime.stop();
    process.exit(0);
  });
}

main().catch(console.error);
`,
};

export class ProjectCommands {

  static getCreateCommand(): Command {
    return {
      name: 'create',
      description: 'Create a new ionix project with interactive setup',
      usage: 'create [name]',
      aliases: ['c', 'new'],
      flags: [
        {
          name: 'yes',
          short: 'y',
          description: 'Skip prompts and use defaults',
          type: 'boolean',
          default: false,
        },
      ],
      execute: async (context: CommandContext): Promise<CommandResult> => {
        const projectName = context.args[0];
        const skipPrompts = context.flags.yes as boolean || context.flags.y as boolean;

        try {
          let options;

          if (skipPrompts) {
            // Use defaults
            options = {
              projectName: projectName || 'my-ionix-app',
              llmProviders: ['openai'],
              selectedModels: { openai: 'gpt-4o' },
              integrations: ['http', 'webhook'],
              features: ['workflows', 'agents'],
              agentPersonality: 'helpful',
              typescript: true,
              git: true,
              deployment: ['docker'],
              security: ['https-only', 'input-validation'],
            };
          } else {
            // Interactive setup
            const wizard = new SetupWizard();
            options = await wizard.run(projectName);
          }

          // Check if directory exists
          const targetDir = path.join(context.cwd, options.projectName);
          if (fs.existsSync(targetDir)) {
            return {
              success: false,
              message: `Directory '${options.projectName}' already exists. Choose a different name or delete the existing directory.`,
              exitCode: 1,
            };
          }

          // Generate project
          const generator = new ProjectGenerator();
          await generator.generate(options, context.cwd);

          return {
            success: true,
            message: `Project '${options.projectName}' created successfully!`,
            data: { projectDir: targetDir, options },
          };
        } catch (error) {
          return {
            success: false,
            message: `Failed to create project: ${(error as Error).message}`,
            exitCode: 1,
          };
        }
      },
    };
  }

  static getInitCommand(): Command {
    return {
      name: 'init',
      description: 'Initialize a new ionix project',
      usage: 'init [name] [options]',
      aliases: ['i', 'new'],
      flags: [
        {
          name: 'template',
          short: 't',
          description: 'Project template (basic, full)',
          type: 'string',
          default: 'basic',
        },
        {
          name: 'force',
          short: 'f',
          description: 'Overwrite existing files',
          type: 'boolean',
          default: false,
        },
      ],
      execute: async (context: CommandContext): Promise<CommandResult> => {
        const projectName = context.args[0] || 'ionix-project';
        const template = context.flags.template as string || 'basic';
        const force = context.flags.force as boolean || false;

        const projectDir = path.join(context.cwd, projectName);

        // Check if directory exists
        if (fs.existsSync(projectDir) && !force) {
          return {
            success: false,
            message: `Directory '${projectName}' already exists. Use --force to overwrite.`,
            exitCode: 1,
          };
        }

        try {
          // Create project structure
          const dirs = [
            projectDir,
            path.join(projectDir, 'src'),
            path.join(projectDir, 'src', 'tools'),
            path.join(projectDir, 'src', 'workflows'),
            path.join(projectDir, 'src', 'agents'),
          ];

          for (const dir of dirs) {
            if (!fs.existsSync(dir)) {
              fs.mkdirSync(dir, { recursive: true });
            }
          }

          // Write files
          const files: Array<[string, string]> = [
            [path.join(projectDir, 'package.json'), TEMPLATES.packageJson(projectName)],
            [path.join(projectDir, 'tsconfig.json'), TEMPLATES.tsconfig],
            [path.join(projectDir, 'src', 'index.ts'), TEMPLATES.indexTs],
            [path.join(projectDir, 'src', 'config.ts'), TEMPLATES.config],
          ];

          if (template === 'full') {
            files.push(
              [path.join(projectDir, 'src', 'tools', 'example.ts'), TEMPLATES.tool],
              [path.join(projectDir, 'src', 'workflows', 'example.ts'), TEMPLATES.workflow],
              [path.join(projectDir, 'src', 'agents', 'example.ts'), TEMPLATES.agent]
            );
          }

          for (const [filePath, content] of files) {
            fs.writeFileSync(filePath, content, 'utf-8');
          }

          context.logger.info(`Project '${projectName}' created successfully`);

          return {
            success: true,
            message: `
Project '${projectName}' created successfully!

Next steps:
  cd ${projectName}
  npm install
  npm run dev
`,
            data: { projectDir, template },
          };
        } catch (error) {
          return {
            success: false,
            message: `Failed to create project: ${(error as Error).message}`,
            exitCode: 1,
          };
        }
      },
    };
  }

  static getGenerateCommand(): Command {
    return {
      name: 'generate',
      description: 'Generate boilerplate code',
      usage: 'generate <type> <name>',
      aliases: ['g', 'gen'],
      subcommands: [
        {
          name: 'tool',
          description: 'Generate a new tool',
          usage: 'generate tool <name>',
          execute: async (context: CommandContext): Promise<CommandResult> => {
            const name = context.args[0];
            if (!name) {
              return {
                success: false,
                message: 'Tool name is required',
                exitCode: 1,
              };
            }

            const fileName = `${name}.ts`;
            const filePath = path.join(context.cwd, 'src', 'tools', fileName);

            const content = TEMPLATES.tool.replace(/my-tool/g, name).replace(/myTool/g, name);

            try {
              const dir = path.dirname(filePath);
              if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
              }
              fs.writeFileSync(filePath, content, 'utf-8');

              return {
                success: true,
                message: `Tool '${name}' created at ${filePath}`,
              };
            } catch (error) {
              return {
                success: false,
                message: `Failed to create tool: ${(error as Error).message}`,
                exitCode: 1,
              };
            }
          },
        },
        {
          name: 'workflow',
          description: 'Generate a new workflow',
          usage: 'generate workflow <name>',
          execute: async (context: CommandContext): Promise<CommandResult> => {
            const name = context.args[0];
            if (!name) {
              return {
                success: false,
                message: 'Workflow name is required',
                exitCode: 1,
              };
            }

            const fileName = `${name}.ts`;
            const filePath = path.join(context.cwd, 'src', 'workflows', fileName);

            const content = TEMPLATES.workflow
              .replace(/my-workflow/g, name)
              .replace(/myWorkflow/g, name)
              .replace(/My Workflow/g, name);

            try {
              const dir = path.dirname(filePath);
              if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
              }
              fs.writeFileSync(filePath, content, 'utf-8');

              return {
                success: true,
                message: `Workflow '${name}' created at ${filePath}`,
              };
            } catch (error) {
              return {
                success: false,
                message: `Failed to create workflow: ${(error as Error).message}`,
                exitCode: 1,
              };
            }
          },
        },
        {
          name: 'agent',
          description: 'Generate a new agent',
          usage: 'generate agent <name>',
          execute: async (context: CommandContext): Promise<CommandResult> => {
            const name = context.args[0];
            if (!name) {
              return {
                success: false,
                message: 'Agent name is required',
                exitCode: 1,
              };
            }

            const fileName = `${name}.ts`;
            const filePath = path.join(context.cwd, 'src', 'agents', fileName);

            const content = TEMPLATES.agent
              .replace(/my-agent/g, name)
              .replace(/myAgent/g, name)
              .replace(/A custom AI agent/g, `${name} AI agent`);

            try {
              const dir = path.dirname(filePath);
              if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
              }
              fs.writeFileSync(filePath, content, 'utf-8');

              return {
                success: true,
                message: `Agent '${name}' created at ${filePath}`,
              };
            } catch (error) {
              return {
                success: false,
                message: `Failed to create agent: ${(error as Error).message}`,
                exitCode: 1,
              };
            }
          },
        },
      ],
      execute: async (context: CommandContext): Promise<CommandResult> => {
        return {
          success: false,
          message: 'Please specify what to generate: tool, workflow, or agent',
          exitCode: 1,
        };
      },
    };
  }
}
