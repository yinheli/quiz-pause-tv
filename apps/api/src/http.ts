import { and, eq } from "drizzle-orm";
import type { Context } from "hono";

import { getDatabaseUrl, type Queryable } from "./db";
import { type ApiError, fail } from "./errors";
import type { DeviceRow, ParentRow } from "./family";
import { devices, idempotencyKeys, parentSessions, parents } from "./schema";
import { canonicalJson, isRecord, safeEqual, sha256 } from "./util";

export interface AppEnv {
  Variables: {
    nowMs: number;
    requestId: string;
  };
}

export type AppContext = Context<AppEnv>;

export function getNow(c: AppContext): Date {
  const ms = c.get("nowMs");
  return new Date(typeof ms === "number" ? ms : Date.now());
}

export function getRequestId(c: AppContext): string {
  const id = c.get("requestId");
  return typeof id === "string" ? id : "req_unknown";
}

export function headerJson(c: AppContext, data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Server-Time": getNow(c).toISOString(),
      "X-Request-Id": getRequestId(c),
    },
  });
}

export function headerEmpty(c: AppContext, status = 204): Response {
  return new Response(null, {
    status,
    headers: {
      "X-Server-Time": getNow(c).toISOString(),
      "X-Request-Id": getRequestId(c),
    },
  });
}

export function errorResponse(c: AppContext, error: ApiError): Response {
  const body: Record<string, unknown> = {
    error: {
      code: error.code,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
      requestId: getRequestId(c),
    },
    ...(error.extra ?? {}),
  };
  return headerJson(c, body, error.status);
}

export async function readJsonBody(
  c: AppContext,
  options: { allowEmpty?: boolean } = {},
): Promise<Record<string, unknown>> {
  const text = await c.req.text();
  if (text.trim().length === 0) {
    if (options.allowEmpty) return {};
    fail(400, "BAD_REQUEST", "请求体不能为空");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    fail(400, "BAD_REQUEST", "请求体不是有效的 JSON");
  }
  if (!isRecord(parsed)) {
    fail(400, "BAD_REQUEST", "请求体必须是 JSON 对象");
  }
  return parsed;
}

