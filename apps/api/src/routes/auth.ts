import type { Hono } from "hono";
import type { Db } from "../db";
import { validationFailed } from "../errors";
import { buildFamilyDto, loadFamilyByParent, type ParentRow, parentDto } from "../family";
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
import { randomId, randomToken, sha256 } from "../util";
import { requireStringField } from "../validation";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function registerAuthRoutes(app: Hono<AppEnv>, sql: Db): void {
  app.post("/api/auth/dev-login", async (c) => {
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
    return runWithIdempotency(c, sql, { identity, key, body, required: false }, async () => {
      let parent = (
        await sql<ParentRow[]>`SELECT * FROM parents WHERE dev_user_id = ${devUserId}`
      )[0];
      if (!parent) {
        const parentId = randomId("par");
        const created = await sql<ParentRow[]>`
            INSERT INTO parents (id, dev_user_id, display_name, created_at)
            VALUES (${parentId}, ${devUserId}, ${displayName ?? "家长"}, ${now})
            RETURNING *
          `;
        parent = created[0];
      } else if (displayName && displayName !== parent.display_name) {
        const updated = await sql<ParentRow[]>`
            UPDATE parents SET display_name = ${displayName} WHERE id = ${parent.id} RETURNING *
          `;
        parent = updated[0] ?? parent;
      }
      if (!parent) throw new Error("parent missing");
      const token = randomToken("qps");
      const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
      await sql`
          INSERT INTO parent_sessions (token_hash, parent_id, created_at, expires_at, revoked_at)
          VALUES (${sha256(token)}, ${parent.id}, ${now}, ${expiresAt}, null)
        `;
      const family = await loadFamilyByParent(sql, parent.id, now);
      const familyDto = family ? await buildFamilyDto(sql, family, now) : null;
      return {
        status: 200,
        body: {
          token,
          tokenType: "Bearer",
          expiresAt: expiresAt.toISOString(),
          parent: parentDto(parent),
          family: familyDto,
        },
      };
    });
  });

  app.post("/api/auth/logout", async (c) => {
    const now = getNow(c);
    const auth = await requireLogoutParent(c, sql);
    const key = readIdempotencyKey(c, false);
    return runWithIdempotency(
      c,
      sql,
      { identity: auth.parent.id, key, body: {}, required: false },
      async () => {
        if (!auth.revoked) {
          await sql`
            UPDATE parent_sessions SET revoked_at = ${now}
            WHERE token_hash = ${auth.tokenHash} AND revoked_at IS NULL
          `;
        }
        return { status: 204, body: null };
      },
    );
  });

  app.get("/api/me", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
    const family = await loadFamilyByParent(sql, auth.parent.id, now);
    const familyDto = family ? await buildFamilyDto(sql, family, now) : null;
    return headerJson(c, {
      parent: parentDto(auth.parent),
      family: familyDto,
      serverTime: now.toISOString(),
    });
  });
}
