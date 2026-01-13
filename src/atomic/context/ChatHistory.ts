/**
 * Chat message interface for conversation history
 */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  timestamp?: Date;
  metadata?: Record<string, unknown>;
  toolCallId?: string;
  name?: string;
}

/**
 * Options for ChatHistory configuration
 */
export interface ChatHistoryOptions {
  /** Maximum number of messages to retain */
  maxMessages?: number;
  /** Whether to include timestamps automatically */
  autoTimestamp?: boolean;
}

/**
 * Manages conversation history for atomic agents.
 * Provides automatic message management, serialization, and history limits.
 * 
 * @example
 * ```typescript
 * const history = new ChatHistory({ maxMessages: 100 });
 * 
 * history.add({ role: 'user', content: 'Hello!' });
 * history.add({ role: 'assistant', content: 'Hi there!' });
 * 
 * const messages = history.getMessages();
 * ```
 */
export class ChatHistory {
  private messages: ChatMessage[] = [];
  private readonly maxMessages?: number;
  private readonly autoTimestamp: boolean;

  constructor(options: ChatHistoryOptions = {}) {
    this.maxMessages = options.maxMessages;
    this.autoTimestamp = options.autoTimestamp ?? true;
  }

  /**
   * Add a message to the history
   */
  add(message: ChatMessage): void {
    const messageWithTimestamp: ChatMessage = {
      ...message,
      timestamp: message.timestamp ?? (this.autoTimestamp ? new Date() : undefined),
    };

    this.messages.push(messageWithTimestamp);

    // Trim if exceeds max
    if (this.maxMessages && this.messages.length > this.maxMessages) {
      // Keep system messages at the start
      const systemMessages = this.messages.filter(m => m.role === 'system');
      const nonSystemMessages = this.messages.filter(m => m.role !== 'system');
      
      // Calculate how many non-system messages to keep
      const keepCount = this.maxMessages - systemMessages.length;
      const trimmedNonSystem = nonSystemMessages.slice(-keepCount);
      
      this.messages = [...systemMessages, ...trimmedNonSystem];
    }
  }

  /**
   * Add multiple messages at once
   */
  addMany(messages: ChatMessage[]): void {
    for (const message of messages) {
      this.add(message);
    }
  }

  /**
   * Get all messages in the history
   */
  getMessages(): ChatMessage[] {
    return [...this.messages];
  }

  /**
   * Get messages by role
   */
  getMessagesByRole(role: ChatMessage['role']): ChatMessage[] {
    return this.messages.filter(m => m.role === role);
  }

  /**
   * Get the last N messages
   */
  getLastMessages(count: number): ChatMessage[] {
    return this.messages.slice(-count);
  }

  /**
   * Get the last message
   */
  getLastMessage(): ChatMessage | undefined {
    return this.messages[this.messages.length - 1];
  }

  /**
   * Get the last user message
   */
  getLastUserMessage(): ChatMessage | undefined {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      if (this.messages[i].role === 'user') {
        return this.messages[i];
      }
    }
    return undefined;
  }

  /**
   * Get the last assistant message
   */
  getLastAssistantMessage(): ChatMessage | undefined {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      if (this.messages[i].role === 'assistant') {
        return this.messages[i];
      }
    }
    return undefined;
  }

  /**
   * Clear all messages
   */
  clear(): void {
    this.messages = [];
  }

  /**
   * Clear all messages except system messages
   */
  clearExceptSystem(): void {
    this.messages = this.messages.filter(m => m.role === 'system');
  }

  /**
   * Get the number of messages
   */
  get length(): number {
    return this.messages.length;
  }

  /**
   * Check if history is empty
   */
  get isEmpty(): boolean {
    return this.messages.length === 0;
  }

  /**
   * Serialize to JSON
   */
  toJSON(): ChatMessage[] {
    return this.messages.map(msg => ({
      ...msg,
      timestamp: msg.timestamp?.toISOString() as any,
    }));
  }

  /**
   * Create ChatHistory from JSON data
   */
  static fromJSON(data: any[], options: ChatHistoryOptions = {}): ChatHistory {
    const history = new ChatHistory(options);
    
    for (const msg of data) {
      history.messages.push({
        ...msg,
        timestamp: msg.timestamp ? new Date(msg.timestamp) : undefined,
      });
    }
    
    return history;
  }

  /**
   * Clone the history
   */
  clone(): ChatHistory {
    const cloned = new ChatHistory({
      maxMessages: this.maxMessages,
      autoTimestamp: this.autoTimestamp,
    });
    cloned.messages = this.messages.map(m => ({ ...m }));
    return cloned;
  }

  /**
   * Get a summary of the history for debugging
   */
  getSummary(): { total: number; byRole: Record<string, number> } {
    const byRole: Record<string, number> = {};
    
    for (const msg of this.messages) {
      byRole[msg.role] = (byRole[msg.role] || 0) + 1;
    }
    
    return {
      total: this.messages.length,
      byRole,
    };
  }
}
