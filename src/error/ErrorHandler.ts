import { 
  IonixError, 
  ErrorCategory, 
  ErrorContext,
  ValidationError,
  ExecutionError,
  TransportError,
  SecurityError,
  ConfigurationError,
} from '../types/error';
import { Logger, MetricsCollector } from '../types/tool';
import { RetryPolicyConfig } from '../types/config';

export class ErrorHandler {
  private readonly logger: Logger;
  private readonly metrics: MetricsCollector;
  private readonly retryPolicy: RetryPolicyConfig;

  constructor(logger: Logger, metrics: MetricsCollector, retryPolicy: RetryPolicyConfig) {
    this.logger = logger;
    this.metrics = metrics;
    this.retryPolicy = retryPolicy;
  }

  async handleError(
    error: Error | IonixError,
    context: ErrorContext,
    operation?: () => Promise<any>
  ): Promise<{ success: boolean; result?: any; error?: Error }> {
    const ionixError = this.normalizeError(error, context);
    
    // Log the error with context
    this.logError(ionixError, context);
    
    // Update metrics
    this.updateErrorMetrics(ionixError);
    
    // Determine recovery strategy
    const strategy = this.getRecoveryStrategy(ionixError);
    
    switch (strategy) {
      case 'retry':
        if (operation) {
          return await this.retryOperation(operation, ionixError, context);
        }
        return { success: false, error: ionixError };
        
      case 'fail_fast':
        return { success: false, error: ionixError };
        
      case 'graceful_degradation':
        return await this.handleGracefulDegradation(ionixError, context);
        
      default:
        return { success: false, error: ionixError };
    }
  }

  private normalizeError(error: Error | IonixError, context: ErrorContext): IonixError {
    if (error instanceof IonixError) {
      return error;
    }

    // Convert standard errors to appropriate Ionix errors
    if (error.name === 'ValidationError' || error.message.includes('validation')) {
      return new ValidationError(error.message, context.executionId);
    }
    
    if (error.name === 'TypeError' || error.name === 'ReferenceError') {
      return new ExecutionError(error.message, context.executionId);
    }
    
    if (error.message.includes('timeout') || error.message.includes('connection')) {
      return new TransportError(error.message, context.executionId);
    }
    
    if (error.message.includes('unauthorized') || error.message.includes('forbidden')) {
      return new SecurityError(error.message, context.executionId);
    }
    
    // Default to execution error
    return new ExecutionError(error.message, context.executionId);
  }

  private getRecoveryStrategy(error: IonixError): 'retry' | 'fail_fast' | 'graceful_degradation' {
    switch (error.category) {
      case 'validation':
      case 'configuration':
        return 'fail_fast'; // These errors won't be fixed by retrying
        
      case 'transport':
        return 'retry'; // Network issues might be transient
        
      case 'execution':
        // Depends on the specific error
        if (error.message.includes('timeout')) {
          return 'retry';
        }
        return 'graceful_degradation';
        
      case 'security':
        return 'fail_fast'; // Security errors should not be retried
        
      default:
        return 'graceful_degradation';
    }
  }

  private async retryOperation(
    operation: () => Promise<any>,
    error: IonixError,
    context: ErrorContext
  ): Promise<{ success: boolean; result?: any; error?: Error }> {
    let lastError = error;
    
    for (let attempt = 1; attempt <= this.retryPolicy.maxAttempts; attempt++) {
      if (attempt > 1) {
        const delay = this.calculateDelay(attempt - 1);
        this.logger.info(`Retrying operation (attempt ${attempt}/${this.retryPolicy.maxAttempts}) after ${delay}ms`, {
          executionId: context.executionId,
          workflowId: context.workflowId,
          stepId: context.stepId,
        });
        
        await this.sleep(delay);
      }
      
      try {
        const result = await operation();
        
        if (attempt > 1) {
          this.logger.info(`Operation succeeded on retry attempt ${attempt}`, {
            executionId: context.executionId,
          });
          this.metrics.increment('errors.retry_success', {
            category: error.category,
            attempt: attempt.toString(),
          });
        }
        
        return { success: true, result };
        
      } catch (retryError) {
        lastError = this.normalizeError(retryError as Error, context);
        this.metrics.increment('errors.retry_attempt', {
          category: error.category,
          attempt: attempt.toString(),
        });
        
        // If this is a different type of error, don't continue retrying
        if (lastError.category !== error.category) {
          break;
        }
      }
    }
    
    this.logger.error(`Operation failed after ${this.retryPolicy.maxAttempts} attempts`, lastError, {
      executionId: context.executionId,
    });
    
    this.metrics.increment('errors.retry_exhausted', {
      category: error.category,
    });
    
    return { success: false, error: lastError };
  }

