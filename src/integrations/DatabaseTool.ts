import { ToolSpec, ToolResult, Logger } from '../types/tool';

export interface DatabaseConfig {
  type: 'postgres' | 'mysql' | 'sqlite' | 'mongodb' | 'redis';
  host?: string;
  port?: number;
  database?: string;
  username?: string;
  password?: string;
  connectionString?: string;
}

export interface QueryResult {
  rows: Record<string, unknown>[];
  rowCount: number;
  fields?: string[];
}

export const sqlDatabaseToolSpec: ToolSpec = {
  name: 'sql-database',
  version: '1.0.0',
  description: 'Execute SQL queries on PostgreSQL, MySQL, or SQLite databases',
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['query', 'execute', 'insert', 'update', 'delete', 'transaction'],
        description: 'Database action',
      },
      sql: { type: 'string', description: 'SQL query or statement' },
      params: { type: 'array', description: 'Query parameters' },
      table: { type: 'string', description: 'Table name for CRUD operations' },
      data: { type: 'object', description: 'Data for insert/update' },
      where: { type: 'object', description: 'WHERE conditions' },
      statements: { type: 'array', description: 'Array of statements for transaction' },
    },
    required: ['action'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      success: { type: 'boolean' },
      rows: { type: 'array' },
      rowCount: { type: 'number' },
      lastInsertId: { type: 'number' },
    },
  },
};

export class SQLDatabaseTool {
  private config: DatabaseConfig;
  private logger: Logger;
  private tables: Map<string, Record<string, unknown>[]> = new Map();
  private autoIncrementCounters: Map<string, number> = new Map();

  constructor(config: DatabaseConfig, logger: Logger) {
    this.config = config;
    this.logger = logger;
  }

  async execute(input: {
    action: 'query' | 'execute' | 'insert' | 'update' | 'delete' | 'transaction';
    sql?: string;
    params?: unknown[];
    table?: string;
    data?: Record<string, unknown>;
    where?: Record<string, unknown>;
    statements?: Array<{ sql: string; params?: unknown[] }>;
  }): Promise<ToolResult> {
    try {
      switch (input.action) {
        case 'query':
          return this.executeQuery(input.sql!, input.params);
        case 'execute':
          return this.executeStatement(input.sql!, input.params);
        case 'insert':
          return this.insertRecord(input.table!, input.data!);
        case 'update':
          return this.updateRecords(input.table!, input.data!, input.where);
        case 'delete':
          return this.deleteRecords(input.table!, input.where);
        case 'transaction':
          return this.executeTransaction(input.statements!);
        default:
          return { success: false, error: `Unknown action: ${input.action}` };
      }
    } catch (error) {
      this.logger.error('SQL Database error', error as Error);
      return { success: false, error: (error as Error).message };
    }
  }


  private async executeQuery(sql: string, params?: unknown[]): Promise<ToolResult> {
    if (!sql) {
      return { success: false, error: 'SQL query is required' };
    }

    // Simple SELECT parser for in-memory implementation
    const selectMatch = sql.match(/SELECT\s+(.+?)\s+FROM\s+(\w+)(?:\s+WHERE\s+(.+))?/i);
    
    if (selectMatch) {
      const [, columns, tableName, whereClause] = selectMatch;
      const table = this.tables.get(tableName.toLowerCase());
      
      if (!table) {
        return {
          success: true,
          data: { rows: [], rowCount: 0, fields: [] },
        };
      }

      let rows = [...table];
      
      // Apply WHERE clause if present
      if (whereClause && params && params.length > 0) {
        rows = this.applyWhereClause(rows, whereClause, params);
      }

      // Select columns
      const selectedColumns = columns.trim() === '*' 
        ? Object.keys(rows[0] || {})
        : columns.split(',').map(c => c.trim());

      const result = rows.map(row => {
        const selected: Record<string, unknown> = {};
        for (const col of selectedColumns) {
          if (col in row) {
            selected[col] = row[col];
          }
        }
        return selected;
      });

      return {
        success: true,
        data: {
          rows: result,
          rowCount: result.length,
          fields: selectedColumns,
        },
      };
    }

    return { success: false, error: 'Unsupported SQL query' };
  }

