/**
 * Tool Installation CLI Commands
 * Implements shadcn-style tool installation
 * 
 * Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6
 */

import { Command, CommandContext, CommandResult } from '../CLI';
import { ToolInstaller, formatToolList } from '../ToolInstaller';

export class ToolCommands {
  /**
   * Get the 'add' command for installing tools
   */
  static getAddCommand(): Command {
    return {
      name: 'add',
      description: 'Add a tool to your project (shadcn-style)',
      usage: 'add <tool-name> [options]',
      aliases: ['install', 'i'],
      flags: [
        {
          name: 'list',
          short: 'l',
          description: 'List all available tools',
          type: 'boolean',
          default: false,
        },
        {
          name: 'force',
          short: 'f',
          description: 'Overwrite existing tool files',
          type: 'boolean',
          default: false,
        },
        {
          name: 'skip-credentials',
          description: 'Skip credential prompts',
          type: 'boolean',
          default: false,
        },
      ],
      execute: async (context: CommandContext): Promise<CommandResult> => {
        const installer = new ToolInstaller(context.cwd);
        const listTools = context.flags.list as boolean || context.flags.l as boolean;
        const force = context.flags.force as boolean || context.flags.f as boolean;
        const skipCredentials = context.flags['skip-credentials'] as boolean;

        // List available tools
        if (listTools || context.args.length === 0) {
          const byCategory = installer.listByCategory();
          const lines: string[] = [
            'Available tools:',
            '',
          ];

          for (const [category, tools] of Object.entries(byCategory)) {
            lines.push(`${category.charAt(0).toUpperCase() + category.slice(1)}:`);
            lines.push(formatToolList(tools));
            lines.push('');
          }

          lines.push('Usage: ionix add <tool-name>');
          lines.push('Example: ionix add http');

          return {
            success: true,
            message: lines.join('\n'),
          };
        }

        // Install specified tool
        const toolName = context.args[0];
        
        // Check if tool exists
        const tool = installer.getTool(toolName);
        if (!tool) {
          const available = installer.listAvailable();
          const suggestions = available
            .filter(t => t.name.includes(toolName) || toolName.includes(t.name))
            .map(t => t.name);

          let message = `Tool '${toolName}' not found.`;
          if (suggestions.length > 0) {
            message += ` Did you mean: ${suggestions.join(', ')}?`;
          }
          message += '\nRun \'ionix add --list\' to see all available tools.';

          return {
            success: false,
            message,
            exitCode: 1,
          };
        }

        // Check if already installed
        if (installer.isInstalled(toolName) && !force) {
          return {
            success: false,
            message: `Tool '${toolName}' is already installed.\nUse --force to overwrite existing files.`,
            exitCode: 1,
          };
        }

        // Install the tool
        context.logger.info(`Installing ${toolName}...`);
        
        const result = await installer.install(toolName, {
          force,
          skipCredentials,
        });

        if (!result.success) {
          return {
            success: false,
            message: result.message,
            exitCode: 1,
          };
        }

        // Build success message
        const lines: string[] = [
          `✅ ${result.message}`,
          '',
        ];

        if (result.filesCreated && result.filesCreated.length > 0) {
          lines.push('Files created:');
          for (const file of result.filesCreated) {
            lines.push(`  - ${file}`);
          }
          lines.push('');
        }

        if (result.credentialsNeeded && result.credentialsNeeded.length > 0) {
          lines.push('⚠️  This tool requires the following credentials:');
          for (const cred of result.credentialsNeeded) {
            lines.push(`  - ${cred}`);
          }
          lines.push('');
          lines.push('Add them to your .env file before using this tool.');
        }

        // Check for npm dependencies
        if (tool.dependencies && tool.dependencies.length > 0) {
          lines.push('');
          lines.push('📦 Install required dependencies:');
          lines.push(`  npm install ${tool.dependencies.join(' ')}`);
        }

        return {
          success: true,
          message: lines.join('\n'),
          data: result,
        };
      },
    };
  }

  /**
   * Get the 'tools' command for managing tools
   */
  static getToolsCommand(): Command {
    return {
      name: 'tools',
      description: 'Manage installed tools',
      usage: 'tools <subcommand>',
      subcommands: [
        {
          name: 'list',
          description: 'List all available tools',
          usage: 'tools list',
          execute: async (context: CommandContext): Promise<CommandResult> => {
            const installer = new ToolInstaller(context.cwd);
            const byCategory = installer.listByCategory();
            const lines: string[] = ['Available tools:', ''];

            for (const [category, tools] of Object.entries(byCategory)) {
              lines.push(`${category.charAt(0).toUpperCase() + category.slice(1)}:`);
              for (const tool of tools) {
                const installed = installer.isInstalled(tool.name) ? ' ✓' : '';
                const credentials = tool.requiredCredentials 
                  ? ` (requires: ${tool.requiredCredentials.join(', ')})`
                  : '';
                lines.push(`  ${tool.name.padEnd(15)}${installed} ${tool.description}${credentials}`);
              }
              lines.push('');
            }

            return {
              success: true,
              message: lines.join('\n'),
            };
          },
        },
        {
          name: 'info',
          description: 'Show information about a tool',
          usage: 'tools info <tool-name>',
          execute: async (context: CommandContext): Promise<CommandResult> => {
            const toolName = context.args[0];
            if (!toolName) {
              return {
                success: false,
                message: 'Please specify a tool name: ionix tools info <tool-name>',
                exitCode: 1,
              };
            }

            const installer = new ToolInstaller(context.cwd);
            const tool = installer.getTool(toolName);

            if (!tool) {
              return {
                success: false,
                message: `Tool '${toolName}' not found.`,
                exitCode: 1,
              };
            }

            const installed = installer.isInstalled(toolName);
            const lines: string[] = [
              `Tool: ${tool.name}`,
              `Version: ${tool.version}`,
              `Category: ${tool.category}`,
              `Description: ${tool.description}`,
              `Status: ${installed ? 'Installed ✓' : 'Not installed'}`,
            ];

            if (tool.requiredCredentials && tool.requiredCredentials.length > 0) {
              lines.push('');
              lines.push('Required credentials:');
              for (const cred of tool.requiredCredentials) {
                const isSet = process.env[cred] ? '✓' : '✗';
                lines.push(`  ${isSet} ${cred}`);
              }
            }

            if (tool.dependencies && tool.dependencies.length > 0) {
              lines.push('');
              lines.push('Dependencies:');
              for (const dep of tool.dependencies) {
                lines.push(`  - ${dep}`);
              }
            }

            lines.push('');
            lines.push('Files:');
            for (const file of tool.files) {
              lines.push(`  - ${file.path}`);
            }

            if (!installed) {
              lines.push('');
              lines.push(`Install with: ionix add ${tool.name}`);
            }

            return {
              success: true,
              message: lines.join('\n'),
            };
          },
        },
      ],
      execute: async (context: CommandContext): Promise<CommandResult> => {
        return {
          success: false,
          message: 'Please specify a subcommand: list, info\nExample: ionix tools list',
          exitCode: 1,
        };
      },
    };
  }
}