  private async handleGracefulDegradation(
    error: IonixError,
    context: ErrorContext
  ): Promise<{ success: boolean; result?: any; error?: Error }> {
    this.logger.warn('Attempting graceful degradation', {
      error: error.message,
      executionId: context.executionId,
    });
    
    // For now, just return a degraded result
    // In a real implementation, this would provide fallback functionality
    return {
      success: true,
      result: {
        degraded: true,
        message: 'Operation completed with degraded functionality',
        originalError: error.message,
      },
    };
  }

  private calculateDelay(attempt: number): number {
    let delay: number;
    
    switch (this.retryPolicy.backoffStrategy) {
      case 'linear':
        delay = this.retryPolicy.baseDelay * attempt;
        break;
        
      case 'exponential':
        delay = this.retryPolicy.baseDelay * Math.pow(2, attempt);
        break;
        
      case 'fixed':
      default:
        delay = this.retryPolicy.baseDelay;
        break;
    }
    
    return Math.min(delay, this.retryPolicy.maxDelay);
  }

  private logError(error: IonixError, context: ErrorContext): void {
    const logContext = {
      errorCode: error.code,
      errorCategory: error.category,
      traceId: error.traceId,
      ...context,
    };
    
    switch (error.category) {
      case 'security':
        this.logger.error(`Security error: ${error.message}`, error, logContext);
        break;
        
      case 'validation':
      case 'configuration':
        this.logger.warn(`Configuration error: ${error.message}`, logContext);
        break;
        
      case 'transport':
        this.logger.warn(`Transport error: ${error.message}`, logContext);
        break;
        
      case 'execution':
      default:
        this.logger.error(`Execution error: ${error.message}`, error, logContext);
        break;
    }
  }

  private updateErrorMetrics(error: IonixError): void {
    this.metrics.increment('errors.total');
    this.metrics.increment('errors.by_category', { category: error.category });
    this.metrics.increment('errors.by_code', { code: error.code });
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

export class CircuitBreaker {
  private failures = 0;
  private lastFailureTime = 0;
  private state: 'closed' | 'open' | 'half-open' = 'closed';
  
  constructor(
    private readonly threshold: number = 5,
    private readonly timeout: number = 60000, // 1 minute
    private readonly logger: Logger,
    private readonly metrics: MetricsCollector
  ) {}

  async execute<T>(operation: () => Promise<T>, operationName: string): Promise<T> {
    if (this.state === 'open') {
      if (Date.now() - this.lastFailureTime > this.timeout) {
        this.state = 'half-open';
        this.logger.info(`Circuit breaker half-open for ${operationName}`);
      } else {
        this.metrics.increment('circuit_breaker.rejected', { operation: operationName });
        throw new ExecutionError(`Circuit breaker is open for ${operationName}`);
      }
    }

    try {
      const result = await operation();
      
      if (this.state === 'half-open') {
        this.reset();
        this.logger.info(`Circuit breaker closed for ${operationName}`);
      }
      
      return result;
      
    } catch (error) {
      this.recordFailure(operationName);
      throw error;
    }
  }

  private recordFailure(operationName: string): void {
    this.failures++;
    this.lastFailureTime = Date.now();
    
    if (this.failures >= this.threshold) {
      this.state = 'open';
      this.logger.warn(`Circuit breaker opened for ${operationName} after ${this.failures} failures`);
      this.metrics.increment('circuit_breaker.opened', { operation: operationName });
    }
  }

  private reset(): void {
    this.failures = 0;
    this.state = 'closed';
  }

  getState(): 'closed' | 'open' | 'half-open' {
    return this.state;
  }
}