  private async executeStatement(sql: string, params?: unknown[]): Promise<ToolResult> {
    if (!sql) {
      return { success: false, error: 'SQL statement is required' };
    }

    // CREATE TABLE
    const createMatch = sql.match(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/i);
    if (createMatch) {
      const tableName = createMatch[1].toLowerCase();
      if (!this.tables.has(tableName)) {
        this.tables.set(tableName, []);
        this.autoIncrementCounters.set(tableName, 1);
      }
      return { success: true, data: { message: `Table ${tableName} created` } };
    }

    // DROP TABLE
    const dropMatch = sql.match(/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(\w+)/i);
    if (dropMatch) {
      const tableName = dropMatch[1].toLowerCase();
      this.tables.delete(tableName);
      this.autoIncrementCounters.delete(tableName);
      return { success: true, data: { message: `Table ${tableName} dropped` } };
    }

    // INSERT
    const insertMatch = sql.match(/INSERT\s+INTO\s+(\w+)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i);
    if (insertMatch) {
      const [, tableName, columnsStr, valuesStr] = insertMatch;
      const columns = columnsStr.split(',').map(c => c.trim());
      const values = this.parseValues(valuesStr, params);
      
      const data: Record<string, unknown> = {};
      columns.forEach((col, i) => {
        data[col] = values[i];
      });
      
      return this.insertRecord(tableName, data);
    }

    return { success: false, error: 'Unsupported SQL statement' };
  }

  private async insertRecord(table: string, data: Record<string, unknown>): Promise<ToolResult> {
    if (!table || !data) {
      return { success: false, error: 'Table and data are required' };
    }

    const tableName = table.toLowerCase();
    
    if (!this.tables.has(tableName)) {
      this.tables.set(tableName, []);
      this.autoIncrementCounters.set(tableName, 1);
    }

    const tableData = this.tables.get(tableName)!;
    const counter = this.autoIncrementCounters.get(tableName)!;
    
    const record = {
      id: data.id ?? counter,
      ...data,
    };
    
    tableData.push(record);
    this.autoIncrementCounters.set(tableName, counter + 1);

    this.logger.info('Record inserted', { table: tableName, id: record.id });

    return {
      success: true,
      data: {
        lastInsertId: record.id,
        rowCount: 1,
      },
    };
  }

  private async updateRecords(
    table: string,
    data: Record<string, unknown>,
    where?: Record<string, unknown>
  ): Promise<ToolResult> {
    if (!table || !data) {
      return { success: false, error: 'Table and data are required' };
    }

    const tableName = table.toLowerCase();
    const tableData = this.tables.get(tableName);
    
    if (!tableData) {
      return { success: false, error: `Table ${table} not found` };
    }

    let updatedCount = 0;
    
    for (const row of tableData) {
      if (this.matchesWhere(row, where)) {
        Object.assign(row, data);
        updatedCount++;
      }
    }

    this.logger.info('Records updated', { table: tableName, count: updatedCount });

    return {
      success: true,
      data: { rowCount: updatedCount },
    };
  }

  private async deleteRecords(table: string, where?: Record<string, unknown>): Promise<ToolResult> {
    if (!table) {
      return { success: false, error: 'Table is required' };
    }

    const tableName = table.toLowerCase();
    const tableData = this.tables.get(tableName);
    
    if (!tableData) {
      return { success: false, error: `Table ${table} not found` };
    }

    const initialCount = tableData.length;
    const remaining = tableData.filter(row => !this.matchesWhere(row, where));
    this.tables.set(tableName, remaining);
    
    const deletedCount = initialCount - remaining.length;

    this.logger.info('Records deleted', { table: tableName, count: deletedCount });

    return {
      success: true,
      data: { rowCount: deletedCount },
    };
  }

