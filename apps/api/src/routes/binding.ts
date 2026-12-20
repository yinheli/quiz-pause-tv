import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { Hono } from "hono";

import type { Db, Queryable } from "../db";
import { fail, validationFailed } from "../errors";
import {
  buildConfigSnapshot,
  buildDeviceSummary,
  buildFamilyDto,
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
import { bindingTickets, devices, families } from "../schema";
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

type TicketRow = typeof bindingTickets.$inferSelect;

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
    const rows = await db
      .select({ id: bindingTickets.id })
      .from(bindingTickets)
      .where(
        and(
          eq(bindingTickets.pairCode, code),
          isNull(bindingTickets.claimedAt),
          isNull(bindingTickets.invalidatedAt),
          gt(bindingTickets.expiresAt, now),
        ),
      )
      .limit(1);
    if (rows.length === 0) return code;
  }
  return randomPairCode();
}

function ticketResponseBody(row: TicketRow, pollToken: string) {
  return {
    ticketId: row.id,
    pairCode: row.pairCode,
    qrPayload: row.qrPayload,
    pollToken,
    expiresAt: toIso(row.expiresAt),
    ttlSeconds: Math.round(
      (toDate(row.expiresAt).getTime() - toDate(row.createdAt).getTime()) / 1000,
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
  const inserted = await db
    .insert(bindingTickets)
    .values({
      id: ticketId,
      installationId: details.installationId,
      deviceName: details.deviceName,
      model: details.model,
      androidVersion: details.androidVersion,
      appVersion: details.appVersion,
      pairCode,
      qrPayload,
      pollTokenHash: sha256(pollToken),
      expiresAt,
      createdAt: now,
    })
    .returning();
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
  db: Queryable,
): Promise<{ ticket: TicketRow } | null> {
  const token = pollTokenFromHeader(c);
  if (!token) fail(401, "UNAUTHORIZED", "缺少轮询凭证");
  const rows = await db
    .select()
    .from(bindingTickets)
    .where(eq(bindingTickets.id, c.req.param("ticketId")))
    .limit(1);
  const ticket = rows[0];
  if (!ticket || ticket.invalidatedAt !== null) {
    fail(404, "NOT_FOUND", "绑定票据不存在");
  }
  if (!safeEqual(sha256(token), ticket.pollTokenHash)) {
    fail(404, "NOT_FOUND", "绑定票据不存在");
  }
  return { ticket };
}

export function registerBindingRoutes(app: Hono<AppEnv>, db: Db): void {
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
      db,
      { identity: `tv-binding:${installationId}`, key, body, required: false },
      async () => {
        const issued = await issueTicket(
          db,
          { installationId, deviceName, model, androidVersion, appVersion },
          now,
        );
        return { status: 201, body: ticketResponseBody(issued.row, issued.pollToken) };
      },
    );
  });

  app.get("/api/tv/binding-tickets/:ticketId", async (c) => {
    const now = getNow(c);
    const loaded = await loadTicketForPoll(c, db);
    if (!loaded) fail(404, "NOT_FOUND", "绑定票据不存在");
    const ticket = loaded.ticket;
    if (ticket.claimedAt !== null) {
      const claimedAt = toDate(ticket.claimedAt);
      if (now.getTime() > claimedAt.getTime() + BOUND_RETRIEVAL_WINDOW_MS) {
        fail(410, "BINDING_TICKET_EXPIRED", "绑定票据已过期，请重新生成");
      }
      if (!ticket.deviceId || !ticket.familyId || !ticket.deviceToken) {
        fail(410, "BINDING_TICKET_EXPIRED", "绑定票据已失效，请重新生成");
      }
      const deviceRows = await db
        .select()
        .from(devices)
        .where(eq(devices.id, ticket.deviceId))
        .limit(1);
      const device = deviceRows[0];
      if (!device) fail(410, "BINDING_TICKET_EXPIRED", "绑定票据已失效，请重新生成");
      const family = await loadFamilyById(db, ticket.familyId, now);
      if (!family) fail(410, "BINDING_TICKET_EXPIRED", "绑定票据已失效，请重新生成");
      const config = await buildConfigSnapshot(db, family, device, now);
      return headerJson(c, {
        status: "bound",
        deviceId: device.id,
        deviceToken: ticket.deviceToken,
        familyId: family.id,
        boundAt: toIso(claimedAt),
        serverTime: now.toISOString(),
        config,
      });
    }
    if (toDate(ticket.expiresAt).getTime() <= now.getTime()) {
      fail(410, "BINDING_TICKET_EXPIRED", "绑定票据已过期，请重新生成");
    }
    return headerJson(c, {
      status: "pending",
      expiresAt: toIso(ticket.expiresAt),
      serverTime: now.toISOString(),
    });
  });

  app.post("/api/tv/binding-tickets/:ticketId/refresh", async (c) => {
    const now = getNow(c);
    const loaded = await loadTicketForPoll(c, db);
    if (!loaded) fail(404, "NOT_FOUND", "绑定票据不存在");
    const old = loaded.ticket;
    if (old.claimedAt !== null) {
      fail(409, "BINDING_TICKET_ALREADY_CLAIMED", "绑定票据已被认领");
    }
    const details: TicketDetails = {
      installationId: old.installationId,
      deviceName: old.deviceName,
      model: old.model,
      androidVersion: old.androidVersion,
      appVersion: old.appVersion,
    };
    const issued = await db.transaction(async (tx) => {
      await tx
        .update(bindingTickets)
        .set({ invalidatedAt: now })
        .where(eq(bindingTickets.id, old.id));
      return issueTicket(tx, details, now);
    });
    return headerJson(c, ticketResponseBody(issued.row, issued.pollToken));
  });

  app.post("/api/binding/resolve", async (c) => {
    const now = getNow(c);
    await requireParent(c, db);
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
      const rows = await db
        .select()
        .from(bindingTickets)
        .where(
          and(eq(bindingTickets.pairCode, body.pairCode), isNull(bindingTickets.invalidatedAt)),
        )
        .orderBy(
          sql`(${bindingTickets.claimedAt} is null and ${bindingTickets.expiresAt} > ${now.toISOString()}::timestamptz) desc`,
          desc(bindingTickets.createdAt),
        )
        .limit(1);
      ticket = rows[0];
    } else {
      if (!isNonEmptyString(body.qrPayload)) {
        fail(404, "BINDING_CODE_INVALID", "二维码无效");
      }
      const parsed = parseQrPayload(body.qrPayload);
      if (!parsed) fail(404, "BINDING_CODE_INVALID", "二维码无效");
      const rows = await db
        .select()
        .from(bindingTickets)
        .where(
          and(
            eq(bindingTickets.id, parsed.ticketId),
            eq(bindingTickets.pairCode, parsed.pairCode),
            isNull(bindingTickets.invalidatedAt),
          ),
        )
        .limit(1);
      ticket = rows[0];
    }
    if (!ticket) fail(404, "BINDING_CODE_INVALID", "配对码无效");
    if (ticket.claimedAt !== null) {
      fail(409, "BINDING_TICKET_ALREADY_CLAIMED", "绑定票据已被认领");
    }
    if (toDate(ticket.expiresAt).getTime() <= now.getTime()) {
      fail(410, "BINDING_TICKET_EXPIRED", "绑定票据已过期，请刷新后重试");
    }
    return headerJson(c, {
      ticketId: ticket.id,
      pairCode: ticket.pairCode,
      deviceName: ticket.deviceName,
      expiresAt: toIso(ticket.expiresAt),
      serverTime: now.toISOString(),
    });
  });

  app.post("/api/binding/claim", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const body = await readJsonBody(c);
    if (!isNonEmptyString(body.ticketId)) {
      validationFailed("请求参数校验失败", ["ticketId 必须是非空字符串"]);
    }
    const ticketId = body.ticketId as string;
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      db,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        const txResult = await db.transaction(async (tx) => {
          const ticketRows = await tx
            .select()
            .from(bindingTickets)
            .where(eq(bindingTickets.id, ticketId))
            .for("update");
          const ticket = ticketRows[0];
          if (!ticket || ticket.invalidatedAt !== null) {
            fail(404, "NOT_FOUND", "绑定票据不存在");
          }
          if (ticket.claimedAt !== null) {
            fail(409, "BINDING_TICKET_ALREADY_CLAIMED", "绑定票据已被认领");
          }
          if (toDate(ticket.expiresAt).getTime() <= now.getTime()) {
            fail(410, "BINDING_TICKET_EXPIRED", "绑定票据已过期，请刷新后重试");
          }
          const family = await loadFamilyByParent(tx, auth.parent.id, now);
          if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
          const activeDevices = await loadActiveDevices(tx, family.id);
          if (!family.membershipActive && activeDevices.length >= 1) {
            fail(403, "DEVICE_LIMIT_REACHED", "免费版可绑定 1 台电视，开通会员后可绑定多台电视。", {
              limit: 1,
            });
          }
          const deviceId = randomId("dev");
          const deviceToken = randomToken("qpd");
          const deviceRows = await tx
            .insert(devices)
            .values({
              id: deviceId,
              familyId: family.id,
              installationId: ticket.installationId,
              name: ticket.deviceName,
              model: ticket.model,
              androidVersion: ticket.androidVersion,
              appVersion: ticket.appVersion,
              boundAt: now,
              lastSeenAt: null,
              unboundAt: null,
              tokenHash: sha256(deviceToken),
              appliedEpoch: null,
              bypassRevision: 0,
              createdAt: now,
            })
            .returning();
          const device = deviceRows[0];
          if (!device) throw new Error("device insert failed");
          const familyRows = await tx
            .update(families)
            .set({ epoch: sql`${families.epoch} + 1`, updatedAt: now })
            .where(eq(families.id, family.id))
            .returning();
          const updatedFamily = familyRows[0] ?? family;
          await tx
            .update(bindingTickets)
            .set({
              claimedAt: now,
              deviceId: device.id,
              familyId: family.id,
              deviceToken,
            })
            .where(eq(bindingTickets.id, ticket.id));
          return { device, family: updatedFamily };
        });
        const deviceRows = await loadActiveDevices(db, txResult.family.id);
        const deviceDto = await buildDeviceSummary(
          db,
          txResult.device,
          txResult.family,
          deviceRows,
          now,
        );
        const familyDto = await buildFamilyDto(db, txResult.family, now);
        return {
          status: 201,
          body: { device: deviceDto, family: familyDto, serverTime: now.toISOString() },
        };
      },
    );
  });
}
