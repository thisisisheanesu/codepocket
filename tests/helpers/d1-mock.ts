import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import type { Env, PlanId } from '../../src/types';
import { app } from '../../src/index';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as {
  DatabaseSync: new (location: string) => DatabaseSyncType;
};

const MIGRATION_SQL = [
  readFileSync(resolve(process.cwd(), 'migrations/0001_init.sql'), 'utf8'),
  readFileSync(resolve(process.cwd(), 'migrations/0002_google_oauth.sql'), 'utf8'),
  readFileSync(resolve(process.cwd(), 'migrations/0003_billing_and_lifecycle.sql'), 'utf8'),
].join('\n');

type BindValue = string | number | null | Uint8Array;

class SqliteD1PreparedStatement {
  private values: BindValue[] = [];

  constructor(
    private db: DatabaseSyncType,
    private query: string
  ) {}

  bind(...values: unknown[]) {
    this.values = values.map((v) => {
      if (v === undefined || v === null) return null;
      if (typeof v === 'boolean') return v ? 1 : 0;
      if (typeof v === 'number' || typeof v === 'string' || v instanceof Uint8Array) {
        return v;
      }
      return String(v);
    });
    return this;
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.query);
    const row = stmt.get(...this.values) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) {
      return (row[colName] as T) ?? null;
    }
    return { ...row } as T;
  }

  async all<T = Record<string, unknown>>(): Promise<{
    results: T[];
    success: boolean;
    meta: Record<string, unknown>;
  }> {
    const stmt = this.db.prepare(this.query);
    const rows = stmt.all(...this.values) as Array<Record<string, unknown>>;
    return {
      results: rows.map((r) => ({ ...r }) as T),
      success: true,
      meta: {},
    };
  }

  async run(): Promise<{
    success: boolean;
    meta: { changes: number; last_row_id: number };
  }> {
    const stmt = this.db.prepare(this.query);
    const res = stmt.run(...this.values);
    return {
      success: true,
      meta: {
        changes: Number(res.changes ?? 0),
        last_row_id: Number(res.lastInsertRowid ?? 0),
      },
    };
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    const stmt = this.db.prepare(this.query);
    const rows = stmt.all(...this.values) as Array<Record<string, unknown>>;
    return rows.map((r) => Object.values(r) as T);
  }
}

export function createMockD1(): D1Database {
  const db = new DatabaseSync(':memory:');
  db.exec(MIGRATION_SQL);

  const mock = {
    prepare(query: string) {
      return new SqliteD1PreparedStatement(db, query);
    },
    async exec(sql: string) {
      db.exec(sql);
      return { count: 1, duration: 1 };
    },
    async batch(statements: Array<SqliteD1PreparedStatement>) {
      const results = [];
      for (const s of statements) {
        results.push(await s.all());
      }
      return results;
    },
  };

  return mock as unknown as D1Database;
}

export function createTestEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: createMockD1(),
    APP_URL: 'https://codepocket.dev',
    APP_NAME: 'CodePocket',
    SESSION_SECRET: 'test-session-secret-64-chars-long-abcdefghijklmnopqrstuvwxyz1234',
    CRON_SECRET: 'test-cron-secret-123456',
    BILLING_PROVIDER: 'dodo',
    EMAIL_FROM: 'alerts@codepocket.dev',
    RESEND_API_KEY: 're_test_key',
    DODO_API_KEY: 'dodo_test_key',
    DODO_WEBHOOK_SECRET: 'whsec_dGVzdF9kb2RvX3NlY3JldF9rZXk=',
    DODO_PRODUCT_POCKET_MONTHLY: 'prod_pocket_mo',
    DODO_PRODUCT_POCKET_YEARLY: 'prod_pocket_yr',
    DODO_PRODUCT_TEAM_MONTHLY: 'prod_team_mo',
    DODO_PRODUCT_TEAM_YEARLY: 'prod_team_yr',
    STRIPE_SECRET_KEY: 'sk_test_123',
    STRIPE_WEBHOOK_SECRET: 'whsec_stripe_test_secret',
    STRIPE_PRICE_POCKET_MONTHLY: 'price_pocket_mo',
    STRIPE_PRICE_POCKET_YEARLY: 'price_pocket_yr',
    STRIPE_PRICE_TEAM_MONTHLY: 'price_team_mo',
    STRIPE_PRICE_TEAM_YEARLY: 'price_team_yr',
    ...overrides,
  };
}

export async function req(
  env: Env,
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  const url = path.startsWith('http') ? path : `https://codepocket.dev${path}`;
  return app.fetch(new Request(url, init), env);
}

export async function signupUser(
  env: Env,
  opts: { email?: string; password?: string; name?: string; plan?: PlanId } = {}
): Promise<{
  cookie: string;
  user: { id: string; email: string; name: string; plan: PlanId; api_key: string };
}> {
  const email = opts.email || `founder-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const password = opts.password || 'SuperSecure123!';
  const res = await req(env, '/api/auth/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, name: opts.name || 'Indie Founder' }),
  });
  if (res.status !== 201) {
    throw new Error(`Signup failed in test helper: ${res.status} ${await res.text()}`);
  }
  const setCookie = res.headers.get('set-cookie') || '';
  const cookie = setCookie.split(';')[0];
  const data = (await res.json()) as {
    user: { id: string; email: string; name: string; plan: PlanId; api_key: string };
  };

  if (opts.plan && opts.plan !== 'free') {
    await env.DB.prepare('UPDATE users SET plan = ? WHERE id = ?')
      .bind(opts.plan, data.user.id)
      .run();
    data.user.plan = opts.plan;
  }

  return { cookie, user: data.user };
}