  private async executeTransaction(
    statements: Array<{ sql: string; params?: unknown[] }>
  ): Promise<ToolResult> {
    if (!statements || statements.length === 0) {
      return { success: false, error: 'Statements are required for transaction' };
    }

    // Create snapshot for rollback
    const snapshot = new Map(
      Array.from(this.tables.entries()).map(([k, v]) => [k, [...v.map(r => ({ ...r }))]])
    );

    const results: ToolResult[] = [];

    try {
      for (const stmt of statements) {
        const result = await this.executeStatement(stmt.sql, stmt.params);
        if (!result.success) {
          throw new Error(result.error || 'Statement failed');
        }
        results.push(result);
      }

      this.logger.info('Transaction committed', { statementCount: statements.length });

      return {
        success: true,
        data: {
          committed: true,
          statementCount: statements.length,
          results,
        },
      };
    } catch (error) {
      // Rollback
      this.tables = snapshot;
      
      this.logger.warn('Transaction rolled back', { error: (error as Error).message });

      return {
        success: false,
        error: `Transaction failed: ${(error as Error).message}`,
        data: { rolledBack: true },
      };
    }
  }

  private matchesWhere(row: Record<string, unknown>, where?: Record<string, unknown>): boolean {
    if (!where) return true;
    
    for (const [key, value] of Object.entries(where)) {
      if (row[key] !== value) return false;
    }
    return true;
  }

  private applyWhereClause(
    rows: Record<string, unknown>[],
    whereClause: string,
    params: unknown[]
  ): Record<string, unknown>[] {
    // Simple WHERE clause parser (column = $1)
    const conditions = whereClause.split(/\s+AND\s+/i);
    
    return rows.filter(row => {
      for (const condition of conditions) {
        const match = condition.match(/(\w+)\s*=\s*\$(\d+)/);
        if (match) {
          const [, column, paramIndex] = match;
          const paramValue = params[parseInt(paramIndex, 10) - 1];
          if (row[column] !== paramValue) return false;
        }
      }
      return true;
    });
  }

  private parseValues(valuesStr: string, params?: unknown[]): unknown[] {
    const values: unknown[] = [];
    const parts = valuesStr.split(',').map(v => v.trim());
    
    for (const part of parts) {
      if (part.startsWith('$') && params) {
        const index = parseInt(part.slice(1), 10) - 1;
        values.push(params[index]);
      } else if (part.startsWith("'") && part.endsWith("'")) {
        values.push(part.slice(1, -1));
      } else if (!isNaN(Number(part))) {
        values.push(Number(part));
      } else {
        values.push(part);
      }
    }
    
    return values;
  }

  // Test helpers
  getTables(): Map<string, Record<string, unknown>[]> {
    return new Map(this.tables);
  }

  clearTables(): void {
    this.tables.clear();
    this.autoIncrementCounters.clear();
  }
}

export const mongoDBToolSpec: ToolSpec = {
  name: 'mongodb',
  version: '1.0.0',
  description: 'Interact with MongoDB databases',
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['find', 'findOne', 'insertOne', 'insertMany', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany', 'aggregate'],
        description: 'MongoDB action',
      },
      collection: { type: 'string', description: 'Collection name' },
      filter: { type: 'object', description: 'Query filter' },
      document: { type: 'object', description: 'Document to insert' },
      documents: { type: 'array', description: 'Documents to insert' },
      update: { type: 'object', description: 'Update operations' },
      pipeline: { type: 'array', description: 'Aggregation pipeline' },
      options: { type: 'object', description: 'Query options (sort, limit, skip)' },
    },
    required: ['action', 'collection'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      success: { type: 'boolean' },
      documents: { type: 'array' },
      insertedId: { type: 'string' },
      insertedIds: { type: 'array' },
      modifiedCount: { type: 'number' },
      deletedCount: { type: 'number' },
    },
  },
};

