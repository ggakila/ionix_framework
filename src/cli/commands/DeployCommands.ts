/**
 * Deploy CLI Commands
 * Implements Docker deployment commands
 * 
 * Requirements: 9.1, 9.6
 */

import * as path from 'path';
import { Command, CommandContext, CommandResult } from '../CLI';
import { DockerDeployment, DockerConfig } from '../DockerDeployment';

export class DeployCommands {
  /**
   * Get the 'deploy' command
   */
  static getDeployCommand(): Command {
    return {
      name: 'deploy',
      description: 'Build and deploy your Ionix application',
      usage: 'deploy [options]',
      flags: [
        {
          name: 'build',
          short: 'b',
          description: 'Build Docker image only',
          type: 'boolean',
          default: false,
        },
        {
          name: 'run',
          short: 'r',
          description: 'Run container after building',
          type: 'boolean',
          default: false,
        },
        {
          name: 'port',
          short: 'p',
          description: 'Port to expose',
          type: 'string',
          default: '3000',
        },
        {
          name: 'detach',
          short: 'd',
          description: 'Run container in detached mode',
          type: 'boolean',
          default: true,
        },
        {
          name: 'generate',
          short: 'g',
          description: 'Generate Docker files only',
          type: 'boolean',
          default: false,
        },
        {
          name: 'validate',
          short: 'v',
          description: 'Validate existing Docker configuration',
          type: 'boolean',
          default: false,
        },
      ],
      execute: async (context: CommandContext): Promise<CommandResult> => {
        const deployment = new DockerDeployment(context.cwd);
        const projectName = path.basename(context.cwd);
        
        const buildOnly = context.flags.build as boolean || context.flags.b as boolean;
        const runAfter = context.flags.run as boolean || context.flags.r as boolean;
        const port = parseInt(context.flags.port as string || '3000', 10);
        const detach = context.flags.detach as boolean ?? true;
        const generateOnly = context.flags.generate as boolean || context.flags.g as boolean;
        const validateOnly = context.flags.validate as boolean || context.flags.v as boolean;

        // Validate existing configuration
        if (validateOnly) {
          const validation = deployment.validateExisting();
          const lines: string[] = ['Docker Security Validation:', ''];

          if (validation.dockerfile) {
            lines.push('Dockerfile:');
            lines.push(`  Score: ${validation.dockerfile.score}/100`);
            lines.push(`  Valid: ${validation.dockerfile.valid ? '✓' : '✗'}`);
            
            if (validation.dockerfile.issues.length > 0) {
              lines.push('  Issues:');
              for (const issue of validation.dockerfile.issues) {
                const icon = issue.severity === 'critical' ? '🔴' :
                             issue.severity === 'high' ? '🟠' :
                             issue.severity === 'medium' ? '🟡' : '🟢';
                lines.push(`    ${icon} [${issue.severity}] ${issue.message}`);
                lines.push(`       → ${issue.recommendation}`);
              }
            }
            lines.push('');
          } else {
            lines.push('Dockerfile: Not found');
            lines.push('');
          }

          if (validation.compose) {
            lines.push('docker-compose.yml:');
            lines.push(`  Score: ${validation.compose.score}/100`);
            lines.push(`  Valid: ${validation.compose.valid ? '✓' : '✗'}`);
            
            if (validation.compose.issues.length > 0) {
              lines.push('  Issues:');
              for (const issue of validation.compose.issues) {
                const icon = issue.severity === 'critical' ? '🔴' :
                             issue.severity === 'high' ? '🟠' :
                             issue.severity === 'medium' ? '🟡' : '🟢';
                lines.push(`    ${icon} [${issue.severity}] ${issue.message}`);
                lines.push(`       → ${issue.recommendation}`);
              }
            }
          } else {
            lines.push('docker-compose.yml: Not found');
          }

          return {
            success: true,
            message: lines.join('\n'),
          };
        }

        // Generate Docker files
        if (generateOnly) {
          const config: DockerConfig = {
            projectName,
            port,
            nonRootUser: true,
            healthCheck: true,
          };

          const files = deployment.writeFiles(config);
          
          return {
            success: true,
            message: `Docker files generated:\n${files.map(f => `  - ${f}`).join('\n')}\n\nRun 'ionix deploy --build' to build the image.`,
          };
        }

        // Check if Docker is available
        const dockerAvailable = await deployment.isDockerAvailable();
        if (!dockerAvailable) {
          return {
            success: false,
            message: 'Docker is not installed or not running.\nPlease install Docker from https://docker.com and try again.',
            exitCode: 1,
          };
        }

        // Build image
        if (buildOnly || runAfter) {
          context.logger.info(`Building Docker image for ${projectName}...`);
          
          const buildResult = await deployment.build(projectName);
          if (!buildResult.success) {
            return {
              success: false,
              message: buildResult.message,
              exitCode: 1,
            };
          }

          context.logger.info(buildResult.message);

          if (!runAfter) {
            return {
              success: true,
              message: `\n✅ ${buildResult.message}\n\nRun with: docker run -p ${port}:${port} --env-file .env ${projectName}`,
            };
          }
        }

        // Run container
        if (runAfter) {
          context.logger.info(`Starting container on port ${port}...`);
          
          const runResult = await deployment.run({ port, detach });
          if (!runResult.success) {
            return {
              success: false,
              message: runResult.message,
              exitCode: 1,
            };
          }

          return {
            success: true,
            message: `\n✅ ${runResult.message}\n\nView logs: docker logs ${projectName}\nStop: docker stop ${projectName}`,
          };
        }

        // Default: show help
        return {
          success: true,
          message: `Ionix Deploy

Usage:
  ionix deploy --generate    Generate Docker files
  ionix deploy --validate    Validate existing Docker config
  ionix deploy --build       Build Docker image
  ionix deploy --build --run Build and run container

Options:
  -g, --generate   Generate Dockerfile and docker-compose.yml
  -v, --validate   Validate security of existing Docker config
  -b, --build      Build Docker image
  -r, --run        Run container after building
  -p, --port       Port to expose (default: 3000)
  -d, --detach     Run in detached mode (default: true)
`,
        };
      },
    };
  }
}
