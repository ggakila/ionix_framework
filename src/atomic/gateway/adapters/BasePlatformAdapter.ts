/**
 * Base class for platform adapters (WhatsApp, Telegram, Slack, etc.)
 */

import { AgentRouter } from '../AgentRouter';
import { ChatHistory } from '../../context/ChatHistory';
import { BasicChatInputSchema, BasicChatOutputSchema } from '../../schema/ChatSchemas';

/**
 * Platform-agnostic message format
 */
export interface PlatformMessage {
  platform: string;
  userId: string;
  sessionId: string;
  content: string;
  timestamp?: Date;
  metadata?: Record<string, unknown>;
}

/**
 * Session data for tracking conversations
 */
export interface SessionData {
  history: ChatHistory;
  lastActivity: Date;
  metadata?: Record<string, unknown>;
}

/**
 * Base class for all platform adapters
 */
export abstract class BasePlatformAdapter {
  protected router: AgentRouter;
  protected sessions: Map<string, SessionData> = new Map();
  protected sessionTimeout: number;

  constructor(router: AgentRouter, options?: { sessionTimeout?: number }) {
    this.router = router;
    this.sessionTimeout = options?.sessionTimeout ?? 30 * 60 * 1000; // 30 minutes default
  }

  /**
   * Convert platform-specific message to agent input schema
   */
  abstract toAgentInput(message: PlatformMessage): BasicChatInputSchema;

  /**
   * Convert agent output to platform-specific format
   */
  abstract fromAgentOutput(output: BasicChatOutputSchema, message: PlatformMessage): unknown;

  /**
   * Get or create a session for a user
   */
  protected getOrCreateSession(sessionId: string): SessionData {
    let session = this.sessions.get(sessionId);
    
    if (!session) {
      session = {
        history: new ChatHistory(),
        lastActivity: new Date(),
      };
      this.sessions.set(sessionId, session);
    } else {
      session.lastActivity = new Date();
    }
    
    return session;
  }

  /**
   * Handle incoming message from platform
   */
  async handleMessage(agentId: string, message: PlatformMessage): Promise<unknown> {
    // Get or create session
    const session = this.getOrCreateSession(message.sessionId);
    
    // Convert to agent input
    const input = this.toAgentInput(message);
    
    // Add user message to history
    session.history.add({
      role: 'user',
      content: message.content,
      timestamp: message.timestamp || new Date(),
    });
    
    // Run agent through router
    const response = await this.router.handleRequest({
      agentId,
      input,
      metadata: {
        platform: message.platform,
        userId: message.userId,
        sessionId: message.sessionId,
        ...message.metadata,
      },
    });
    
    if (!response.success || !response.output) {
      throw new Error(response.error?.message || 'Agent execution failed');
    }
    
    // Add assistant response to history
    const output = response.output as BasicChatOutputSchema;
    session.history.add({
      role: 'assistant',
      content: output.chat_message,
      timestamp: new Date(),
    });
    
    // Convert to platform format
    return this.fromAgentOutput(output, message);
  }

  /**
   * Get session history
   */
  getSessionHistory(sessionId: string): ChatHistory | undefined {
    return this.sessions.get(sessionId)?.history;
  }

  /**
   * Clear session
   */
  clearSession(sessionId: string): boolean {
    return this.sessions.delete(sessionId);
  }

  /**
   * Clean up expired sessions
   */
  cleanupExpiredSessions(): number {
    const now = Date.now();
    let cleaned = 0;
    
    for (const [sessionId, session] of this.sessions) {
      if (now - session.lastActivity.getTime() > this.sessionTimeout) {
        this.sessions.delete(sessionId);
        cleaned++;
      }
    }
    
    return cleaned;
  }

  /**
   * Get active session count
   */
  getActiveSessionCount(): number {
    return this.sessions.size;
  }
}