export class MongoDBTool {
  private config: DatabaseConfig;
  private logger: Logger;
  private collections: Map<string, Record<string, unknown>[]> = new Map();
  private idCounter = 1;

  constructor(config: DatabaseConfig, logger: Logger) {
    this.config = { ...config, type: 'mongodb' };
    this.logger = logger;
  }

  async execute(input: {
    action: 'find' | 'findOne' | 'insertOne' | 'insertMany' | 'updateOne' | 'updateMany' | 'deleteOne' | 'deleteMany' | 'aggregate';
    collection: string;
    filter?: Record<string, unknown>;
    document?: Record<string, unknown>;
    documents?: Record<string, unknown>[];
    update?: Record<string, unknown>;
    pipeline?: Record<string, unknown>[];
    options?: { sort?: Record<string, number>; limit?: number; skip?: number };
  }): Promise<ToolResult> {
    try {
      switch (input.action) {
        case 'find':
          return this.find(input.collection, input.filter, input.options);
        case 'findOne':
          return this.findOne(input.collection, input.filter);
        case 'insertOne':
          return this.insertOne(input.collection, input.document!);
        case 'insertMany':
          return this.insertMany(input.collection, input.documents!);
        case 'updateOne':
          return this.updateOne(input.collection, input.filter!, input.update!);
        case 'updateMany':
          return this.updateMany(input.collection, input.filter!, input.update!);
        case 'deleteOne':
          return this.deleteOne(input.collection, input.filter!);
        case 'deleteMany':
          return this.deleteMany(input.collection, input.filter!);
        case 'aggregate':
          return this.aggregate(input.collection, input.pipeline!);
        default:
          return { success: false, error: `Unknown action: ${input.action}` };
      }
    } catch (error) {
      this.logger.error('MongoDB error', error as Error);
      return { success: false, error: (error as Error).message };
    }
  }

  private async find(
    collection: string,
    filter?: Record<string, unknown>,
    options?: { sort?: Record<string, number>; limit?: number; skip?: number }
  ): Promise<ToolResult> {
    const coll = this.getCollection(collection);
    let docs = this.applyFilter(coll, filter);

    if (options?.sort) {
      docs = this.applySort(docs, options.sort);
    }
    if (options?.skip) {
      docs = docs.slice(options.skip);
    }
    if (options?.limit) {
      docs = docs.slice(0, options.limit);
    }

    return {
      success: true,
      data: { documents: docs },
    };
  }

  private async findOne(collection: string, filter?: Record<string, unknown>): Promise<ToolResult> {
    const coll = this.getCollection(collection);
    const docs = this.applyFilter(coll, filter);

    return {
      success: true,
      data: { document: docs[0] || null },
    };
  }

  private async insertOne(collection: string, document: Record<string, unknown>): Promise<ToolResult> {
    if (!document) {
      return { success: false, error: 'Document is required' };
    }

    const coll = this.getCollection(collection);
    const _id = document._id || `${this.idCounter++}`;
    const doc = { _id, ...document };
    coll.push(doc);

    this.logger.info('Document inserted', { collection, _id });

    return {
      success: true,
      data: { insertedId: _id, acknowledged: true },
    };
  }

  private async insertMany(collection: string, documents: Record<string, unknown>[]): Promise<ToolResult> {
    if (!documents || documents.length === 0) {
      return { success: false, error: 'Documents are required' };
    }

    const coll = this.getCollection(collection);
    const insertedIds: string[] = [];

    for (const document of documents) {
      const _id = document._id || `${this.idCounter++}`;
      coll.push({ _id, ...document });
      insertedIds.push(_id as string);
    }

    this.logger.info('Documents inserted', { collection, count: insertedIds.length });

    return {
      success: true,
      data: { insertedIds, insertedCount: insertedIds.length, acknowledged: true },
    };
  }

