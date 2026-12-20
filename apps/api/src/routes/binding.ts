import type { Hono } from "hono";
import type { Db, Queryable } from "../db";
import { fail, validationFailed } from "../errors";
import {
  buildConfigSnapshot,
  buildDeviceSummary,
  buildFamilyDto,
  type DeviceRow,
  type FamilyRow,
  loadActiveDevices,
  loadFamilyById,
  loadFamilyByParent,
} from "../family";
import {
  type AppEnv,
  getNow,
  headerJson,
  readIdempotencyKey,
  readJsonBody,
  requireParent,
  runWithIdempotency,
} from "../http";
import { toDate, toIso } from "../time";
import {
  isNonEmptyString,
  randomId,
  randomPairCode,
  randomToken,
  safeEqual,
  sha256,
} from "../util";

const TICKET_TTL_MS = 10 * 60 * 1000;
const BOUND_RETRIEVAL_WINDOW_MS = 24 * 60 * 60 * 1000;

interface TicketRow {
  id: string;
  installation_id: string;
  device_name: string;
  model: string | null;
  android_version: string | null;
  app_version: string | null;
  pair_code: string;
  qr_payload: string;
  poll_token_hash: string;
  expires_at: Date | string;
  created_at: Date | string;
  claimed_at: Date | string | null;
  device_id: string | null;
  family_id: string | null;
  device_token: string | null;
  invalidated_at: Date | string | null;
}

interface TicketDetails {
  installationId: string;
  deviceName: string;
  model: string | null;
  androidVersion: string | null;
  appVersion: string | null;
}

function pollTokenFromHeader(c: {
  req: { header: (name: string) => string | undefined };
}): string | null {
  const header = c.req.header("Authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() ?? null;
}

async function generateUniquePairCode(db: Queryable, now: Date): Promise<string> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const code = randomPairCode();
    const rows = await db<Array<{ id: string }>>`
      SELECT id FROM binding_tickets
      WHERE pair_code = ${code}
        AND claimed_at IS NULL
        AND invalidated_at IS NULL
        AND expires_at > ${now}
      LIMIT 1
    `;
    if (rows.length === 0) return code;
  }
  return randomPairCode();
}

function ticketResponseBody(row: TicketRow, pollToken: string) {
  return {
    ticketId: row.id,
    pairCode: row.pair_code,
    qrPayload: row.qr_payload,
    pollToken,
    expiresAt: toIso(row.expires_at),
    ttlSeconds: Math.round(
      (toDate(row.expires_at).getTime() - toDate(row.created_at).getTime()) / 1000,
    ),
  };
}

async function issueTicket(
  db: Queryable,
  details: TicketDetails,
  now: Date,
): Promise<{ row: TicketRow; pollToken: string }> {
  const ticketId = randomId("tkt");
  const pairCode = await generateUniquePairCode(db, now);
  const pollToken = randomToken("qpb");
  const expiresAt = new Date(now.getTime() + TICKET_TTL_MS);
  const qrPayload = `quizpause://bind?ticketId=${ticketId}&pairCode=${pairCode}`;
  const inserted = await db<TicketRow[]>`
    INSERT INTO binding_tickets
      (id, installation_id, device_name, model, android_version, app_version,
       pair_code, qr_payload, poll_token_hash, expires_at, created_at)
    VALUES
      (${ticketId}, ${details.installationId}, ${details.deviceName}, ${details.model},
       ${details.androidVersion}, ${details.appVersion}, ${pairCode}, ${qrPayload},
       ${sha256(pollToken)}, ${expiresAt}, ${now})
    RETURNING *
  `;
  const row = inserted[0];
  if (!row) throw new Error("ticket insert failed");
  return { row, pollToken };
}

function parseQrPayload(payload: string): { ticketId: string; pairCode: string } | null {
  try {
    const url = new URL(payload);
    if (url.protocol !== "quizpause:" || url.hostname !== "bind") return null;
    const ticketId = url.searchParams.get("ticketId");
    const pairCode = url.searchParams.get("pairCode");
    if (!ticketId || !pairCode) return null;
    return { ticketId, pairCode };
  } catch {
    return null;
  }
}

async function loadTicketForPoll(
  c: { req: { param: (name: string) => string; header: (name: string) => string | undefined } },
  sql: Db,
): Promise<{ ticket: TicketRow } | null> {
  const token = pollTokenFromHeader(c);
  if (!token) fail(401, "UNAUTHORIZED", "缺少轮询凭证");
  const rows = await sql<TicketRow[]>`
    SELECT * FROM binding_tickets WHERE id = ${c.req.param("ticketId")}
  `;
  const ticket = rows[0];
  if (!ticket || ticket.invalidated_at !== null) {
    fail(404, "NOT_FOUND", "绑定票据不存在");
  }
  if (!safeEqual(sha256(token), ticket.poll_token_hash)) {
    fail(404, "NOT_FOUND", "绑定票据不存在");
  }
  return { ticket };
}

