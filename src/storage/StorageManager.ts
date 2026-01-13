/**
 * Storage Manager
 * Handles different storage backends with a unified interface
 */

import { Logger } from '../types/tool';
import { StorageConfig } from '../types/config';

export interface StorageAdapter {
  initialize(): Promise<void>;
  shutdown(): Promise<void>;
  get<T = unknown>(key: string): Promise<T | null>;
  set<T = unknown>(key: string, value: T, ttl?: number): Promise<void>;
  delete(key: string): Promise<boolean>;
  exists(key: string): Promise<boolean>;
  keys(pattern?: string): Promise<string[]>;
  clear(): Promise<void>;
  
  // Batch operations
  mget<T = unknown>(keys: string[]): Promise<(T | null)[]>;
  mset<T = unknown>(entries: Array<[string, T]>, ttl?: number): Promise<void>;
  mdel(keys: string[]): Promise<number>;
  
  // Advanced operations
  increment(key: string, delta?: number): Promise<number>;
  expire(key: string, ttl: number): Promise<boolean>;
  ttl(key: string): Promise<number>;
}

export class StorageManager {
  private adapter: StorageAdapter;
  private config: StorageConfig;
  private logger: Logger;
  private isInitialized = false;

  constructor(config: StorageConfig, logger: Logger) {
    this.config = config;
    this.logger = logger;
    this.adapter = this.createAdapter();
  }

  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }

    try {
      await this.adapter.initialize();
      this.isInitialized = true;
      this.logger.info('Storage manager initialized', { 
        type: this.config.type,
        encryption: this.config.encryption 
      });
    } catch (error) {
      this.logger.error('Failed to initialize storage manager', error as Error);
      throw error;
    }
  }

  async shutdown(): Promise<void> {
    if (!this.isInitialized) {
      return;
    }

    try {
      await this.adapter.shutdown();
      this.isInitialized = false;
      this.logger.info('Storage manager shut down');
    } catch (error) {
      this.logger.error('Error shutting down storage manager', error as Error);
      throw error;
    }
  }

  // Delegate all operations to the adapter
  async get<T = unknown>(key: string): Promise<T | null> {
    this.ensureInitialized();
    return this.adapter.get<T>(key);
  }

  async set<T = unknown>(key: string, value: T, ttl?: number): Promise<void> {
    this.ensureInitialized();
    return this.adapter.set(key, value, ttl);
  }

  async delete(key: string): Promise<boolean> {
    this.ensureInitialized();
    return this.adapter.delete(key);
  }

  async exists(key: string): Promise<boolean> {
    this.ensureInitialized();
    return this.adapter.exists(key);
  }

  async keys(pattern?: string): Promise<string[]> {
    this.ensureInitialized();
    return this.adapter.keys(pattern);
  }

  async clear(): Promise<void> {
    this.ensureInitialized();
    return this.adapter.clear();
  }

  async mget<T = unknown>(keys: string[]): Promise<(T | null)[]> {
    this.ensureInitialized();
    return this.adapter.mget<T>(keys);
  }

  async mset<T = unknown>(entries: Array<[string, T]>, ttl?: number): Promise<void> {
    this.ensureInitialized();
    return this.adapter.mset(entries, ttl);
  }

  async mdel(keys: string[]): Promise<number> {
    this.ensureInitialized();
    return this.adapter.mdel(keys);
  }

  async increment(key: string, delta = 1): Promise<number> {
    this.ensureInitialized();
    return this.adapter.increment(key, delta);
  }

  async expire(key: string, ttl: number): Promise<boolean> {
    this.ensureInitialized();
    return this.adapter.expire(key, ttl);
  }

  async ttl(key: string): Promise<number> {
    this.ensureInitialized();
    return this.adapter.ttl(key);
  }

  private createAdapter(): StorageAdapter {
    switch (this.config.type) {
      case 'memory':
        return new MemoryStorageAdapter(this.logger);
      case 'redis':
        return new RedisStorageAdapter(this.config.config, this.logger);
      case 'postgresql':
        return new PostgreSQLStorageAdapter(this.config.config, this.logger);
      case 'mongodb':
        return new MongoDBStorageAdapter(this.config.config, this.logger);
      default:
        throw new Error(`Unsupported storage type: ${this.config.type}`);
    }
  }

  private ensureInitialized(): void {
    if (!this.isInitialized) {
      throw new Error('Storage manager not initialized');
    }
  }
}

/**
 * Memory Storage Adapter
 */
export class MemoryStorageAdapter implements StorageAdapter {
  private store = new Map<string, { value: unknown; expires?: number }>();
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  async initialize(): Promise<void> {
    this.logger.debug('Memory storage adapter initialized');
  }