  private async updateOne(
    collection: string,
    filter: Record<string, unknown>,
    update: Record<string, unknown>
  ): Promise<ToolResult> {
    const coll = this.getCollection(collection);
    const docs = this.applyFilter(coll, filter);

    if (docs.length > 0) {
      this.applyUpdate(docs[0], update);
      this.logger.info('Document updated', { collection });
      return {
        success: true,
        data: { matchedCount: 1, modifiedCount: 1, acknowledged: true },
      };
    }

    return {
      success: true,
      data: { matchedCount: 0, modifiedCount: 0, acknowledged: true },
    };
  }

  private async updateMany(
    collection: string,
    filter: Record<string, unknown>,
    update: Record<string, unknown>
  ): Promise<ToolResult> {
    const coll = this.getCollection(collection);
    const docs = this.applyFilter(coll, filter);

    for (const doc of docs) {
      this.applyUpdate(doc, update);
    }

    this.logger.info('Documents updated', { collection, count: docs.length });

    return {
      success: true,
      data: { matchedCount: docs.length, modifiedCount: docs.length, acknowledged: true },
    };
  }

  private async deleteOne(collection: string, filter: Record<string, unknown>): Promise<ToolResult> {
    const coll = this.getCollection(collection);
    const index = coll.findIndex(doc => this.matchesFilter(doc, filter));

    if (index >= 0) {
      coll.splice(index, 1);
      this.logger.info('Document deleted', { collection });
      return {
        success: true,
        data: { deletedCount: 1, acknowledged: true },
      };
    }

    return {
      success: true,
      data: { deletedCount: 0, acknowledged: true },
    };
  }

  private async deleteMany(collection: string, filter: Record<string, unknown>): Promise<ToolResult> {
    const coll = this.getCollection(collection);
    const initialCount = coll.length;
    const remaining = coll.filter(doc => !this.matchesFilter(doc, filter));
    this.collections.set(collection, remaining);
    const deletedCount = initialCount - remaining.length;

    this.logger.info('Documents deleted', { collection, count: deletedCount });

    return {
      success: true,
      data: { deletedCount, acknowledged: true },
    };
  }

  private async aggregate(collection: string, pipeline: Record<string, unknown>[]): Promise<ToolResult> {
    let docs = [...this.getCollection(collection)];

    for (const stage of pipeline) {
      if ('$match' in stage) {
        docs = this.applyFilter(docs, stage.$match as Record<string, unknown>);
      } else if ('$sort' in stage) {
        docs = this.applySort(docs, stage.$sort as Record<string, number>);
      } else if ('$limit' in stage) {
        docs = docs.slice(0, stage.$limit as number);
      } else if ('$skip' in stage) {
        docs = docs.slice(stage.$skip as number);
      } else if ('$project' in stage) {
        const projection = stage.$project as Record<string, number | boolean>;
        docs = docs.map(doc => {
          const projected: Record<string, unknown> = {};
          for (const [key, include] of Object.entries(projection)) {
            if (include && key in doc) {
              projected[key] = doc[key];
            }
          }
          return projected;
        });
      }
    }

    return {
      success: true,
      data: { documents: docs },
    };
  }

  private getCollection(name: string): Record<string, unknown>[] {
    if (!this.collections.has(name)) {
      this.collections.set(name, []);
    }
    return this.collections.get(name)!;
  }

  private applyFilter(docs: Record<string, unknown>[], filter?: Record<string, unknown>): Record<string, unknown>[] {
    if (!filter || Object.keys(filter).length === 0) return [...docs];
    return docs.filter(doc => this.matchesFilter(doc, filter));
  }

