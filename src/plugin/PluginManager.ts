import { v4 as uuidv4 } from 'uuid';
import { Logger } from '../types/tool';
import { EventEmitter } from 'events';

export interface Plugin {
  name: string;
  version: string;
  description?: string;
  dependencies?: string[];
  
  // Lifecycle hooks
  onLoad?(context: PluginContext): Promise<void>;
  onUnload?(context: PluginContext): Promise<void>;
  onEnable?(context: PluginContext): Promise<void>;
  onDisable?(context: PluginContext): Promise<void>;
}

export interface PluginContext {
  logger: Logger;
  config: Record<string, unknown>;
  registerHook: (hookName: string, handler: HookHandler) => void;
  unregisterHook: (hookName: string, handler: HookHandler) => void;
  registerMiddleware: (name: string, middleware: Middleware) => void;
  unregisterMiddleware: (name: string) => void;
  emit: (event: string, data: unknown) => void;
}

export interface PluginMetadata {
  id: string;
  name: string;
  version: string;
  description?: string;
  enabled: boolean;
  loadedAt?: Date;
  dependencies?: string[];
}

export type HookHandler = (data: unknown, context: HookContext) => Promise<unknown>;

export interface HookContext {
  pluginName: string;
  hookName: string;
  timestamp: Date;
}

export type Middleware = (
  request: unknown,
  next: () => Promise<unknown>
) => Promise<unknown>;

export class PluginManager extends EventEmitter {
  private plugins: Map<string, { plugin: Plugin; metadata: PluginMetadata }> = new Map();
  private hooks: Map<string, Set<{ pluginName: string; handler: HookHandler }>> = new Map();
  private middlewares: Map<string, { pluginName: string; middleware: Middleware }> = new Map();
  private logger: Logger;
  private configs: Map<string, Record<string, unknown>> = new Map();

  constructor(logger: Logger) {
    super();
    this.logger = logger;
  }

  async loadPlugin(plugin: Plugin, config: Record<string, unknown> = {}): Promise<void> {
    // Check if already loaded
    if (this.plugins.has(plugin.name)) {
      throw new Error(`Plugin ${plugin.name} is already loaded`);
    }

    // Check dependencies
    if (plugin.dependencies) {
      for (const dep of plugin.dependencies) {
        if (!this.plugins.has(dep)) {
          throw new Error(`Plugin ${plugin.name} requires ${dep} which is not loaded`);
        }
      }
    }

    const metadata: PluginMetadata = {
      id: uuidv4(),
      name: plugin.name,
      version: plugin.version,
      description: plugin.description,
      enabled: false,
      loadedAt: new Date(),
      dependencies: plugin.dependencies,
    };

    this.configs.set(plugin.name, config);
    this.plugins.set(plugin.name, { plugin, metadata });

    // Create plugin context
    const context = this.createContext(plugin.name);

    // Call onLoad hook
    if (plugin.onLoad) {
      await plugin.onLoad(context);
    }

    this.logger.info(`Plugin loaded: ${plugin.name}@${plugin.version}`);
    this.emit('plugin:loaded', { name: plugin.name, version: plugin.version });
  }

  async unloadPlugin(name: string): Promise<void> {
    const entry = this.plugins.get(name);
    if (!entry) {
      throw new Error(`Plugin ${name} is not loaded`);
    }

    // Check if other plugins depend on this one
    for (const [otherName, other] of this.plugins) {
      if (other.plugin.dependencies?.includes(name)) {
        throw new Error(`Cannot unload ${name}: ${otherName} depends on it`);
      }
    }

    // Disable first if enabled
    if (entry.metadata.enabled) {
      await this.disablePlugin(name);
    }

    // Create context and call onUnload
    const context = this.createContext(name);
    if (entry.plugin.onUnload) {
      await entry.plugin.onUnload(context);
    }

    // Remove all hooks registered by this plugin
    for (const [hookName, handlers] of this.hooks) {
      const filtered = new Set(
        Array.from(handlers).filter(h => h.pluginName !== name)
      );
      if (filtered.size > 0) {
        this.hooks.set(hookName, filtered);
      } else {
        this.hooks.delete(hookName);
      }
    }

    // Remove all middlewares registered by this plugin
    for (const [mwName, mw] of this.middlewares) {
      if (mw.pluginName === name) {
        this.middlewares.delete(mwName);
      }
    }

    this.plugins.delete(name);
    this.configs.delete(name);

    this.logger.info(`Plugin unloaded: ${name}`);
    this.emit('plugin:unloaded', { name });
  }

  async enablePlugin(name: string): Promise<void> {
    const entry = this.plugins.get(name);
    if (!entry) {
      throw new Error(`Plugin ${name} is not loaded`);
    }

    if (entry.metadata.enabled) {
      return;
    }

    const context = this.createContext(name);
    if (entry.plugin.onEnable) {
      await entry.plugin.onEnable(context);
    }

    entry.metadata.enabled = true;
    this.logger.info(`Plugin enabled: ${name}`);
    this.emit('plugin:enabled', { name });
  }

