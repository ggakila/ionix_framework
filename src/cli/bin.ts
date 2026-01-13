#!/usr/bin/env node

import { CLI } from './CLI';
import { ProjectCommands } from './commands/ProjectCommands';
import { ToolCommands } from './commands/ToolCommands';
import { DeployCommands } from './commands/DeployCommands';
import { Logger } from '../types/tool';

// Simple console logger
const logger: Logger = {
  debug: (msg: string) => console.log(`[DEBUG] ${msg}`),
  info: (msg: string) => console.log(msg),
  warn: (msg: string) => console.warn(`[WARN] ${msg}`),
  error: (msg: string) => console.error(`[ERROR] ${msg}`),
};

async function main(): Promise<void> {
  const cli = new CLI('ionix', '0.2.0-beta.1', logger);

  // Register project commands
  cli.registerCommand(ProjectCommands.getCreateCommand());
  cli.registerCommand(ProjectCommands.getInitCommand());
  cli.registerCommand(ProjectCommands.getGenerateCommand());
  
  // Register tool commands
  cli.registerCommand(ToolCommands.getAddCommand());
  cli.registerCommand(ToolCommands.getToolsCommand());
  
  // Register deploy commands
  cli.registerCommand(DeployCommands.getDeployCommand());

  // Parse args (skip node and script path)
  const args = process.argv.slice(2);
  
  const result = await cli.run(args);

  if (result.message) {
    console.log(result.message);
  }

  process.exit(result.exitCode || (result.success ? 0 : 1));
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