  private matchesFilter(doc: Record<string, unknown>, filter: Record<string, unknown>): boolean {
    for (const [key, value] of Object.entries(filter)) {
      if (typeof value === 'object' && value !== null) {
        // Handle operators like $gt, $lt, $in, etc.
        for (const [op, opValue] of Object.entries(value as Record<string, unknown>)) {
          switch (op) {
            case '$gt': if (!(doc[key] as number > (opValue as number))) return false; break;
            case '$gte': if (!(doc[key] as number >= (opValue as number))) return false; break;
            case '$lt': if (!(doc[key] as number < (opValue as number))) return false; break;
            case '$lte': if (!(doc[key] as number <= (opValue as number))) return false; break;
            case '$ne': if (doc[key] === opValue) return false; break;
            case '$in': if (!(opValue as unknown[]).includes(doc[key])) return false; break;
            case '$nin': if ((opValue as unknown[]).includes(doc[key])) return false; break;
          }
        }
      } else if (doc[key] !== value) {
        return false;
      }
    }
    return true;
  }

  private applySort(docs: Record<string, unknown>[], sort: Record<string, number>): Record<string, unknown>[] {
    return [...docs].sort((a, b) => {
      for (const [key, direction] of Object.entries(sort)) {
        const aVal = a[key];
        const bVal = b[key];
        if ((aVal as any) < (bVal as any)) return -direction;
        if ((aVal as any) > (bVal as any)) return direction;
      }
      return 0;
    });
  }

  private applyUpdate(doc: Record<string, unknown>, update: Record<string, unknown>): void {
    if ('$set' in update) {
      Object.assign(doc, update.$set);
    }
    if ('$unset' in update) {
      for (const key of Object.keys(update.$unset as Record<string, unknown>)) {
        delete doc[key];
      }
    }
    if ('$inc' in update) {
      for (const [key, value] of Object.entries(update.$inc as Record<string, number>)) {
        doc[key] = ((doc[key] as number) || 0) + value;
      }
    }
  }

  // Test helpers
  getCollections(): Map<string, Record<string, unknown>[]> {
    return new Map(this.collections);
  }

  clearCollections(): void {
    this.collections.clear();
    this.idCounter = 1;
  }
}

export const redisToolSpec: ToolSpec = {
  name: 'redis',
  version: '1.0.0',
  description: 'Interact with Redis key-value store',
  inputSchema: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['get', 'set', 'del', 'exists', 'keys', 'expire', 'ttl', 'incr', 'decr', 'hget', 'hset', 'hgetall', 'lpush', 'rpush', 'lpop', 'rpop', 'lrange'],
        description: 'Redis command',
      },
      key: { type: 'string', description: 'Key name' },
      value: { type: 'string', description: 'Value to set' },
      field: { type: 'string', description: 'Hash field name' },
      fields: { type: 'object', description: 'Hash fields to set' },
      seconds: { type: 'number', description: 'TTL in seconds' },
      pattern: { type: 'string', description: 'Key pattern for KEYS command' },
      start: { type: 'number', description: 'Start index for LRANGE' },
      stop: { type: 'number', description: 'Stop index for LRANGE' },
    },
    required: ['action'],
  },
  outputSchema: {
    type: 'object',
    properties: {
      success: { type: 'boolean' },
      value: { type: 'string' },
      values: { type: 'array' },
      count: { type: 'number' },
    },
  },
};

export class RedisTool {
  private config: DatabaseConfig;
  private logger: Logger;
  private store: Map<string, { value: unknown; type: string; expireAt?: number }> = new Map();

  constructor(config: DatabaseConfig, logger: Logger) {
    this.config = { ...config, type: 'redis' };
    this.logger = logger;
  }

