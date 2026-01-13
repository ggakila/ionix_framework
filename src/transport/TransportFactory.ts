import { Transport, TransportConfig, LocalTransportConfig, HttpTransportConfig, StdioTransportConfig, QueueTransportConfig } from '../types/transport';
import { Logger } from '../types/tool';
import { ConfigurationError, ErrorCodes } from '../types/error';
import { LocalTransport } from './LocalTransport';
import { HttpTransport } from './HttpTransport';
import { StdioTransport } from './StdioTransport';
import { QueueTransport } from './QueueTransport';

export class TransportFactory {
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  async create(config: TransportConfig): Promise<Transport> {
    let transport: Transport;

    switch (config.type) {
      case 'local':
        transport = new LocalTransport();
        await transport.initialize(config as LocalTransportConfig);
        break;

      case 'http':
        transport = new HttpTransport();
        await transport.initialize(config as HttpTransportConfig);
        break;

      case 'stdio':
        transport = new StdioTransport();
        await transport.initialize(config as StdioTransportConfig);
        break;

      case 'queue':
        transport = new QueueTransport();
        await transport.initialize(config as QueueTransportConfig);
        break;

      default:
        throw new ConfigurationError(
          `Unknown transport type: ${(config as any).type}`,
          ErrorCodes.INVALID_CONFIG
        );
    }

    // Set logger on transport
    if ('setLogger' in transport && typeof transport.setLogger === 'function') {
      (transport as any).setLogger(this.logger);
    }

    this.logger.info(`Created transport: ${config.type}`);
    return transport;
  }

  async createLocal(modulePath: string, className?: string): Promise<LocalTransport> {
    const transport = new LocalTransport();
    await transport.initialize({
      type: 'local',
      config: { modulePath, className },
    });
    transport.setLogger(this.logger);
    return transport;
  }

  async createHttp(baseUrl: string, options?: Partial<HttpTransportConfig['config']>): Promise<HttpTransport> {
    const transport = new HttpTransport();
    await transport.initialize({
      type: 'http',
      config: { baseUrl, ...options },
    });
    transport.setLogger(this.logger);
    return transport;
  }

  async createStdio(command: string, args?: string[], env?: Record<string, string>): Promise<StdioTransport> {
    const transport = new StdioTransport();
    await transport.initialize({
      type: 'stdio',
      config: { command, args, env },
    });
    transport.setLogger(this.logger);
    return transport;
  }

  async createQueue(queueUrl: string, requestQueue: string, responseQueue: string): Promise<QueueTransport> {
    const transport = new QueueTransport();
    await transport.initialize({
      type: 'queue',
      config: { queueUrl, requestQueue, responseQueue },
    });
    transport.setLogger(this.logger);
    return transport;
  }
}