import type { FamilyDto } from "@quiz-pause/shared";
import { and, eq, isNull } from "drizzle-orm";
import type { Hono } from "hono";

import type { Db } from "../db";
import { fail, validationFailed } from "../errors";
import { buildFamilyDto, loadFamilyByParent, parentDto } from "../family";
import {
  type AppEnv,
  getNow,
  headerJson,
  readIdempotencyKey,
  readJsonBody,
  requireLogoutParent,
  requireParent,
  runWithIdempotency,
} from "../http";
import { parentSessions, parents } from "../schema";
import { randomId, randomToken, sha256 } from "../util";
import { requireStringField } from "../validation";
import type { WxGateway } from "../wx";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface AuthRouteOptions {
  wx: WxGateway;
  allowDevLogin: boolean;
}

async function issueParentSession(
  db: Db,
  parentId: string,
  now: Date,
): Promise<{ token: string; expiresAt: Date; familyDto: FamilyDto | null }> {
  const token = randomToken("qps");
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db.insert(parentSessions).values({
    tokenHash: sha256(token),
    parentId,
    createdAt: now,
    expiresAt,
    revokedAt: null,
  });
  const family = await loadFamilyByParent(db, parentId, now);
  const familyDto = family ? await buildFamilyDto(db, family, now) : null;
  return { token, expiresAt, familyDto };
}

export function registerAuthRoutes(app: Hono<AppEnv>, db: Db, options: AuthRouteOptions): void {
  app.post("/api/auth/dev-login", async (c) => {
    if (!options.allowDevLogin) fail(404, "NOT_FOUND", "接口不存在");
    const now = getNow(c);
    const body = await readJsonBody(c);
    const errors: string[] = [];
    const devUserId = requireStringField(body, "devUserId", errors, { maxLength: 100 });
    let displayName: string | null = null;
    if (body.displayName !== undefined && body.displayName !== null) {
      if (typeof body.displayName !== "string" || body.displayName.trim().length === 0) {
        errors.push("displayName 必须是非空字符串");
      } else if (body.displayName.trim().length > 40) {
        errors.push("displayName 不能超过 40 个字符");
      } else {
        displayName = body.displayName.trim();
      }
    }
    if (errors.length > 0) validationFailed("请求参数校验失败", errors);
    const key = readIdempotencyKey(c, false);
    const identity = `login:${devUserId}`;
    return runWithIdempotency(c, db, { identity, key, body, required: false }, async () => {
      const existing = await db
        .select()
        .from(parents)
        .where(eq(parents.devUserId, devUserId))
        .limit(1);
      let parent = existing[0];
      if (!parent) {
        const parentId = randomId("par");
        const created = await db
          .insert(parents)
          .values({
            id: parentId,
            devUserId,
            displayName: displayName ?? "家长",
            createdAt: now,
          })
          .returning();
        parent = created[0];
      } else if (displayName && displayName !== parent.displayName) {
        const updated = await db
          .update(parents)
          .set({ displayName })
          .where(eq(parents.id, parent.id))
          .returning();
        parent = updated[0] ?? parent;
      }
      if (!parent) throw new Error("parent missing");
      const issued = await issueParentSession(db, parent.id, now);
      return {
        status: 200,
        body: {
          token: issued.token,
          tokenType: "Bearer",
          expiresAt: issued.expiresAt.toISOString(),
          parent: parentDto(parent),
          family: issued.familyDto,
        },
      };
    });
  });

  app.post("/api/auth/wx-login", async (c) => {
    const now = getNow(c);
    const body = await readJsonBody(c);
    const errors: string[] = [];
    const code = requireStringField(body, "code", errors, { maxLength: 512 });
    if (errors.length > 0) validationFailed("请求参数校验失败", errors);
    const key = readIdempotencyKey(c, false);
    const identity = `wx-login:${code}`;
    return runWithIdempotency(c, db, { identity, key, body, required: false }, async () => {
      const session = await options.wx.codeToSession(code);
      const existing = await db
        .select()
        .from(parents)
        .where(eq(parents.wxOpenid, session.openid))
        .limit(1);
      let parent = existing[0];
      if (!parent) {
        const parentId = randomId("par");
        const created = await db
          .insert(parents)
          .values({
            id: parentId,
            wxOpenid: session.openid,
            displayName: "家长",
            createdAt: now,
          })
          .returning();
        parent = created[0];
      }
      if (!parent) throw new Error("parent missing");
      const issued = await issueParentSession(db, parent.id, now);
      return {
        status: 200,
        body: {
          token: issued.token,
          tokenType: "Bearer",
          expiresAt: issued.expiresAt.toISOString(),
          parent: parentDto(parent),
          family: issued.familyDto,
        },
      };
    });
  });

  app.post("/api/auth/logout", async (c) => {
    const now = getNow(c);
    const auth = await requireLogoutParent(c, db);
    const key = readIdempotencyKey(c, false);
    return runWithIdempotency(
      c,
      db,
      { identity: auth.parent.id, key, body: {}, required: false },
      async () => {
        if (!auth.revoked) {
          await db
            .update(parentSessions)
            .set({ revokedAt: now })
            .where(
              and(eq(parentSessions.tokenHash, auth.tokenHash), isNull(parentSessions.revokedAt)),
            );
        }
        return { status: 204, body: null };
      },
    );
  });

  app.get("/api/me", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const family = await loadFamilyByParent(db, auth.parent.id, now);
    const familyDto = family ? await buildFamilyDto(db, family, now) : null;
    return headerJson(c, {
      parent: parentDto(auth.parent),
      family: familyDto,
      serverTime: now.toISOString(),
    });
  });
}
