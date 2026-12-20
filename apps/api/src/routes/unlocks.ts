import { validateUnlockDuration } from "@quiz-pause/shared";
import type { Hono } from "hono";
import type { Db, Queryable } from "../db";
import { fail } from "../errors";
import {
  buildDeviceSummary,
  type DeviceRow,
  deviceIsOnline,
  expireAllUnlocks,
  type FamilyRow,
  loadActiveDevices,
  loadActiveUnlock,
  loadFamilyByParent,
  type UnlockRow,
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
import { dateKeyInTimeZone, dayBoundsUtc, resolveAppTimezone, toDate } from "../time";
import { randomId } from "../util";

async function findDevice(db: Queryable, family: FamilyRow, deviceId: string): Promise<DeviceRow> {
  const rows = await db<DeviceRow[]>`
    SELECT * FROM devices
    WHERE id = ${deviceId} AND family_id = ${family.id} AND unbound_at IS NULL
  `;
  const device = rows[0];
  if (!device) fail(404, "NOT_FOUND", "设备不存在");
  return device;
}

async function deviceResponse(db: Queryable, device: DeviceRow, family: FamilyRow, now: Date) {
  const devices = await loadActiveDevices(db, family.id);
  return buildDeviceSummary(db, device, family, devices, now);
}

export function registerUnlockRoutes(app: Hono<AppEnv>, sql: Db): void {
  app.post("/api/family/devices/:deviceId/unlocks", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
    const body = await readJsonBody(c);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      sql,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        const family = await loadFamilyByParent(sql, auth.parent.id, now);
        if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
        const device = await findDevice(sql, family, c.req.param("deviceId"));
        const validation = validateUnlockDuration(body.minutes, family.membership_active);
        if (!validation.ok) {
          fail(422, "UNLOCK_DURATION_INVALID", "临时解除时长无效", {
            errors: validation.errors,
          });
        }
        if (!deviceIsOnline(device, now)) {
          fail(409, "DEVICE_OFFLINE", "电视当前离线，现在不能远程解除。");
        }
        await expireAllUnlocks(sql, now);
        const active = await loadActiveUnlock(sql, device.id, now);
        if (active) {
          fail(409, "UNLOCK_ALREADY_ACTIVE", "该设备已有生效中的临时解除");
        }
        const minutes = body.minutes as number;
        const unlockId = randomId("unl");
        const endsAt = new Date(now.getTime() + minutes * 60000);
        const unlockRows = await sql<UnlockRow[]>`
          INSERT INTO unlocks
            (id, device_id, family_id, status, minutes, started_at, ends_at, ended_at,
             ended_early, created_by_parent_id, extension_count, created_at, updated_at)
          VALUES
            (${unlockId}, ${device.id}, ${family.id}, 'active', ${minutes}, ${now}, ${endsAt},
             null, false, ${auth.parent.id}, 0, ${now}, ${now})
          RETURNING *
        `;
        const unlock = unlockRows[0];
        if (!unlock) throw new Error("unlock insert failed");
        const deviceRows = await sql<DeviceRow[]>`
          UPDATE devices
          SET bypass_revision = bypass_revision + 1
          WHERE id = ${device.id}
          RETURNING *
        `;
        const updatedDevice = deviceRows[0] ?? device;
        return {
          status: 201,
          body: {
            unlock: unlockDto(unlock),
            device: await deviceResponse(sql, updatedDevice, family, now),
            serverTime: now.toISOString(),
          },
        };
      },
    );
  });

  app.post("/api/family/devices/:deviceId/unlocks/:unlockId/extend", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
    const body = await readJsonBody(c);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      sql,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        const family = await loadFamilyByParent(sql, auth.parent.id, now);
        if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
        const device = await findDevice(sql, family, c.req.param("deviceId"));
        await expireAllUnlocks(sql, now);
        const unlockRows = await sql<UnlockRow[]>`
          SELECT * FROM unlocks
          WHERE id = ${c.req.param("unlockId")} AND device_id = ${device.id} AND family_id = ${family.id}
        `;
        const unlock = unlockRows[0];
        if (!unlock) fail(404, "NOT_FOUND", "临时解除记录不存在");
        if (unlock.status !== "active") {
          fail(409, "UNLOCK_NOT_ACTIVE", "临时解除已结束，请重新创建");
        }
        const validation = validateUnlockDuration(body.minutes, family.membership_active);
        if (!validation.ok) {
          fail(422, "UNLOCK_DURATION_INVALID", "临时解除时长无效", {
            errors: validation.errors,
          });
        }
        const addMinutes = body.minutes as number;
        const newEndsAt = new Date(toDate(unlock.ends_at).getTime() + addMinutes * 60000);
        const updatedRows = await sql<UnlockRow[]>`
          UPDATE unlocks
          SET ends_at = ${newEndsAt},
              minutes = minutes + ${addMinutes},
              extension_count = extension_count + 1,
              updated_at = ${now}
          WHERE id = ${unlock.id}
          RETURNING *
        `;
        const updatedUnlock = updatedRows[0] ?? unlock;
        const deviceRows = await sql<DeviceRow[]>`
          UPDATE devices
          SET bypass_revision = bypass_revision + 1
          WHERE id = ${device.id}
          RETURNING *
        `;
        const updatedDevice = deviceRows[0] ?? device;
        return {
          status: 200,
          body: {
            unlock: unlockDto(updatedUnlock),
            device: await deviceResponse(sql, updatedDevice, family, now),
            serverTime: now.toISOString(),
          },
        };
      },
    );
  });

  app.post("/api/family/devices/:deviceId/unlocks/:unlockId/end", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
    await readJsonBody(c, { allowEmpty: true });
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      sql,
      { identity: auth.parent.id, key, body: {}, required: true },
      async () => {
        const family = await loadFamilyByParent(sql, auth.parent.id, now);
        if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
        const device = await findDevice(sql, family, c.req.param("deviceId"));
        await expireAllUnlocks(sql, now);
        const unlockRows = await sql<UnlockRow[]>`
          SELECT * FROM unlocks
          WHERE id = ${c.req.param("unlockId")} AND device_id = ${device.id} AND family_id = ${family.id}
        `;
        const unlock = unlockRows[0];
        if (!unlock) fail(404, "NOT_FOUND", "临时解除记录不存在");
        if (unlock.status !== "active") {
          fail(409, "UNLOCK_NOT_ACTIVE", "临时解除已结束");
        }
        const endedEarly = now.getTime() < toDate(unlock.ends_at).getTime() - 1000;
        const updatedRows = await sql<UnlockRow[]>`
          UPDATE unlocks
          SET status = 'ended',
              ended_at = ${now},
              ended_early = ${endedEarly},
              updated_at = ${now}
          WHERE id = ${unlock.id}
          RETURNING *
        `;
        const updatedUnlock = updatedRows[0] ?? unlock;
        const deviceRows = await sql<DeviceRow[]>`
          UPDATE devices
          SET bypass_revision = bypass_revision + 1
          WHERE id = ${device.id}
          RETURNING *
        `;
        const updatedDevice = deviceRows[0] ?? device;
        return {
          status: 200,
          body: {
            unlock: unlockDto(updatedUnlock),
            device: await deviceResponse(sql, updatedDevice, family, now),
            serverTime: now.toISOString(),
          },
        };
      },
    );
  });

  app.get("/api/family/devices/:deviceId/unlocks", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
    const family = await loadFamilyByParent(sql, auth.parent.id, now);
    if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
    const device = await findDevice(sql, family, c.req.param("deviceId"));
    await expireAllUnlocks(sql, now);
    const active = await loadActiveUnlock(sql, device.id, now);
    const timeZone = resolveAppTimezone();
    const todayKey = dateKeyInTimeZone(now, timeZone);
    const bounds = dayBoundsUtc(todayKey, timeZone);
    const historyRows = await sql<UnlockRow[]>`
      SELECT * FROM unlocks
      WHERE device_id = ${device.id}
        AND started_at < ${bounds.end}
        AND ends_at > ${bounds.start}
      ORDER BY started_at DESC
    `;
    return headerJson(c, {
      active: active ? unlockDto(active) : null,
      history: historyRows.map(unlockDto),
      serverTime: now.toISOString(),
    });
  });
}