  async disablePlugin(name: string): Promise<void> {
    const entry = this.plugins.get(name);
    if (!entry) {
      throw new Error(`Plugin ${name} is not loaded`);
    }

    if (!entry.metadata.enabled) {
      return;
    }

    const context = this.createContext(name);
    if (entry.plugin.onDisable) {
      await entry.plugin.onDisable(context);
    }

    entry.metadata.enabled = false;
    this.logger.info(`Plugin disabled: ${name}`);
    this.emit('plugin:disabled', { name });
  }

  getPlugin(name: string): PluginMetadata | undefined {
    return this.plugins.get(name)?.metadata;
  }

  listPlugins(): PluginMetadata[] {
    return Array.from(this.plugins.values()).map(e => e.metadata);
  }

  async executeHook(hookName: string, data: unknown): Promise<unknown[]> {
    const handlers = this.hooks.get(hookName);
    if (!handlers || handlers.size === 0) {
      return [];
    }

    const results: unknown[] = [];

    for (const { pluginName, handler } of handlers) {
      const entry = this.plugins.get(pluginName);
      if (!entry?.metadata.enabled) {
        continue;
      }

      const context: HookContext = {
        pluginName,
        hookName,
        timestamp: new Date(),
      };

      try {
        const result = await handler(data, context);
        results.push(result);
      } catch (error) {
        this.logger.error(`Hook error in ${pluginName}:${hookName}`, error as Error);
      }
    }

    return results;
  }

  async executeMiddleware(request: unknown): Promise<unknown> {
    const middlewares = Array.from(this.middlewares.values())
      .filter(mw => {
        const entry = this.plugins.get(mw.pluginName);
        return entry?.metadata.enabled;
      })
      .map(mw => mw.middleware);

    if (middlewares.length === 0) {
      return request;
    }

    let index = 0;
    const next = async (): Promise<unknown> => {
      if (index >= middlewares.length) {
        return request;
      }
      const middleware = middlewares[index++];
      return middleware(request, next);
    };

    return next();
  }

  private createContext(pluginName: string): PluginContext {
    return {
      logger: this.logger,
      config: this.configs.get(pluginName) || {},
      registerHook: (hookName: string, handler: HookHandler) => {
        if (!this.hooks.has(hookName)) {
          this.hooks.set(hookName, new Set());
        }
        this.hooks.get(hookName)!.add({ pluginName, handler });
      },
      unregisterHook: (hookName: string, handler: HookHandler) => {
        const handlers = this.hooks.get(hookName);
        if (handlers) {
          for (const h of handlers) {
            if (h.pluginName === pluginName && h.handler === handler) {
              handlers.delete(h);
              break;
            }
          }
        }
      },
      registerMiddleware: (name: string, middleware: Middleware) => {
        this.middlewares.set(name, { pluginName, middleware });
      },
      unregisterMiddleware: (name: string) => {
        const mw = this.middlewares.get(name);
        if (mw?.pluginName === pluginName) {
          this.middlewares.delete(name);
        }
      },
      emit: (event: string, data: unknown) => {
        this.emit(`plugin:${pluginName}:${event}`, data);
      },
    };
  }
}

export interface ExtensionPoint<T> {
  name: string;
  description?: string;
  validate?: (extension: T) => boolean;
}

export class ExtensionRegistry {
  private extensionPoints: Map<string, ExtensionPoint<unknown>> = new Map();
  private extensions: Map<string, unknown[]> = new Map();
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  defineExtensionPoint<T>(point: ExtensionPoint<T>): void {
    this.extensionPoints.set(point.name, point as ExtensionPoint<unknown>);
    this.extensions.set(point.name, []);
    this.logger.debug(`Extension point defined: ${point.name}`);
  }

  registerExtension<T>(pointName: string, extension: T): void {
    const point = this.extensionPoints.get(pointName);
    if (!point) {
      throw new Error(`Extension point ${pointName} not found`);
    }

    if (point.validate && !point.validate(extension)) {
      throw new Error(`Extension validation failed for ${pointName}`);
    }

    this.extensions.get(pointName)!.push(extension);
    this.logger.debug(`Extension registered for ${pointName}`);
  }

  getExtensions<T>(pointName: string): T[] {
    return (this.extensions.get(pointName) || []) as T[];
  }

  listExtensionPoints(): string[] {
    return Array.from(this.extensionPoints.keys());
  }
}

export interface TransportExtension {
  name: string;
  create: (config: Record<string, unknown>) => unknown;
}

export interface ProviderExtension {
  name: string;
  type: 'llm' | 'payment' | 'credential';
  create: (config: Record<string, unknown>) => unknown;
}

export interface ExecutionEngineExtension {
  name: string;
  execute: (workflow: unknown, input: unknown) => Promise<unknown>;
}
