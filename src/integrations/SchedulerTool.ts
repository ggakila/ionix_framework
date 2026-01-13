import { v4 as uuidv4 } from 'uuid';
import { EventEmitter } from 'events';
import { ToolSpec, ToolResult, Logger } from '../types/tool';

export interface ScheduleConfig {
  id: string;
  name: string;
  cron: string;
  timezone?: string;
  enabled: boolean;
  data?: Record<string, unknown>;
  lastRun?: Date;
  nextRun?: Date;
}

export interface PollingConfig {
  id: string;
  name: string;
  interval: number; // milliseconds
  enabled: boolean;
  data?: Record<string, unknown>;
  lastPoll?: Date;
}

export interface ScheduleEvent {
  scheduleId: string;
  name: string;
  timestamp: Date;
  data?: Record<string, unknown>;
}

export const schedulerToolSpec: ToolSpec = {
  name: 'scheduler',
  version: '1.0.0',
  description: 'Schedule tasks using cron expressions or intervals',
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['create', 'delete', 'enable', 'disable', 'list', 'next'],
        description: 'Scheduler action',
      },
      type: {
        type: 'string',
        enum: ['cron', 'interval'],
        description: 'Schedule type',
      },
      name: { type: 'string', description: 'Schedule name' },
      cron: { type: 'string', description: 'Cron expression' },
      interval: { type: 'number', description: 'Interval in milliseconds' },
      timezone: { type: 'string', description: 'Timezone for cron' },
      data: { type: 'object', description: 'Data to pass to scheduled task' },
      scheduleId: { type: 'string', description: 'Schedule ID (for delete/enable/disable)' },
    },
    required: ['action'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      success: { type: 'boolean' },
      scheduleId: { type: 'string' },
      schedules: { type: 'array' },
      nextRun: { type: 'string' },
    },
  },
};

export class CronParser {

  static getNextRun(cron: string, from: Date = new Date()): Date {
    const parts = cron.trim().split(/\s+/);
    if (parts.length !== 5) {
      throw new Error('Invalid cron expression. Expected: minute hour day month weekday');
    }

    const [minute, hour, day, month, weekday] = parts;
    const next = new Date(from);
    next.setSeconds(0);
    next.setMilliseconds(0);

    // Simple implementation - find next matching time
    for (let i = 0; i < 366 * 24 * 60; i++) {
      next.setMinutes(next.getMinutes() + 1);

      if (this.matches(next.getMinutes(), minute) &&
          this.matches(next.getHours(), hour) &&
          this.matches(next.getDate(), day) &&
          this.matches(next.getMonth() + 1, month) &&
          this.matches(next.getDay(), weekday)) {
        return next;
      }
    }

    throw new Error('Could not find next run time');
  }

  private static matches(value: number, field: string): boolean {
    if (field === '*') return true;

    // Handle lists (1,2,3)
    if (field.includes(',')) {
      return field.split(',').some(f => this.matches(value, f.trim()));
    }

    // Handle ranges (1-5)
    if (field.includes('-')) {
      const [start, end] = field.split('-').map(Number);
      return value >= start && value <= end;
    }

    // Handle steps (*/5)
    if (field.includes('/')) {
      const [base, step] = field.split('/');
      const stepNum = parseInt(step, 10);
      if (base === '*') {
        return value % stepNum === 0;
      }
      const baseNum = parseInt(base, 10);
      return value >= baseNum && (value - baseNum) % stepNum === 0;
    }

    // Direct match
    return value === parseInt(field, 10);
  }

  static validate(cron: string): { valid: boolean; error?: string } {
    try {
      this.getNextRun(cron);
      return { valid: true };
    } catch (error) {
      return { valid: false, error: (error as Error).message };
    }
  }
}

export class SchedulerManager extends EventEmitter {
  private schedules: Map<string, ScheduleConfig> = new Map();
  private pollers: Map<string, PollingConfig> = new Map();
  private timers: Map<string, NodeJS.Timeout> = new Map();
  private logger: Logger;
  private running = false;