export function registerBindingRoutes(app: Hono<AppEnv>, sql: Db): void {
  app.post("/api/tv/binding-tickets", async (c) => {
    const now = getNow(c);
    const body = await readJsonBody(c);
    const errors: string[] = [];
    const installationId =
      typeof body.installationId === "string" && body.installationId.trim().length > 0
        ? body.installationId.trim()
        : "";
    if (installationId.length === 0) errors.push("installationId 必须是非空字符串");
    const deviceName =
      typeof body.deviceName === "string" && body.deviceName.trim().length > 0
        ? body.deviceName.trim()
        : "";
    if (deviceName.length === 0) errors.push("deviceName 必须是非空字符串");
    const parseOptional = (field: string): string | null => {
      const value = body[field];
      if (value === undefined || value === null) return null;
      if (typeof value !== "string") {
        errors.push(`${field} 必须是字符串`);
        return null;
      }
      return value.trim().length > 0 ? value.trim() : null;
    };
    const model = parseOptional("model");
    const androidVersion = parseOptional("androidVersion");
    const appVersion = parseOptional("appVersion");
    if (errors.length > 0) validationFailed("请求参数校验失败", errors);
    const key = readIdempotencyKey(c, false);
    return runWithIdempotency(
      c,
      sql,
      { identity: `tv-binding:${installationId}`, key, body, required: false },
      async () => {
        const issued = await issueTicket(
          sql,
          { installationId, deviceName, model, androidVersion, appVersion },
          now,
        );
        return { status: 201, body: ticketResponseBody(issued.row, issued.pollToken) };
      },
    );
  });

  app.get("/api/tv/binding-tickets/:ticketId", async (c) => {
    const now = getNow(c);
    const loaded = await loadTicketForPoll(c, sql);
    if (!loaded) fail(404, "NOT_FOUND", "绑定票据不存在");
    const ticket = loaded.ticket;
    if (ticket.claimed_at !== null) {
      const claimedAt = toDate(ticket.claimed_at);
      if (now.getTime() > claimedAt.getTime() + BOUND_RETRIEVAL_WINDOW_MS) {
        fail(410, "BINDING_TICKET_EXPIRED", "绑定票据已过期，请重新生成");
      }
      if (!ticket.device_id || !ticket.family_id || !ticket.device_token) {
        fail(410, "BINDING_TICKET_EXPIRED", "绑定票据已失效，请重新生成");
      }
      const deviceRows = await sql<DeviceRow[]>`
        SELECT * FROM devices WHERE id = ${ticket.device_id}
      `;
      const device = deviceRows[0];
      if (!device) fail(410, "BINDING_TICKET_EXPIRED", "绑定票据已失效，请重新生成");
      const family = await loadFamilyById(sql, ticket.family_id, now);
      if (!family) fail(410, "BINDING_TICKET_EXPIRED", "绑定票据已失效，请重新生成");
      const config = await buildConfigSnapshot(sql, family, device, now);
      return headerJson(c, {
        status: "bound",
        deviceId: device.id,
        deviceToken: ticket.device_token,
        familyId: family.id,
        boundAt: toIso(claimedAt),
        serverTime: now.toISOString(),
        config,
      });
    }
    if (toDate(ticket.expires_at).getTime() <= now.getTime()) {
      fail(410, "BINDING_TICKET_EXPIRED", "绑定票据已过期，请重新生成");
    }
    return headerJson(c, {
      status: "pending",
      expiresAt: toIso(ticket.expires_at),
      serverTime: now.toISOString(),
    });
  });

  app.post("/api/tv/binding-tickets/:ticketId/refresh", async (c) => {
    const now = getNow(c);
    const loaded = await loadTicketForPoll(c, sql);
    if (!loaded) fail(404, "NOT_FOUND", "绑定票据不存在");
    const old = loaded.ticket;
    if (old.claimed_at !== null) {
      fail(409, "BINDING_TICKET_ALREADY_CLAIMED", "绑定票据已被认领");
    }
    const details: TicketDetails = {
      installationId: old.installation_id,
      deviceName: old.device_name,
      model: old.model,
      androidVersion: old.android_version,
      appVersion: old.app_version,
    };
    const issued = await sql.begin(async (tx) => {
      await tx`UPDATE binding_tickets SET invalidated_at = ${now} WHERE id = ${old.id}`;
      return issueTicket(tx, details, now);
    });
    return headerJson(c, ticketResponseBody(issued.row, issued.pollToken));
  });

  app.post("/api/binding/resolve", async (c) => {
    const now = getNow(c);
    await requireParent(c, sql);
    const body = await readJsonBody(c);
    const hasPairCode = body.pairCode !== undefined;
    const hasQrPayload = body.qrPayload !== undefined;
    if (hasPairCode === hasQrPayload) {
      validationFailed("请求参数校验失败", ["pairCode 与 qrPayload 需要且只能提供一个"]);
    }
    let ticket: TicketRow | undefined;
    if (hasPairCode) {
      if (typeof body.pairCode !== "string" || !/^\d{6}$/.test(body.pairCode)) {
        fail(404, "BINDING_CODE_INVALID", "配对码无效");
      }
      const rows = await sql<TicketRow[]>`
        SELECT * FROM binding_tickets
        WHERE pair_code = ${body.pairCode}
          AND invalidated_at IS NULL
        ORDER BY (claimed_at IS NULL AND expires_at > ${now}) DESC, created_at DESC
        LIMIT 1
      `;
      ticket = rows[0];
    } else {
      if (!isNonEmptyString(body.qrPayload)) {
        fail(404, "BINDING_CODE_INVALID", "二维码无效");
      }
      const parsed = parseQrPayload(body.qrPayload);
      if (!parsed) fail(404, "BINDING_CODE_INVALID", "二维码无效");
      const rows = await sql<TicketRow[]>`
        SELECT * FROM binding_tickets
        WHERE id = ${parsed.ticketId}
          AND pair_code = ${parsed.pairCode}
          AND invalidated_at IS NULL
      `;
      ticket = rows[0];
    }
    if (!ticket) fail(404, "BINDING_CODE_INVALID", "配对码无效");
    if (ticket.claimed_at !== null) {
      fail(409, "BINDING_TICKET_ALREADY_CLAIMED", "绑定票据已被认领");
    }
    if (toDate(ticket.expires_at).getTime() <= now.getTime()) {
      fail(410, "BINDING_TICKET_EXPIRED", "绑定票据已过期，请刷新后重试");
    }
    return headerJson(c, {
      ticketId: ticket.id,
      pairCode: ticket.pair_code,
      deviceName: ticket.device_name,
      expiresAt: toIso(ticket.expires_at),
      serverTime: now.toISOString(),
    });
  });

  app.post("/api/binding/claim", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
    const body = await readJsonBody(c);
    if (!isNonEmptyString(body.ticketId)) {
      validationFailed("请求参数校验失败", ["ticketId 必须是非空字符串"]);
    }
    const ticketId = body.ticketId as string;
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      sql,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        const txResult = await sql.begin(async (tx) => {
          const ticketRows = await tx<TicketRow[]>`
            SELECT * FROM binding_tickets WHERE id = ${ticketId} FOR UPDATE
          `;
          const ticket = ticketRows[0];
          if (!ticket || ticket.invalidated_at !== null) {
            fail(404, "NOT_FOUND", "绑定票据不存在");
          }
          if (ticket.claimed_at !== null) {
            fail(409, "BINDING_TICKET_ALREADY_CLAIMED", "绑定票据已被认领");
          }
          if (toDate(ticket.expires_at).getTime() <= now.getTime()) {
            fail(410, "BINDING_TICKET_EXPIRED", "绑定票据已过期，请刷新后重试");
          }
          const family = await loadFamilyByParent(tx, auth.parent.id, now);
          if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
          const activeDevices = await loadActiveDevices(tx, family.id);
          if (!family.membership_active && activeDevices.length >= 1) {
            fail(403, "DEVICE_LIMIT_REACHED", "免费版可绑定 1 台电视，开通会员后可绑定多台电视。", {
              limit: 1,
            });
          }
          const deviceId = randomId("dev");
          const deviceToken = randomToken("qpd");
          const deviceRows = await tx<DeviceRow[]>`
            INSERT INTO devices
              (id, family_id, installation_id, name, model, android_version, app_version,
               bound_at, last_seen_at, unbound_at, token_hash, applied_epoch, bypass_revision, created_at)
            VALUES
              (${deviceId}, ${family.id}, ${ticket.installation_id}, ${ticket.device_name},
               ${ticket.model}, ${ticket.android_version}, ${ticket.app_version}, ${now}, null,
               null, ${sha256(deviceToken)}, null, 0, ${now})
            RETURNING *
          `;
          const device = deviceRows[0];
          if (!device) throw new Error("device insert failed");
          const familyRows = await tx<FamilyRow[]>`
            UPDATE families
            SET epoch = epoch + 1, updated_at = ${now}
            WHERE id = ${family.id}
            RETURNING *
          `;
          const updatedFamily = familyRows[0] ?? family;
          await tx`
            UPDATE binding_tickets
            SET claimed_at = ${now}, device_id = ${device.id},
                family_id = ${family.id}, device_token = ${deviceToken}
            WHERE id = ${ticket.id}
          `;
          return { device, family: updatedFamily };
        });
        const devices = await loadActiveDevices(sql, txResult.family.id);
        const deviceDto = await buildDeviceSummary(
          sql,
          txResult.device,
          txResult.family,
          devices,
          now,
        );
        const familyDto = await buildFamilyDto(sql, txResult.family, now);
        return {
          status: 201,
          body: { device: deviceDto, family: familyDto, serverTime: now.toISOString() },
        };
      },
    );
  });
}
