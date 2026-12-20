import type { Hono } from "hono";
import postgres from "postgres";

import { createDatabase, type Database, DEFAULT_DATABASE_URL } from "../src/db";
import type { AppEnv } from "../src/http";
import { runMigrations } from "../src/migrate";
import { runSeed } from "../src/seed";

export function deriveTestDatabaseUrl(): {
  adminUrl: string;
  testUrl: string;
  testDbName: string;
} {
  const explicit = process.env.TEST_DATABASE_URL;
  if (explicit && explicit.length > 0) {
    const url = new URL(explicit);
    return { adminUrl: explicit, testUrl: explicit, testDbName: url.pathname.replace(/^\//, "") };
  }
  const baseRaw = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
  const url = new URL(baseRaw);
  const baseDb = url.pathname.replace(/^\//, "");
  const testDbName = baseDb.endsWith("_test") ? baseDb : `${baseDb}_test`;
  url.pathname = `/${testDbName}`;
  const testUrl = url.toString();
  return { adminUrl: baseRaw, testUrl, testDbName };
}

export async function prepareTestDatabase(): Promise<Database> {
  const { adminUrl, testUrl, testDbName } = deriveTestDatabaseUrl();
  if (!/^[A-Za-z0-9_]+$/.test(testDbName)) {
    throw new Error(`unsafe test database name: ${testDbName}`);
  }
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  try {
    const existing = await admin<Array<{ exists: boolean }>>`
      SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = ${testDbName}) AS exists
    `;
    if (!existing[0]?.exists) {
      await admin.unsafe(`CREATE DATABASE "${testDbName}"`);
    }
  } finally {
    await admin.end();
  }
  const database = createDatabase(testUrl);
  await database.client`DROP SCHEMA IF EXISTS public CASCADE`;
  await database.client`CREATE SCHEMA public`;
  await runMigrations(database.db);
  await runSeed(database.db);
  return database;
}

export interface ApiResult<T = Record<string, unknown>> {
  status: number;
  body: T;
  headers: Headers;
}

let keyCounter = 0;

export interface RequestOptions {
  token?: string | null;
  key?: string | null;
  body?: unknown;
}

export async function api<T = Record<string, unknown>>(
  app: Hono<AppEnv>,
  method: string,
  path: string,
  options: RequestOptions = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const mutating = method !== "GET" && method !== "HEAD";
  if (mutating) {
    if (options.key === null) {
      // omit key intentionally
    } else if (options.key !== undefined) {
      headers["Idempotency-Key"] = options.key;
    } else {
      keyCounter += 1;
      headers["Idempotency-Key"] = `test-key-${keyCounter}`;
    }
  }
  const requestInit: RequestInit = {
    method,
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  };
  const response = await app.request(new Request(`http://localhost${path}`, requestInit));
  const text = await response.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }
  return {
    status: response.status,
    body: (parsed ?? {}) as T,
    headers: response.headers,
  };
}

export const ADMIN_TOKEN = "dev-console-admin-token";

process.env.CONSOLE_ADMIN_TOKEN = ADMIN_TOKEN;