  async execute(input: {
    action: string;
    key?: string;
    value?: unknown;
    field?: string;
    fields?: Record<string, unknown>;
    seconds?: number;
    pattern?: string;
    start?: number;
    stop?: number;
  }): Promise<ToolResult> {
    try {
      // Clean up expired keys
      this.cleanupExpired();

      switch (input.action) {
        case 'get': return this.get(input.key!);
        case 'set': return this.set(input.key!, input.value!, input.seconds);
        case 'del': return this.del(input.key!);
        case 'exists': return this.exists(input.key!);
        case 'keys': return this.keys(input.pattern || '*');
        case 'expire': return this.expire(input.key!, input.seconds!);
        case 'ttl': return this.ttl(input.key!);
        case 'incr': return this.incr(input.key!);
        case 'decr': return this.decr(input.key!);
        case 'hget': return this.hget(input.key!, input.field!);
        case 'hset': return this.hset(input.key!, input.fields || { [input.field!]: input.value });
        case 'hgetall': return this.hgetall(input.key!);
        case 'lpush': return this.lpush(input.key!, input.value!);
        case 'rpush': return this.rpush(input.key!, input.value!);
        case 'lpop': return this.lpop(input.key!);
        case 'rpop': return this.rpop(input.key!);
        case 'lrange': return this.lrange(input.key!, input.start || 0, input.stop || -1);
        default:
          return { success: false, error: `Unknown action: ${input.action}` };
      }
    } catch (error) {
      this.logger.error('Redis error', error as Error);
      return { success: false, error: (error as Error).message };
    }
  }

  private async get(key: string): Promise<ToolResult> {
    if (!key) return { success: false, error: 'Key is required' };
    
    const entry = this.store.get(key);
    if (!entry || entry.type !== 'string') {
      return { success: true, data: { value: null } };
    }
    
    return { success: true, data: { value: entry.value } };
  }

  private async set(key: string, value: unknown, seconds?: number): Promise<ToolResult> {
    if (!key) return { success: false, error: 'Key is required' };
    
    const entry: { value: unknown; type: string; expireAt?: number } = {
      value,
      type: 'string',
    };
    
    if (seconds) {
      entry.expireAt = Date.now() + seconds * 1000;
    }
    
    this.store.set(key, entry);
    return { success: true, data: { ok: true } };
  }

  private async del(key: string): Promise<ToolResult> {
    if (!key) return { success: false, error: 'Key is required' };
    
    const deleted = this.store.delete(key) ? 1 : 0;
    return { success: true, data: { count: deleted } };
  }

  private async exists(key: string): Promise<ToolResult> {
    if (!key) return { success: false, error: 'Key is required' };
    
    return { success: true, data: { exists: this.store.has(key) ? 1 : 0 } };
  }