  async shutdown(): Promise<void> {
    this.store.clear();
    this.logger.debug('Memory storage adapter shut down');
  }

  async get<T = unknown>(key: string): Promise<T | null> {
    const entry = this.store.get(key);
    if (!entry) return null;

    if (entry.expires && Date.now() > entry.expires) {
      this.store.delete(key);
      return null;
    }

    return entry.value as T;
  }

  async set<T = unknown>(key: string, value: T, ttl?: number): Promise<void> {
    const expires = ttl ? Date.now() + ttl * 1000 : undefined;
    this.store.set(key, { value, expires });
  }

  async delete(key: string): Promise<boolean> {
    return this.store.delete(key);
  }

  async exists(key: string): Promise<boolean> {
    const entry = this.store.get(key);
    if (!entry) return false;

    if (entry.expires && Date.now() > entry.expires) {
      this.store.delete(key);
      return false;
    }

    return true;
  }

  async keys(pattern?: string): Promise<string[]> {
    const allKeys = Array.from(this.store.keys());
    
    if (!pattern) return allKeys;

    // Simple pattern matching (supports * wildcard)
    const regex = new RegExp(pattern.replace(/\*/g, '.*'));
    return allKeys.filter(key => regex.test(key));
  }

  async clear(): Promise<void> {
    this.store.clear();
  }

  async mget<T = unknown>(keys: string[]): Promise<(T | null)[]> {
    return Promise.all(keys.map(key => this.get<T>(key)));
  }

  async mset<T = unknown>(entries: Array<[string, T]>, ttl?: number): Promise<void> {
    for (const [key, value] of entries) {
      await this.set(key, value, ttl);
    }
  }

  async mdel(keys: string[]): Promise<number> {
    let deleted = 0;
    for (const key of keys) {
      if (await this.delete(key)) {
        deleted++;
      }
    }
    return deleted;
  }

  async increment(key: string, delta = 1): Promise<number> {
    const current = await this.get<number>(key) || 0;
    const newValue = current + delta;
    await this.set(key, newValue);
    return newValue;
  }

  async expire(key: string, ttl: number): Promise<boolean> {
    const entry = this.store.get(key);
    if (!entry) return false;

    entry.expires = Date.now() + ttl * 1000;
    return true;
  }

  async ttl(key: string): Promise<number> {
    const entry = this.store.get(key);
    if (!entry || !entry.expires) return -1;

    const remaining = Math.max(0, entry.expires - Date.now());
    return Math.ceil(remaining / 1000);
  }
}

/**
 * Redis Storage Adapter (Placeholder)
 */
export class RedisStorageAdapter implements StorageAdapter {
  private config: Record<string, unknown>;
  private logger: Logger;

  constructor(config: Record<string, unknown>, logger: Logger) {
    this.config = config;
    this.logger = logger;
  }

  async initialize(): Promise<void> {
    // TODO: Initialize Redis connection
    this.logger.info('Redis storage adapter initialized', { config: this.config });
  }

  async shutdown(): Promise<void> {
    // TODO: Close Redis connection
    this.logger.info('Redis storage adapter shut down');
  }

  async get<T = unknown>(_key: string): Promise<T | null> {
    throw new Error('Redis adapter not implemented yet');
  }

  async set<T = unknown>(_key: string, _value: T, _ttl?: number): Promise<void> {
    throw new Error('Redis adapter not implemented yet');
  }

  async delete(_key: string): Promise<boolean> {
    throw new Error('Redis adapter not implemented yet');
  }

  async exists(_key: string): Promise<boolean> {
    throw new Error('Redis adapter not implemented yet');
  }

  async keys(_pattern?: string): Promise<string[]> {
    throw new Error('Redis adapter not implemented yet');
  }

  async clear(): Promise<void> {
    throw new Error('Redis adapter not implemented yet');
  }

  async mget<T = unknown>(_keys: string[]): Promise<(T | null)[]> {
    throw new Error('Redis adapter not implemented yet');
  }

  async mset<T = unknown>(_entries: Array<[string, T]>, _ttl?: number): Promise<void> {
    throw new Error('Redis adapter not implemented yet');
  }

  async mdel(_keys: string[]): Promise<number> {
    throw new Error('Redis adapter not implemented yet');
  }

  async increment(_key: string, _delta?: number): Promise<number> {
    throw new Error('Redis adapter not implemented yet');
  }

  async expire(_key: string, _ttl: number): Promise<boolean> {
    throw new Error('Redis adapter not implemented yet');
  }

