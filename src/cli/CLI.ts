import { Logger } from '../types/tool';

export interface CommandContext {
  args: string[];
  flags: Record<string, string | boolean>;
  cwd: string;
  logger: Logger;
}

export interface CommandResult {
  success: boolean;
  message?: string;
  data?: unknown;
  exitCode?: number;
}

export interface Command {
  name: string;
  description: string;
  usage: string;
  aliases?: string[];
  flags?: FlagDefinition[];
  subcommands?: Command[];
  execute(context: CommandContext): Promise<CommandResult>;
}

export interface FlagDefinition {
  name: string;
  short?: string;
  description: string;
  required?: boolean;
  default?: string | boolean;
  type: 'string' | 'boolean';
}

export class CLI {
  private commands: Map<string, Command> = new Map();
  private aliases: Map<string, string> = new Map();
  private logger: Logger;
  private name: string;
  private version: string;

  constructor(name: string, version: string, logger: Logger) {
    this.name = name;
    this.version = version;
    this.logger = logger;

    // Register built-in commands
    this.registerCommand(this.createHelpCommand());
    this.registerCommand(this.createVersionCommand());
  }

  registerCommand(command: Command): void {
    this.commands.set(command.name, command);
    
    if (command.aliases) {
      for (const alias of command.aliases) {
        this.aliases.set(alias, command.name);
      }
    }
  }

  async run(argv: string[]): Promise<CommandResult> {
    const { commandName, args, flags } = this.parseArgs(argv);

    if (!commandName) {
      return this.showHelp();
    }

    // Resolve alias
    const resolvedName = this.aliases.get(commandName) || commandName;
    const command = this.commands.get(resolvedName);

    if (!command) {
      return {
        success: false,
        message: `Unknown command: ${commandName}. Run '${this.name} help' for usage.`,
        exitCode: 1,
      };
    }

    // Check for subcommand
    if (command.subcommands && args.length > 0) {
      const subcommandName = args[0];
      const subcommand = command.subcommands.find(
        sc => sc.name === subcommandName || sc.aliases?.includes(subcommandName)
      );

      if (subcommand) {
        const context: CommandContext = {
          args: args.slice(1),
          flags,
          cwd: process.cwd(),
          logger: this.logger,
        };

        try {
          return await subcommand.execute(context);
        } catch (error) {
          return {
            success: false,
            message: `Error executing command: ${(error as Error).message}`,
            exitCode: 1,
          };
        }
      }
    }

    // Validate required flags
    if (command.flags) {
      for (const flagDef of command.flags) {
        if (flagDef.required && !(flagDef.name in flags)) {
          return {
            success: false,
            message: `Missing required flag: --${flagDef.name}`,
            exitCode: 1,
          };
        }
        // Apply defaults
        if (flagDef.default !== undefined && !(flagDef.name in flags)) {
          flags[flagDef.name] = flagDef.default;
        }
      }
    }

    const context: CommandContext = {
      args,
      flags,
      cwd: process.cwd(),
      logger: this.logger,
    };

    try {
      return await command.execute(context);
    } catch (error) {
      return {
        success: false,
        message: `Error executing command: ${(error as Error).message}`,
        exitCode: 1,
      };
    }
  }

  private parseArgs(argv: string[]): {
    commandName: string | null;
    args: string[];
    flags: Record<string, string | boolean>;
  } {
    const flags: Record<string, string | boolean> = {};
    const args: string[] = [];
    let commandName: string | null = null;

    for (let i = 0; i < argv.length; i++) {
      const arg = argv[i];

      if (arg.startsWith('--')) {
        // Long flag
        const [key, value] = arg.slice(2).split('=');
        if (value !== undefined) {
          flags[key] = value;
        } else if (argv[i + 1] && !argv[i + 1].startsWith('-')) {
          flags[key] = argv[++i];
        } else {
          flags[key] = true;
        }
      } else if (arg.startsWith('-') && arg.length === 2) {
        // Short flag
        const key = arg.slice(1);
        if (argv[i + 1] && !argv[i + 1].startsWith('-')) {
          flags[key] = argv[++i];
        } else {
          flags[key] = true;
        }
      } else if (!commandName) {
        commandName = arg;
      } else {
        args.push(arg);
      }
    }

    return { commandName, args, flags };
  }

  private showHelp(): CommandResult {
    const lines: string[] = [
      `${this.name} v${this.version}`,
      '',
      'Usage:',
      `  ${this.name} <command> [options]`,
      '',
      'Commands:',
    ];

    for (const [name, command] of this.commands) {
      lines.push(`  ${name.padEnd(15)} ${command.description}`);
    }

    lines.push('');
    lines.push(`Run '${this.name} help <command>' for more information on a command.`);

    return {
      success: true,
      message: lines.join('\n'),
    };
  }

  private createHelpCommand(): Command {
    return {
      name: 'help',
      description: 'Show help for a command',
      usage: 'help [command]',
      aliases: ['h', '?'],
      execute: async (context: CommandContext): Promise<CommandResult> => {
        if (context.args.length === 0) {
          return this.showHelp();
        }

        const commandName = context.args[0];
        const resolvedName = this.aliases.get(commandName) || commandName;
        const command = this.commands.get(resolvedName);

        if (!command) {
          return {
            success: false,
            message: `Unknown command: ${commandName}`,
            exitCode: 1,
          };
        }

        const lines: string[] = [
          `${command.name} - ${command.description}`,
          '',
          'Usage:',
          `  ${this.name} ${command.usage}`,
        ];

        if (command.aliases && command.aliases.length > 0) {
          lines.push('');
          lines.push(`Aliases: ${command.aliases.join(', ')}`);
        }

        if (command.flags && command.flags.length > 0) {
          lines.push('');
          lines.push('Flags:');
          for (const flag of command.flags) {
            const shortFlag = flag.short ? `-${flag.short}, ` : '    ';
            const required = flag.required ? ' (required)' : '';
            const defaultVal = flag.default !== undefined ? ` [default: ${flag.default}]` : '';
            lines.push(`  ${shortFlag}--${flag.name.padEnd(15)} ${flag.description}${required}${defaultVal}`);
          }
        }

        if (command.subcommands && command.subcommands.length > 0) {
          lines.push('');
          lines.push('Subcommands:');
          for (const sub of command.subcommands) {
            lines.push(`  ${sub.name.padEnd(15)} ${sub.description}`);
          }
        }

        return {
          success: true,
          message: lines.join('\n'),
        };
      },
    };
  }

  private createVersionCommand(): Command {
    return {
      name: 'version',
      description: 'Show version information',
      usage: 'version',
      aliases: ['v', '-v', '--version'],
      execute: async (): Promise<CommandResult> => {
        return {
          success: true,
          message: `${this.name} v${this.version}`,
        };
      },
    };
  }

  getCommands(): Command[] {
    return Array.from(this.commands.values());
  }
}