  private async keys(pattern: string): Promise<ToolResult> {
    const regex = new RegExp('^' + pattern.replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
    const matchingKeys = Array.from(this.store.keys()).filter(k => regex.test(k));
    
    return { success: true, data: { keys: matchingKeys } };
  }

  private async expire(key: string, seconds: number): Promise<ToolResult> {
    if (!key) return { success: false, error: 'Key is required' };
    
    const entry = this.store.get(key);
    if (!entry) {
      return { success: true, data: { set: 0 } };
    }
    
    entry.expireAt = Date.now() + seconds * 1000;
    return { success: true, data: { set: 1 } };
  }

  private async ttl(key: string): Promise<ToolResult> {
    if (!key) return { success: false, error: 'Key is required' };
    
    const entry = this.store.get(key);
    if (!entry) {
      return { success: true, data: { ttl: -2 } };
    }
    
    if (!entry.expireAt) {
      return { success: true, data: { ttl: -1 } };
    }
    
    const ttl = Math.ceil((entry.expireAt - Date.now()) / 1000);
    return { success: true, data: { ttl: Math.max(0, ttl) } };
  }

  private async incr(key: string): Promise<ToolResult> {
    if (!key) return { success: false, error: 'Key is required' };
    
    const entry = this.store.get(key);
    const currentValue = entry?.type === 'string' ? parseInt(entry.value as string, 10) || 0 : 0;
    const newValue = currentValue + 1;
    
    this.store.set(key, { value: newValue.toString(), type: 'string', expireAt: entry?.expireAt });
    return { success: true, data: { value: newValue } };
  }

  private async decr(key: string): Promise<ToolResult> {
    if (!key) return { success: false, error: 'Key is required' };
    
    const entry = this.store.get(key);
    const currentValue = entry?.type === 'string' ? parseInt(entry.value as string, 10) || 0 : 0;
    const newValue = currentValue - 1;
    
    this.store.set(key, { value: newValue.toString(), type: 'string', expireAt: entry?.expireAt });
    return { success: true, data: { value: newValue } };
  }

  private async hget(key: string, field: string): Promise<ToolResult> {
    if (!key || !field) return { success: false, error: 'Key and field are required' };
    
    const entry = this.store.get(key);
    if (!entry || entry.type !== 'hash') {
      return { success: true, data: { value: null } };
    }
    
    const hash = entry.value as Record<string, unknown>;
    return { success: true, data: { value: hash[field] ?? null } };
  }

  private async hset(key: string, fields: Record<string, unknown>): Promise<ToolResult> {
    if (!key || !fields) return { success: false, error: 'Key and fields are required' };
    
    let entry = this.store.get(key);
    if (!entry || entry.type !== 'hash') {
      entry = { value: {}, type: 'hash' };
      this.store.set(key, entry);
    }
    
    const hash = entry.value as Record<string, unknown>;
    let added = 0;
    
    for (const [field, value] of Object.entries(fields)) {
      if (!(field in hash)) added++;
      hash[field] = value;
    }
    
    return { success: true, data: { added } };
  }

  private async hgetall(key: string): Promise<ToolResult> {
    if (!key) return { success: false, error: 'Key is required' };
    
    const entry = this.store.get(key);
    if (!entry || entry.type !== 'hash') {
      return { success: true, data: { value: {} } };
    }
    
    return { success: true, data: { value: entry.value } };
  }

  private async lpush(key: string, value: unknown): Promise<ToolResult> {
    if (!key) return { success: false, error: 'Key is required' };
    
    let entry = this.store.get(key);
    if (!entry || entry.type !== 'list') {
      entry = { value: [], type: 'list' };
      this.store.set(key, entry);
    }
    
    const list = entry.value as unknown[];
    list.unshift(value);
    
    return { success: true, data: { length: list.length } };
  }

  private async rpush(key: string, value: unknown): Promise<ToolResult> {
    if (!key) return { success: false, error: 'Key is required' };
    
    let entry = this.store.get(key);
    if (!entry || entry.type !== 'list') {
      entry = { value: [], type: 'list' };
      this.store.set(key, entry);
    }
    
    const list = entry.value as unknown[];
    list.push(value);
    
    return { success: true, data: { length: list.length } };
  }

  private async lpop(key: string): Promise<ToolResult> {
    if (!key) return { success: false, error: 'Key is required' };
    
    const entry = this.store.get(key);
    if (!entry || entry.type !== 'list') {
      return { success: true, data: { value: null } };
    }
    
    const list = entry.value as unknown[];
    const value = list.shift();
    
    return { success: true, data: { value: value ?? null } };
  }

  private async rpop(key: string): Promise<ToolResult> {
    if (!key) return { success: false, error: 'Key is required' };
    
    const entry = this.store.get(key);
    if (!entry || entry.type !== 'list') {
      return { success: true, data: { value: null } };
    }
    
    const list = entry.value as unknown[];
    const value = list.pop();
    
    return { success: true, data: { value: value ?? null } };
  }

  private async lrange(key: string, start: number, stop: number): Promise<ToolResult> {
    if (!key) return { success: false, error: 'Key is required' };
    
    const entry = this.store.get(key);
    if (!entry || entry.type !== 'list') {
      return { success: true, data: { values: [] } };
    }
    
    const list = entry.value as unknown[];
    const end = stop < 0 ? list.length + stop + 1 : stop + 1;
    const values = list.slice(start, end);
    
    return { success: true, data: { values } };
  }

  private cleanupExpired(): void {
    const now = Date.now();
    for (const [key, entry] of this.store.entries()) {
      if (entry.expireAt && entry.expireAt <= now) {
        this.store.delete(key);
      }
    }
  }

  // Test helpers
  getStore(): Map<string, { value: unknown; type: string; expireAt?: number }> {
    return new Map(this.store);
  }

  clearStore(): void {
    this.store.clear();
  }
}
