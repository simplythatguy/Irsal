import { neon } from '@neondatabase/serverless';
import { measureStage } from './performance-trace.ts';

export type QueryResult = { rows: Record<string, unknown>[]; rowCount: number };
export type Query = { text: string; values: unknown[] };
export interface SqlTransport {
  query(query: Query): Promise<QueryResult>;
  transaction(queries: Query[]): Promise<QueryResult[]>;
}

// Keep the small prepared-statement interface used by the routes. SQL itself
// is PostgreSQL; only unquoted parameter markers are numbered here.
export function parameters(source: string, count: number) {
  let index = 0;
  let quoted = '';
  let result = '';
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      result += char;
      if (char === quoted) {
        if (source[i + 1] === quoted) result += source[++i];
        else quoted = '';
      }
    } else if (char === "'" || char === '"') {
      quoted = char;
      result += char;
    } else result += char === '?' ? `$${++index}` : char;
  }
  if (index !== count || quoted) throw new Error('Invalid SQL parameters.');
  return result;
}

function result<T = Record<string, unknown>>(value: QueryResult) {
  return { results: value.rows as T[], meta: { changes: value.rowCount } };
}

class Statement {
  readonly transport: SqlTransport;
  readonly source: string;
  readonly values: unknown[];
  constructor(transport: SqlTransport, source: string, values: unknown[] = []) {
    this.transport = transport;
    this.source = source;
    this.values = values;
  }
  bind(...values: unknown[]) {
    return new Statement(this.transport, this.source, values);
  }
  query(): Query {
    return {
      text: parameters(this.source, this.values.length),
      values: this.values,
    };
  }
  async first<T = Record<string, unknown>>(): Promise<T | null> {
    return (await this.all<T>()).results[0] ?? null;
  }
  async all<T = Record<string, unknown>>() {
    return result<T>(
      await measureStage('sql', () => this.transport.query(this.query())),
    );
  }
  run() {
    return this.all();
  }
}

export class PostgresDatabase {
  readonly transport: SqlTransport;
  constructor(transport: SqlTransport) {
    this.transport = transport;
  }
  prepare(source: string) {
    return new Statement(this.transport, source);
  }
  async batch(statements: Statement[]) {
    if (statements.some((s) => s.transport !== this.transport))
      throw new Error('Cannot mix databases in a transaction.');
    return (
      await measureStage(
        'sql_transaction',
        () => this.transport.transaction(statements.map((s) => s.query())),
        statements.length,
      )
    ).map(result);
  }
}

export function connectPostgres(url: string) {
  const sql = neon(url, { fullResults: true });
  return new PostgresDatabase({
    async query({ text, values }) {
      return sql.query(text, values, {
        fetchOptions: { signal: AbortSignal.timeout(20000) },
      });
    },
    async transaction(queries) {
      return sql.transaction(
        queries.map(({ text, values }) => sql.query(text, values)),
        {
          fetchOptions: { signal: AbortSignal.timeout(30000) },
        },
      );
    },
  });
}
