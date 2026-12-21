import { validateUnlockDuration } from "@quiz-pause/shared";
import { and, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import type { Hono } from "hono";

import type { Db, Queryable } from "../db";
import { fail } from "../errors";
import type { TvEventHub } from "../events";
import {
  buildDeviceSummary,
  type DeviceRow,
  deviceIsOnline,
  expireAllUnlocks,
  type FamilyRow,
  loadActiveDevices,
  loadActiveUnlock,
  loadFamilyByParent,
  unlockDto,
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
import { devices, unlocks } from "../schema";
import { dateKeyInTimeZone, dayBoundsUtc, resolveAppTimezone, toDate } from "../time";
import { randomId } from "../util";

async function findDevice(
  db: Queryable,
  family: FamilyRow,
  deviceId: string,
  options: { forUpdate?: boolean } = {},
): Promise<DeviceRow> {
  const rows = options.forUpdate
    ? await db
        .select()
        .from(devices)
        .where(
          and(eq(devices.id, deviceId), eq(devices.familyId, family.id), isNull(devices.unboundAt)),
        )
        .limit(1)
        .for("update")
    : await db
        .select()
        .from(devices)
        .where(
          and(eq(devices.id, deviceId), eq(devices.familyId, family.id), isNull(devices.unboundAt)),
        )
        .limit(1);
  const device = rows[0];
  if (!device) fail(404, "NOT_FOUND", "设备不存在");
  return device;
}

async function deviceResponse(db: Queryable, device: DeviceRow, family: FamilyRow, now: Date) {
  const deviceRows = await loadActiveDevices(db, family.id);
  return buildDeviceSummary(db, device, family, deviceRows, now);
}

export function registerUnlockRoutes(app: Hono<AppEnv>, db: Db, events: TvEventHub): void {
  app.post("/api/family/devices/:deviceId/unlocks", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const body = await readJsonBody(c);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      db,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        const result = await db.transaction(async (tx) => {
          const family = await loadFamilyByParent(tx, auth.parent.id, now);
          if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
          const device = await findDevice(tx, family, c.req.param("deviceId"), {
            forUpdate: true,
          });
          const validation = validateUnlockDuration(body.minutes, family.membershipActive);
          if (!validation.ok) {
            fail(422, "UNLOCK_DURATION_INVALID", "临时解除时长无效", {
              errors: validation.errors,
            });
          }
          if (!deviceIsOnline(device, now)) {
            fail(409, "DEVICE_OFFLINE", "电视当前离线，现在不能远程解除。");
          }
          if (device.forceLockActive) {
            fail(409, "CONFLICT", "电视当前处于立即锁定状态，请先解除立即锁定。");
          }
          await expireAllUnlocks(tx, now);
          const active = await loadActiveUnlock(tx, device.id, now);
          if (active) {
            fail(409, "UNLOCK_ALREADY_ACTIVE", "该设备已有生效中的临时解除");
          }
          const minutes = body.minutes as number;
          const unlockId = randomId("unl");
          const endsAt = new Date(now.getTime() + minutes * 60000);
          const unlockRows = await tx
            .insert(unlocks)
            .values({
              id: unlockId,
              deviceId: device.id,
              familyId: family.id,
              status: "active",
              minutes,
              startedAt: now,
              endsAt,
              endedAt: null,
              endedEarly: false,
              createdByParentId: auth.parent.id,
              extensionCount: 0,
              createdAt: now,
              updatedAt: now,
            })
            .returning();
          const unlock = unlockRows[0];
          if (!unlock) throw new Error("unlock insert failed");
          const deviceRows = await tx
            .update(devices)
            .set({ bypassRevision: sql`${devices.bypassRevision} + 1` })
            .where(eq(devices.id, device.id))
            .returning();
          const updatedDevice = deviceRows[0] ?? device;
          return {
            status: 201,
            body: {
              unlock: unlockDto(unlock),
              device: await deviceResponse(tx, updatedDevice, family, now),
              serverTime: now.toISOString(),
            },
          };
        });
        events.publish(c.req.param("deviceId"), "bypass");
        return result;
      },
    );
  });

  app.post("/api/family/devices/:deviceId/unlocks/:unlockId/extend", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const body = await readJsonBody(c);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      db,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        const result = await db.transaction(async (tx) => {
          const family = await loadFamilyByParent(tx, auth.parent.id, now);
          if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
          const device = await findDevice(tx, family, c.req.param("deviceId"), { forUpdate: true });
          await expireAllUnlocks(tx, now);
          const unlockRows = await tx
            .select()
            .from(unlocks)
            .where(
              and(
                eq(unlocks.id, c.req.param("unlockId")),
                eq(unlocks.deviceId, device.id),
                eq(unlocks.familyId, family.id),
              ),
            )
            .limit(1)
            .for("update");
          const unlock = unlockRows[0];
          if (!unlock) fail(404, "NOT_FOUND", "临时解除记录不存在");
          if (unlock.status !== "active") {
            fail(409, "UNLOCK_NOT_ACTIVE", "临时解除已结束，请重新创建");
          }
          const validation = validateUnlockDuration(body.minutes, family.membershipActive);
          if (!validation.ok) {
            fail(422, "UNLOCK_DURATION_INVALID", "临时解除时长无效", {
              errors: validation.errors,
            });
          }
          const addMinutes = body.minutes as number;
          const newEndsAt = new Date(toDate(unlock.endsAt).getTime() + addMinutes * 60000);
          const updatedRows = await tx
            .update(unlocks)
            .set({
              endsAt: newEndsAt,
              minutes: sql`${unlocks.minutes} + ${addMinutes}`,
              extensionCount: sql`${unlocks.extensionCount} + 1`,
              updatedAt: now,
            })
            .where(eq(unlocks.id, unlock.id))
            .returning();
          const updatedUnlock = updatedRows[0] ?? unlock;
          const deviceRows = await tx
            .update(devices)
            .set({ bypassRevision: sql`${devices.bypassRevision} + 1` })
            .where(eq(devices.id, device.id))
            .returning();
          const updatedDevice = deviceRows[0] ?? device;
          return {
            status: 200,
            body: {
              unlock: unlockDto(updatedUnlock),
              device: await deviceResponse(tx, updatedDevice, family, now),
              serverTime: now.toISOString(),
            },
          };
        });
        events.publish(c.req.param("deviceId"), "bypass");
        return result;
      },
    );
  });

  app.post("/api/family/devices/:deviceId/unlocks/:unlockId/end", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    await readJsonBody(c, { allowEmpty: true });
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      db,
      { identity: auth.parent.id, key, body: {}, required: true },
      async () => {
        const result = await db.transaction(async (tx) => {
          const family = await loadFamilyByParent(tx, auth.parent.id, now);
          if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
          const device = await findDevice(tx, family, c.req.param("deviceId"), { forUpdate: true });
          await expireAllUnlocks(tx, now);
          const unlockRows = await tx
            .select()
            .from(unlocks)
            .where(
              and(
                eq(unlocks.id, c.req.param("unlockId")),
                eq(unlocks.deviceId, device.id),
                eq(unlocks.familyId, family.id),
              ),
            )
            .limit(1)
            .for("update");
          const unlock = unlockRows[0];
          if (!unlock) fail(404, "NOT_FOUND", "临时解除记录不存在");
          if (unlock.status !== "active") {
            fail(409, "UNLOCK_NOT_ACTIVE", "临时解除已结束");
          }
          const endedEarly = now.getTime() < toDate(unlock.endsAt).getTime() - 1000;
          const updatedRows = await tx
            .update(unlocks)
            .set({
              status: "ended",
              endedAt: now,
              endedEarly,
              updatedAt: now,
            })
            .where(eq(unlocks.id, unlock.id))
            .returning();
          const updatedUnlock = updatedRows[0] ?? unlock;
          const deviceRows = await tx
            .update(devices)
            .set({ bypassRevision: sql`${devices.bypassRevision} + 1` })
            .where(eq(devices.id, device.id))
            .returning();
          const updatedDevice = deviceRows[0] ?? device;
          return {
            status: 200,
            body: {
              unlock: unlockDto(updatedUnlock),
              device: await deviceResponse(tx, updatedDevice, family, now),
              serverTime: now.toISOString(),
            },
          };
        });
        events.publish(c.req.param("deviceId"), "bypass");
        return result;
      },
    );
  });

  app.get("/api/family/devices/:deviceId/unlocks", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const family = await loadFamilyByParent(db, auth.parent.id, now);
    if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
    const device = await findDevice(db, family, c.req.param("deviceId"));
    await expireAllUnlocks(db, now);
    const active = await loadActiveUnlock(db, device.id, now);
    const timeZone = resolveAppTimezone();
    const todayKey = dateKeyInTimeZone(now, timeZone);
    const bounds = dayBoundsUtc(todayKey, timeZone);
    const historyRows = await db
      .select()
      .from(unlocks)
      .where(
        and(
          eq(unlocks.deviceId, device.id),
          lt(unlocks.startedAt, bounds.end),
          gt(unlocks.endsAt, bounds.start),
        ),
      )
      .orderBy(desc(unlocks.startedAt));
    return headerJson(c, {
      active: active ? unlockDto(active) : null,
      history: historyRows.map(unlockDto),
      serverTime: now.toISOString(),
    });
  });
}