  async ttl(_key: string): Promise<number> {
    throw new Error('Redis adapter not implemented yet');
  }
}

/**
 * PostgreSQL Storage Adapter (Placeholder)
 */
export class PostgreSQLStorageAdapter implements StorageAdapter {
  private config: Record<string, unknown>;
  private logger: Logger;

  constructor(config: Record<string, unknown>, logger: Logger) {
    this.config = config;
    this.logger = logger;
  }

  async initialize(): Promise<void> {
    // TODO: Initialize PostgreSQL connection
    this.logger.info('PostgreSQL storage adapter initialized', { config: this.config });
  }

  async shutdown(): Promise<void> {
    // TODO: Close PostgreSQL connection
    this.logger.info('PostgreSQL storage adapter shut down');
  }

  async get<T = unknown>(_key: string): Promise<T | null> {
    throw new Error('PostgreSQL adapter not implemented yet');
  }

  async set<T = unknown>(_key: string, _value: T, _ttl?: number): Promise<void> {
    throw new Error('PostgreSQL adapter not implemented yet');
  }

  async delete(_key: string): Promise<boolean> {
    throw new Error('PostgreSQL adapter not implemented yet');
  }

  async exists(_key: string): Promise<boolean> {
    throw new Error('PostgreSQL adapter not implemented yet');
  }

  async keys(_pattern?: string): Promise<string[]> {
    throw new Error('PostgreSQL adapter not implemented yet');
  }

  async clear(): Promise<void> {
    throw new Error('PostgreSQL adapter not implemented yet');
  }

  async mget<T = unknown>(_keys: string[]): Promise<(T | null)[]> {
    throw new Error('PostgreSQL adapter not implemented yet');
  }

  async mset<T = unknown>(_entries: Array<[string, T]>, _ttl?: number): Promise<void> {
    throw new Error('PostgreSQL adapter not implemented yet');
  }

  async mdel(_keys: string[]): Promise<number> {
    throw new Error('PostgreSQL adapter not implemented yet');
  }

  async increment(_key: string, _delta?: number): Promise<number> {
    throw new Error('PostgreSQL adapter not implemented yet');
  }

  async expire(_key: string, _ttl: number): Promise<boolean> {
    throw new Error('PostgreSQL adapter not implemented yet');
  }

  async ttl(_key: string): Promise<number> {
    throw new Error('PostgreSQL adapter not implemented yet');
  }
}

/**
 * MongoDB Storage Adapter (Placeholder)
 */
export class MongoDBStorageAdapter implements StorageAdapter {
  private config: Record<string, unknown>;
  private logger: Logger;

  constructor(config: Record<string, unknown>, logger: Logger) {
    this.config = config;
    this.logger = logger;
  }

  async initialize(): Promise<void> {
    // TODO: Initialize MongoDB connection
    this.logger.info('MongoDB storage adapter initialized', { config: this.config });
  }

  async shutdown(): Promise<void> {
    // TODO: Close MongoDB connection
    this.logger.info('MongoDB storage adapter shut down');
  }

  async get<T = unknown>(_key: string): Promise<T | null> {
    throw new Error('MongoDB adapter not implemented yet');
  }

  async set<T = unknown>(_key: string, _value: T, _ttl?: number): Promise<void> {
    throw new Error('MongoDB adapter not implemented yet');
  }

  async delete(_key: string): Promise<boolean> {
    throw new Error('MongoDB adapter not implemented yet');
  }

  async exists(_key: string): Promise<boolean> {
    throw new Error('MongoDB adapter not implemented yet');
  }

  async keys(_pattern?: string): Promise<string[]> {
    throw new Error('MongoDB adapter not implemented yet');
  }

  async clear(): Promise<void> {
    throw new Error('MongoDB adapter not implemented yet');
  }

  async mget<T = unknown>(_keys: string[]): Promise<(T | null)[]> {
    throw new Error('MongoDB adapter not implemented yet');
  }

  async mset<T = unknown>(_entries: Array<[string, T]>, _ttl?: number): Promise<void> {
    throw new Error('MongoDB adapter not implemented yet');
  }

  async mdel(_keys: string[]): Promise<number> {
    throw new Error('MongoDB adapter not implemented yet');
  }

  async increment(_key: string, _delta?: number): Promise<number> {
    throw new Error('MongoDB adapter not implemented yet');
  }

  async expire(_key: string, _ttl: number): Promise<boolean> {
    throw new Error('MongoDB adapter not implemented yet');
  }

  async ttl(_key: string): Promise<number> {
    throw new Error('MongoDB adapter not implemented yet');
  }
}