function bearerToken(c: AppContext): string | null {
  const header = c.req.header("Authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;
  const token = match[1]?.trim() ?? "";
  return token.length > 0 ? token : null;
}

export interface ParentAuth {
  parent: ParentRow;
  tokenHash: string;
}

async function loadParentSession(
  db: Queryable,
  tokenHash: string,
): Promise<{
  parent: ParentRow;
  sessionRevokedAt: Date | null;
  sessionExpiresAt: Date;
} | null> {
  const rows = await db
    .select({
      parent: parents,
      sessionRevokedAt: parentSessions.revokedAt,
      sessionExpiresAt: parentSessions.expiresAt,
    })
    .from(parentSessions)
    .innerJoin(parents, eq(parents.id, parentSessions.parentId))
    .where(eq(parentSessions.tokenHash, tokenHash))
    .limit(1);
  return rows[0] ?? null;
}

export async function requireParent(c: AppContext, db: Queryable): Promise<ParentAuth> {
  const token = bearerToken(c);
  if (!token) fail(401, "UNAUTHORIZED", "请先登录");
  const tokenHash = sha256(token);
  const row = await loadParentSession(db, tokenHash);
  const now = getNow(c);
  if (!row || row.sessionRevokedAt !== null || row.sessionExpiresAt.getTime() <= now.getTime()) {
    fail(401, "UNAUTHORIZED", "登录已过期，请重新登录");
  }
  return { parent: row.parent, tokenHash };
}

export async function requireLogoutParent(
  c: AppContext,
  db: Queryable,
): Promise<{ parent: ParentRow; tokenHash: string; revoked: boolean }> {
  const token = bearerToken(c);
  if (!token) fail(401, "UNAUTHORIZED", "请先登录");
  const tokenHash = sha256(token);
  const row = await loadParentSession(db, tokenHash);
  if (!row) fail(401, "UNAUTHORIZED", "登录已过期，请重新登录");
  return {
    parent: row.parent,
    tokenHash,
    revoked: row.sessionRevokedAt !== null,
  };
}

export async function requireDevice(c: AppContext, db: Queryable, now: Date): Promise<DeviceRow> {
  const token = bearerToken(c);
  if (!token) fail(401, "UNAUTHORIZED", "缺少设备凭证");
  const tokenHash = sha256(token);
  const rows = await db.select().from(devices).where(eq(devices.tokenHash, tokenHash)).limit(1);
  const device = rows[0];
  if (!device) fail(401, "UNAUTHORIZED", "设备凭证无效");
  if (device.unboundAt !== null) fail(401, "DEVICE_UNBOUND", "电视已解绑，请重新绑定");
  const updated = await db
    .update(devices)
    .set({ lastSeenAt: now })
    .where(eq(devices.id, device.id))
    .returning();
  return updated[0] ?? device;
}

function isLocalDatabase(): boolean {
  try {
    const host = new URL(getDatabaseUrl()).hostname;
    return host === "127.0.0.1" || host === "localhost" || host === "::1";
  } catch {
    return false;
  }
}

function adminToken(): string | null {
  const configured = process.env.CONSOLE_ADMIN_TOKEN;
  if (configured && configured.length > 0) return configured;
  if ((process.env.NODE_ENV ?? "development") !== "production" || isLocalDatabase()) {
    return "dev-console-admin-token";
  }
  return null;
}

export function requireAdmin(c: AppContext): void {
  const token = bearerToken(c);
  const expected = adminToken();
  if (!token || !expected || !safeEqual(token, expected)) {
    fail(401, "ADMIN_UNAUTHORIZED", "管理员凭证无效");
  }
}

export function readIdempotencyKey(c: AppContext, required: boolean): string | null {
  const value = c.req.header("Idempotency-Key");
  if (value && value.trim().length > 0) return value.trim();
  if (required) fail(400, "BAD_REQUEST", "缺少 Idempotency-Key 请求头");
  return null;
}

export interface HandlerResult {
  status: number;
  body: unknown;
}

export async function runWithIdempotency(
  c: AppContext,
  db: Queryable,
  options: {
    identity: string;
    key: string | null;
    body: unknown;
    required: boolean;
  },
  handler: () => Promise<HandlerResult>,
): Promise<Response> {
  const key = options.key ?? readIdempotencyKey(c, options.required);
  if (!key) {
    const result = await handler();
    return respondResult(c, result);
  }
  const now = getNow(c);
  const method = c.req.method.toUpperCase();
  const path = c.req.path;
  const hash = sha256(`${method} ${path} ${canonicalJson(options.body ?? {})}`);
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const keyCondition = and(
    eq(idempotencyKeys.identity, options.identity),
    eq(idempotencyKeys.method, method),
    eq(idempotencyKeys.path, path),
    eq(idempotencyKeys.key, key),
  );

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const inserted = await db
      .insert(idempotencyKeys)
      .values({
        identity: options.identity,
        method,
        path,
        key,
        requestHash: hash,
        createdAt: now,
        expiresAt,
      })
      .onConflictDoNothing({
        target: [
          idempotencyKeys.identity,
          idempotencyKeys.method,
          idempotencyKeys.path,
          idempotencyKeys.key,
        ],
      })
      .returning({ key: idempotencyKeys.key });
    if (inserted.length > 0) {
      try {
        const result = await handler();
        await db
          .update(idempotencyKeys)
          .set({
            statusCode: result.status,
            responseBody: result.body ?? null,
          })
          .where(keyCondition);
        return respondResult(c, result);
      } catch (error) {
        await db.delete(idempotencyKeys).where(keyCondition);
        throw error;
      }
    }

    const existing = await db
      .select({
        requestHash: idempotencyKeys.requestHash,
        statusCode: idempotencyKeys.statusCode,
        responseBody: idempotencyKeys.responseBody,
        expiresAt: idempotencyKeys.expiresAt,
      })
      .from(idempotencyKeys)
      .where(keyCondition)
      .limit(1);
    const record = existing[0];
    if (!record) continue;
    if (record.expiresAt.getTime() <= now.getTime()) {
      await db.delete(idempotencyKeys).where(keyCondition);
      continue;
    }
    if (record.statusCode === null) {
      fail(409, "CONFLICT", "相同幂等键的请求正在处理中，请稍后重试");
    }
    if (record.requestHash !== hash) {
      fail(409, "IDEMPOTENCY_CONFLICT", "相同幂等键的请求内容不一致");
    }
    return respondResult(c, {
      status: record.statusCode,
      body: record.responseBody,
    });
  }
  fail(409, "CONFLICT", "相同幂等键的请求正在处理中，请稍后重试");
}

function respondResult(c: AppContext, result: HandlerResult): Response {
  if (result.status === 204 || result.body === null || result.body === undefined) {
    return headerEmpty(c, result.status);
  }
  return headerJson(c, result.body, result.status);
}