  constructor(logger: Logger) {
    super();
    this.logger = logger;
  }

  start(): void {
    if (this.running) return;
    this.running = true;

    // Start all enabled schedules
    for (const schedule of this.schedules.values()) {
      if (schedule.enabled) {
        this.startSchedule(schedule);
      }
    }

    // Start all enabled pollers
    for (const poller of this.pollers.values()) {
      if (poller.enabled) {
        this.startPoller(poller);
      }
    }

    this.logger.info('Scheduler started');
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;

    // Clear all timers (both setTimeout and setInterval)
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
      clearInterval(timer);
    }
    this.timers.clear();

    this.logger.info('Scheduler stopped');
  }

  createSchedule(config: Omit<ScheduleConfig, 'id' | 'nextRun'>): string {
    const id = uuidv4();
    const nextRun = CronParser.getNextRun(config.cron);

    const schedule: ScheduleConfig = {
      ...config,
      id,
      nextRun,
    };

    this.schedules.set(id, schedule);
    this.logger.info(`Schedule created: ${config.name}`, { scheduleId: id, cron: config.cron });

    if (this.running && config.enabled) {
      this.startSchedule(schedule);
    }

    return id;
  }

  createPoller(config: Omit<PollingConfig, 'id'>): string {
    const id = uuidv4();

    const poller: PollingConfig = {
      ...config,
      id,
    };

    this.pollers.set(id, poller);
    this.logger.info(`Poller created: ${config.name}`, { pollerId: id, interval: config.interval });

    if (this.running && config.enabled) {
      this.startPoller(poller);
    }

    return id;
  }

  delete(id: string): boolean {
    // Stop timer if running
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }

    const deletedSchedule = this.schedules.delete(id);
    const deletedPoller = this.pollers.delete(id);

    if (deletedSchedule || deletedPoller) {
      this.logger.info(`Schedule/Poller deleted`, { id });
      return true;
    }

    return false;
  }

  enable(id: string): boolean {
    const schedule = this.schedules.get(id);
    if (schedule) {
      schedule.enabled = true;
      if (this.running) {
        this.startSchedule(schedule);
      }
      return true;
    }

    const poller = this.pollers.get(id);
    if (poller) {
      poller.enabled = true;
      if (this.running) {
        this.startPoller(poller);
      }
      return true;
    }

    return false;
  }

  disable(id: string): boolean {
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }

    const schedule = this.schedules.get(id);
    if (schedule) {
      schedule.enabled = false;
      return true;
    }

    const poller = this.pollers.get(id);
    if (poller) {
      poller.enabled = false;
      return true;
    }

    return false;
  }

  list(): { schedules: ScheduleConfig[]; pollers: PollingConfig[] } {
    return {
      schedules: Array.from(this.schedules.values()),
      pollers: Array.from(this.pollers.values()),
    };
  }

  getNextRun(id: string): Date | null {
    const schedule = this.schedules.get(id);
    return schedule?.nextRun || null;
  }

  private startSchedule(schedule: ScheduleConfig): void {
    if (!schedule.nextRun) {
      schedule.nextRun = CronParser.getNextRun(schedule.cron);
    }

    const delay = schedule.nextRun.getTime() - Date.now();

    if (delay <= 0) {
      // Already past, calculate next
      schedule.nextRun = CronParser.getNextRun(schedule.cron);
      this.startSchedule(schedule);
      return;
    }

    const timer = setTimeout(() => {
      this.executeSchedule(schedule);
    }, delay);

    this.timers.set(schedule.id, timer);
  }

  private executeSchedule(schedule: ScheduleConfig): void {
    schedule.lastRun = new Date();

    const event: ScheduleEvent = {
      scheduleId: schedule.id,
      name: schedule.name,
      timestamp: schedule.lastRun,
      data: schedule.data,
    };

    this.emit('schedule', event);
    this.emit(`schedule:${schedule.id}`, event);

    this.logger.debug(`Schedule executed: ${schedule.name}`, { scheduleId: schedule.id });

    // Schedule next run
    if (schedule.enabled && this.running) {
      schedule.nextRun = CronParser.getNextRun(schedule.cron);
      this.startSchedule(schedule);
    }
  }

  private startPoller(poller: PollingConfig): void {
    const timer = setInterval(() => {
      this.executePoller(poller);
    }, poller.interval);

    this.timers.set(poller.id, timer);
  }

  private executePoller(poller: PollingConfig): void {
    poller.lastPoll = new Date();

    const event: ScheduleEvent = {
      scheduleId: poller.id,
      name: poller.name,
      timestamp: poller.lastPoll,
      data: poller.data,
    };

    this.emit('poll', event);
    this.emit(`poll:${poller.id}`, event);

    this.logger.debug(`Poller executed: ${poller.name}`, { pollerId: poller.id });
  }
}

