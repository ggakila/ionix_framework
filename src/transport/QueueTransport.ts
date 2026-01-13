import { BaseTransport } from './BaseTransport';
import { QueueTransportConfig } from '../types/transport';
import { ToolSpec, ToolContext, ToolResult } from '../types/tool';
import { TransportError, ErrorCodes } from '../types/error';
import { v4 as uuidv4 } from 'uuid';

interface QueueMessage {
  id: string;
  tool: string;
  input: unknown;
  context: {
    executionId: string;
    workflowId: string;
    stepId: string;
  };
  timestamp: number;
}

interface QueueResponse {
  id: string;
  success: boolean;
  data?: unknown;
  error?: string;
  timestamp: number;
}

export class QueueTransport extends BaseTransport {
  name = 'queue';
  private queueConfig!: QueueTransportConfig;
  private pendingRequests: Map<string, {
    resolve: (value: ToolResult) => void;
    reject: (error: Error) => void;
    timeout: NodeJS.Timeout;
  }> = new Map();
  private isPolling: boolean = false;
  private pollInterval: NodeJS.Timeout | null = null;

  // In-memory queue for demonstration (would be replaced with actual queue implementation)
  private requestQueue: QueueMessage[] = [];
  private responseQueue: QueueResponse[] = [];

  async initialize(config: QueueTransportConfig): Promise<void> {
    await super.initialize(config);
    this.queueConfig = config;

    // Start polling for responses
    this.startPolling();
  }

  private startPolling(): void {
    if (this.isPolling) {
      return;
    }

    this.isPolling = true;
    this.pollInterval = setInterval(() => {
      this.processResponses();
    }, 100);
  }

  private stopPolling(): void {
    this.isPolling = false;
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
  }

  private processResponses(): void {
    while (this.responseQueue.length > 0) {
      const response = this.responseQueue.shift();
      if (!response) continue;

      const pending = this.pendingRequests.get(response.id);
      if (!pending) continue;

      clearTimeout(pending.timeout);
      this.pendingRequests.delete(response.id);

      if (response.success) {
        pending.resolve({
          success: true,
          data: response.data,
          metadata: {
            transport: 'queue',
            responseTime: Date.now() - response.timestamp,
          },
        });
      } else {
        pending.resolve({
          success: false,
          error: response.error,
          metadata: {
            transport: 'queue',
            responseTime: Date.now() - response.timestamp,
          },
        });
      }
    }
  }

  private async sendToQueue(message: QueueMessage): Promise<void> {
    // In a real implementation, this would send to an actual message queue
    // (e.g., RabbitMQ, AWS SQS, Redis, etc.)
    this.requestQueue.push(message);

    // Simulate async processing
    setTimeout(() => {
      this.simulateWorkerProcessing(message);
    }, 50);
  }

  private simulateWorkerProcessing(message: QueueMessage): void {
    // In a real implementation, this would be handled by a separate worker process
    const response: QueueResponse = {
      id: message.id,
      success: true,
      data: { processed: true, tool: message.tool },
      timestamp: Date.now(),
    };

    this.responseQueue.push(response);
  }

  async execute(tool: string, input: unknown, context: ToolContext): Promise<ToolResult> {
    this.ensureInitialized();

    const id = uuidv4();
    const startTime = Date.now();

    const message: QueueMessage = {
      id,
      tool,
      input,
      context: {
        executionId: context.executionId,
        workflowId: context.workflowId,
        stepId: context.stepId,
      },
      timestamp: startTime,
    };

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(id);
        resolve({
          success: false,
          error: 'Request timeout',
          metadata: {
            transport: 'queue',
            duration: Date.now() - startTime,
          },
        });
      }, 60000); // 60 second timeout for async operations

      this.pendingRequests.set(id, { resolve, reject, timeout });

      this.sendToQueue(message).catch(error => {
        clearTimeout(timeout);
        this.pendingRequests.delete(id);
        resolve({
          success: false,
          error: (error as Error).message,
          metadata: {
            transport: 'queue',
            duration: Date.now() - startTime,
          },
        });
      });
    });
  }

  async healthCheck(): Promise<boolean> {
    if (!this.isInitialized) {
      return false;
    }

    // In a real implementation, this would check queue connectivity
    return this.isPolling;
  }

  async shutdown(): Promise<void> {
    this.stopPolling();

    // Clear pending requests
    for (const [id, pending] of this.pendingRequests) {
      clearTimeout(pending.timeout);
      pending.reject(new Error('Transport shutdown'));
    }
    this.pendingRequests.clear();

    // Clear queues
    this.requestQueue = [];
    this.responseQueue = [];

    await super.shutdown();
  }

  getStatistics(): QueueStatistics {
    return {
      pendingRequests: this.pendingRequests.size,
      requestQueueSize: this.requestQueue.length,
      responseQueueSize: this.responseQueue.length,
      isPolling: this.isPolling,
    };
  }
}

export interface QueueStatistics {
  pendingRequests: number;
  requestQueueSize: number;
  responseQueueSize: number;
  isPolling: boolean;
}