export class SchedulerTool {
  private manager: SchedulerManager;
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
    this.manager = new SchedulerManager(logger);
  }

  getManager(): SchedulerManager {
    return this.manager;
  }

  async execute(input: {
    action: 'create' | 'delete' | 'enable' | 'disable' | 'list' | 'next';
    type?: 'cron' | 'interval';
    name?: string;
    cron?: string;
    interval?: number;
    timezone?: string;
    data?: Record<string, unknown>;
    scheduleId?: string;
  }): Promise<ToolResult> {
    try {
      switch (input.action) {
        case 'create': {
          if (input.type === 'cron') {
            if (!input.cron || !input.name) {
              return { success: false, error: 'Name and cron expression required' };
            }

            const validation = CronParser.validate(input.cron);
            if (!validation.valid) {
              return { success: false, error: `Invalid cron: ${validation.error}` };
            }

            const id = this.manager.createSchedule({
              name: input.name,
              cron: input.cron,
              timezone: input.timezone,
              enabled: true,
              data: input.data,
            });

            return {
              success: true,
              data: {
                scheduleId: id,
                nextRun: this.manager.getNextRun(id)?.toISOString(),
              },
            };
          } else if (input.type === 'interval') {
            if (!input.interval || !input.name) {
              return { success: false, error: 'Name and interval required' };
            }

            const id = this.manager.createPoller({
              name: input.name,
              interval: input.interval,
              enabled: true,
              data: input.data,
            });

            return {
              success: true,
              data: { scheduleId: id },
            };
          }

          return { success: false, error: 'Type must be cron or interval' };
        }

        case 'delete': {
          if (!input.scheduleId) {
            return { success: false, error: 'Schedule ID required' };
          }

          const deleted = this.manager.delete(input.scheduleId);
          return {
            success: deleted,
            error: deleted ? undefined : 'Schedule not found',
          };
        }

        case 'enable': {
          if (!input.scheduleId) {
            return { success: false, error: 'Schedule ID required' };
          }

          const enabled = this.manager.enable(input.scheduleId);
          return {
            success: enabled,
            error: enabled ? undefined : 'Schedule not found',
          };
        }

        case 'disable': {
          if (!input.scheduleId) {
            return { success: false, error: 'Schedule ID required' };
          }

          const disabled = this.manager.disable(input.scheduleId);
          return {
            success: disabled,
            error: disabled ? undefined : 'Schedule not found',
          };
        }

        case 'list': {
          const list = this.manager.list();
          return {
            success: true,
            data: list,
          };
        }

        case 'next': {
          if (!input.scheduleId) {
            return { success: false, error: 'Schedule ID required' };
          }

          const nextRun = this.manager.getNextRun(input.scheduleId);
          return {
            success: !!nextRun,
            data: { nextRun: nextRun?.toISOString() },
            error: nextRun ? undefined : 'Schedule not found',
          };
        }

        default:
          return { success: false, error: `Unknown action: ${input.action}` };
      }
    } catch (error) {
      this.logger.error('Scheduler error', error as Error);
      return {
        success: false,
        error: (error as Error).message,
      };
    }
  }
}
