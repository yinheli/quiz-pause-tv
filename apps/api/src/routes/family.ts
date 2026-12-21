import {
  AGE_TIERS,
  type AgeTier,
  DEVICE_NAME_MAX_LENGTH,
  FACTORY_RULES,
  FREE_PRESETS,
  MODES,
  type Mode,
  RULE_FIELDS,
  type RuleParams,
  validateRules,
} from "@quiz-pause/shared";
import { and, asc, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import type { Handler, Hono } from "hono";

import type { Db } from "../db";
import { fail, validationFailed } from "../errors";
import type { TvEventHub } from "../events";
import {
  buildDeviceSummary,
  buildFamilyDto,
  buildManagedAppsDto,
  bumpFamilyEpoch,
  deviceEffectList,
  deviceIsOnline,
  expireAllUnlocks,
  forceLockDto,
  loadActiveDevices,
  loadActiveUnlock,
  loadFamilyByParent,
  rulesDto,
  storedRules,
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
import { devices, families, familyManagedApps, unlocks } from "../schema";
import { dateKeyInTimeZone, dayBoundsUtc, resolveAppTimezone, toDate } from "../time";
import { isNonEmptyString, isRecord, randomId } from "../util";
import { requireStringField } from "../validation";

const PACKAGE_PATTERN = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

function sameRules(a: RuleParams, b: RuleParams): boolean {
  return RULE_FIELDS.every((field) => a[field] === b[field]);
}

function parseNickname(value: unknown, errors: string[]): string | null {
  if (value === null) return null;
  if (typeof value !== "string") {
    errors.push("childNickname 必须是字符串或 null");
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length > 20) {
    errors.push("childNickname 不能超过 20 个字符");
    return null;
  }
  return trimmed.length === 0 ? null : trimmed;
}

function parseAgeTier(value: unknown, errors: string[]): AgeTier {
  if (typeof value !== "string" || !(AGE_TIERS as readonly string[]).includes(value)) {
    errors.push("ageTier 必须是 3-5、6-8 或 9-10");
    return "3-5";
  }
  return value as AgeTier;
}

async function publishFamily(events: TvEventHub, db: Db, familyId: string): Promise<void> {
  const rows = await loadActiveDevices(db, familyId);
  for (const device of rows) events.publish(device.id, "config");
}

export function registerFamilyRoutes(app: Hono<AppEnv>, db: Db, events: TvEventHub): void {
  app.post("/api/family", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const body = await readJsonBody(c);
    const errors: string[] = [];
    const ageTier = parseAgeTier(body.ageTier, errors);
    const childNickname =
      body.childNickname === undefined ? null : parseNickname(body.childNickname, errors);
    if (errors.length > 0) validationFailed("请求参数校验失败", errors);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      db,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        const existing = await loadFamilyByParent(db, auth.parent.id, now);
        if (existing) fail(409, "FAMILY_EXISTS", "每个家长账号只能创建一个家庭");
        const familyId = randomId("fam");
        const inserted = await db
          .insert(families)
          .values({
            id: familyId,
            parentId: auth.parent.id,
            childNickname,
            ageTier,
            membershipPlan: "free",
            membershipActive: false,
            membershipExpiresAt: null,
            membershipUpdatedAt: now,
            mode: "challenge",
            storedRules: FACTORY_RULES,
            epoch: 1,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
        const family = inserted[0];
        if (!family) throw new Error("family insert failed");
        return { status: 201, body: await buildFamilyDto(db, family, now) };
      },
    );
  });

  app.get("/api/family", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const family = await loadFamilyByParent(db, auth.parent.id, now);
    if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
    return headerJson(c, await buildFamilyDto(db, family, now));
  });

  const updateFamily: Handler<AppEnv> = async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const body = await readJsonBody(c);
    const hasNickname = Object.hasOwn(body, "childNickname");
    const hasAgeTier = Object.hasOwn(body, "ageTier");
    if (!hasNickname && !hasAgeTier) validationFailed("请求参数校验失败", ["至少需要修改一项"]);
    const errors: string[] = [];
    const nextNickname = hasNickname ? parseNickname(body.childNickname, errors) : undefined;
    const nextAgeTier = hasAgeTier ? parseAgeTier(body.ageTier, errors) : undefined;
    if (errors.length > 0) validationFailed("请求参数校验失败", errors);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      db,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        const family = await loadFamilyByParent(db, auth.parent.id, now);
        if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
        const nickname = nextNickname === undefined ? family.childNickname : nextNickname;
        const ageTier = nextAgeTier === undefined ? family.ageTier : nextAgeTier;
        const nicknameChanged = nickname !== family.childNickname;
        const ageChanged = ageTier !== family.ageTier;
        let updated = family;
        if (nicknameChanged || ageChanged) {
          const rows = await db
            .update(families)
            .set({
              childNickname: nickname,
              ageTier,
              epoch: sql`${families.epoch} + ${ageChanged ? 1 : 0}`,
              updatedAt: now,
            })
            .where(eq(families.id, family.id))
            .returning();
          updated = rows[0] ?? family;
        }
        if (ageChanged) await publishFamily(events, db, updated.id);
        return { status: 200, body: await buildFamilyDto(db, updated, now) };
      },
    );
  };
  app.put("/api/family", updateFamily);
  app.patch("/api/family", updateFamily);

  app.get("/api/family/rules", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const family = await loadFamilyByParent(db, auth.parent.id, now);
    if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
    return headerJson(c, rulesDto(family));
  });

  app.put("/api/family/rules", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const body = await readJsonBody(c);
    const hasMode = body.mode !== undefined;
    const hasRules = body.rules !== undefined;
    if (!hasMode && !hasRules) {
      validationFailed("请求参数校验失败", ["至少需要提供 mode 或 rules"]);
    }
    let requestedMode: Mode | undefined;
    if (hasMode) {
      if (typeof body.mode !== "string" || !(MODES as readonly string[]).includes(body.mode)) {
        validationFailed("请求参数校验失败", ["mode 只能是 challenge 或 gentle"]);
      }
      requestedMode = body.mode as Mode;
    }
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      db,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        const family = await loadFamilyByParent(db, auth.parent.id, now);
        if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
        const targetMode = requestedMode ?? family.mode;
        let nextStored: RuleParams;
        if (!family.membershipActive) {
          const preset = FREE_PRESETS[targetMode];
          if (hasRules) {
            const raw = body.rules;
            const matchesPreset =
              isRecord(raw) &&
              RULE_FIELDS.every((field) => raw[field] === preset[field]) &&
              Object.keys(raw).length === RULE_FIELDS.length;
            if (!matchesPreset) {
              fail(
                403,
                "MEMBERSHIP_REQUIRED",
                "免费版仅支持两套预设规则，开通会员后可自定义规则。",
                { feature: "custom-rules" },
              );
            }
          }
          if (hasRules || (requestedMode && requestedMode !== family.mode)) {
            nextStored = { ...preset };
          } else {
            nextStored = storedRules(family);
          }
        } else if (hasRules) {
          if (!isRecord(body.rules)) {
            fail(422, "RULE_INVALID", "规则校验失败", {
              errors: ["rules 必须是包含六个字段的对象"],
              warnings: [],
            });
          }
          const validation = validateRules(body.rules);
          if (!validation.ok) {
            fail(422, "RULE_INVALID", "规则校验失败", {
              errors: validation.errors,
              warnings: validation.warnings,
            });
          }
          const raw = body.rules as Record<string, unknown>;
          nextStored = {
            D: raw.D as number,
            S: raw.S as number,
            B: raw.B as number,
            H: raw.H as number,
            R: raw.R as number,
            T: raw.T as number,
          };
        } else {
          nextStored = storedRules(family);
        }
        const currentStored = storedRules(family);
        const changed = targetMode !== family.mode || !sameRules(nextStored, currentStored);
        let updated = family;
        if (changed) {
          const rows = await db
            .update(families)
            .set({
              mode: targetMode,
              storedRules: nextStored,
              epoch: sql`${families.epoch} + 1`,
              updatedAt: now,
            })
            .where(eq(families.id, family.id))
            .returning();
          updated = rows[0] ?? family;
        }
        const deviceRows = await loadActiveDevices(db, family.id);
        if (changed) await publishFamily(events, db, updated.id);
        return {
          status: 200,
          body: {
            rules: rulesDto(updated),
            epoch: updated.epoch,
            devices: deviceEffectList(deviceRows, now),
            serverTime: now.toISOString(),
          },
        };
      },
    );
  });

  app.get("/api/family/managed-apps", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const family = await loadFamilyByParent(db, auth.parent.id, now);
    if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
    return headerJson(c, await buildManagedAppsDto(db, family));
  });

  app.put("/api/family/managed-apps", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const body = await readJsonBody(c);
    const errors: string[] = [];
    const customInput = body.custom;
    const normalized: Array<{ packageName: string; displayName: string }> = [];
    if (!Array.isArray(customInput)) {
      errors.push("custom 必须是数组");
    } else {
      if (customInput.length > 50) errors.push("自定义受管应用最多 50 项");
      const seen = new Set<string>();
      customInput.forEach((item, index) => {
        if (!isRecord(item)) {
          errors.push(`custom[${index}] 必须是对象`);
          return;
        }
        const packageName = item.packageName;
        const displayName = item.displayName;
        if (typeof packageName !== "string" || !PACKAGE_PATTERN.test(packageName)) {
          errors.push(`custom[${index}].packageName 不是有效的 Android 包名`);
        } else if (seen.has(packageName)) {
          errors.push(`custom[${index}].packageName 重复`);
        } else {
          seen.add(packageName);
        }
        if (!isNonEmptyString(displayName)) {
          errors.push(`custom[${index}].displayName 不能为空`);
        } else if (typeof packageName === "string") {
          normalized.push({ packageName, displayName: displayName.trim() });
        }
      });
    }
    if (errors.length > 0) validationFailed("请求参数校验失败", errors);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      db,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        const family = await loadFamilyByParent(db, auth.parent.id, now);
        if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
        if (!family.membershipActive) {
          fail(403, "MEMBERSHIP_REQUIRED", "开通会员后可自定义受管应用。", {
            feature: "custom-apps",
          });
        }
        const existingRows = await db
          .select({
            packageName: familyManagedApps.packageName,
            displayName: familyManagedApps.displayName,
          })
          .from(familyManagedApps)
          .where(eq(familyManagedApps.familyId, family.id))
          .orderBy(asc(familyManagedApps.sortOrder), asc(familyManagedApps.packageName));
        const existing = existingRows.map((row) => ({
          packageName: row.packageName,
          displayName: row.displayName,
        }));
        const changed = JSON.stringify(existing) !== JSON.stringify(normalized);
        let updated = family;
        if (changed) {
          updated = await db.transaction(async (tx) => {
            await tx.delete(familyManagedApps).where(eq(familyManagedApps.familyId, family.id));
            if (normalized.length > 0) {
              await tx.insert(familyManagedApps).values(
                normalized.map((app, index) => ({
                  familyId: family.id,
                  packageName: app.packageName,
                  displayName: app.displayName,
                  sortOrder: index,
                })),
              );
            }
            return bumpFamilyEpoch(tx, family.id, now);
          });
        }
        if (changed) await publishFamily(events, db, updated.id);
        const deviceRows = await loadActiveDevices(db, family.id);
        const managedApps = await buildManagedAppsDto(db, updated);
        return {
          status: 200,
          body: {
            managedApps,
            epoch: updated.epoch,
            devices: deviceEffectList(deviceRows, now),
            serverTime: now.toISOString(),
          },
        };
      },
    );
  });

  async function findFamilyDevice(
    tx: Parameters<Parameters<Db["transaction"]>[0]>[0],
    familyId: string,
    deviceId: string,
  ) {
    const rows = await tx
      .select()
      .from(devices)
      .where(
        and(eq(devices.id, deviceId), eq(devices.familyId, familyId), isNull(devices.unboundAt)),
      )
      .for("update");
    return rows[0] ?? null;
  }

  async function deviceResponse(
    tx: Parameters<Parameters<Db["transaction"]>[0]>[0],
    device: typeof devices.$inferSelect,
    family: typeof families.$inferSelect,
    now: Date,
  ) {
    const deviceRows = await loadActiveDevices(tx, family.id);
    return buildDeviceSummary(tx, device, family, deviceRows, now);
  }

  app.put("/api/family/devices/:deviceId/name", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const body = await readJsonBody(c);
    const errors: string[] = [];
    const name = requireStringField(body, "name", errors, {
      maxLength: DEVICE_NAME_MAX_LENGTH,
    });
    if (errors.length > 0) validationFailed("请求参数校验失败", errors);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      db,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        let changed = false;
        const result = await db.transaction(async (tx) => {
          const family = await loadFamilyByParent(tx, auth.parent.id, now);
          if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
          const device = await findFamilyDevice(tx, family.id, c.req.param("deviceId"));
          if (!device) fail(404, "NOT_FOUND", "设备不存在");
          if (device.name === name) {
            return {
              status: 200,
              body: {
                device: await deviceResponse(tx, device, family, now),
                serverTime: now.toISOString(),
              },
            };
          }
          changed = true;
          const updatedRows = await tx
            .update(devices)
            .set({ name })
            .where(eq(devices.id, device.id))
            .returning();
          const updatedDevice = updatedRows[0] ?? device;
          const familyRows = await tx
            .update(families)
            .set({ epoch: sql`${families.epoch} + 1`, updatedAt: now })
            .where(eq(families.id, family.id))
            .returning();
          const updatedFamily = familyRows[0] ?? family;
          return {
            status: 200,
            body: {
              device: await deviceResponse(tx, updatedDevice, updatedFamily, now),
              serverTime: now.toISOString(),
            },
          };
        });
        if (changed) events.publish(c.req.param("deviceId"), "rename");
        return result;
      },
    );
  });

  app.put("/api/family/devices/:deviceId/strict-lock", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const body = await readJsonBody(c);
    if (typeof body.enabled !== "boolean") {
      validationFailed("请求参数校验失败", ["enabled 必须是布尔值"]);
    }
    const enabled = body.enabled as boolean;
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      db,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        let changed = false;
        const result = await db.transaction(async (tx) => {
          const family = await loadFamilyByParent(tx, auth.parent.id, now);
          if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
          const device = await findFamilyDevice(tx, family.id, c.req.param("deviceId"));
          if (!device) fail(404, "NOT_FOUND", "设备不存在");
          if (device.strictLockEnabled !== enabled) {
            changed = true;
            const updated = await tx
              .update(devices)
              .set({ strictLockEnabled: enabled })
              .where(eq(devices.id, device.id))
              .returning();
            const nextDevice = updated[0] ?? device;
            const nextFamilyRows = await tx
              .update(families)
              .set({ epoch: sql`${families.epoch} + 1`, updatedAt: now })
              .where(eq(families.id, family.id))
              .returning();
            const nextFamily = nextFamilyRows[0] ?? family;
            return {
              status: 200,
              body: {
                device: await deviceResponse(tx, nextDevice, nextFamily, now),
                serverTime: now.toISOString(),
              },
            };
          }
          return {
            status: 200,
            body: {
              device: await deviceResponse(tx, device, family, now),
              serverTime: now.toISOString(),
            },
          };
        });
        if (changed) events.publish(c.req.param("deviceId"), "strict_lock");
        return result;
      },
    );
  });

  app.post("/api/family/devices/:deviceId/force-lock", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    await readJsonBody(c, { allowEmpty: true });
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      db,
      { identity: auth.parent.id, key, body: {}, required: true },
      async () => {
        let changed = false;
        const result = await db.transaction(async (tx) => {
          const family = await loadFamilyByParent(tx, auth.parent.id, now);
          if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
          const device = await findFamilyDevice(tx, family.id, c.req.param("deviceId"));
          if (!device) fail(404, "NOT_FOUND", "设备不存在");
          if (!deviceIsOnline(device, now)) {
            fail(409, "DEVICE_OFFLINE", "电视当前离线，现在不能立即锁定。");
          }
          await expireAllUnlocks(tx, now);
          const activeUnlock = await loadActiveUnlock(tx, device.id, now);
          let bypassRevision = device.bypassRevision;
          if (activeUnlock) {
            changed = true;
            const endsAt = toDate(activeUnlock.endsAt);
            const endedEarly = now.getTime() < endsAt.getTime() - 1000;
            await tx
              .update(unlocks)
              .set({ status: "ended", endedAt: now, endedEarly, updatedAt: now })
              .where(eq(unlocks.id, activeUnlock.id));
            bypassRevision += 1;
          }
          let updatedDevice = device;
          if (!device.forceLockActive || activeUnlock) {
            changed = true;
            const rows = await tx
              .update(devices)
              .set({
                ...(device.forceLockActive
                  ? {}
                  : {
                      forceLockActive: true,
                      forceLockId: randomId("flk"),
                      forceLockStartedAt: now,
                      forceLockRevision: device.forceLockRevision + 1,
                    }),
                bypassRevision,
              })
              .where(eq(devices.id, device.id))
              .returning();
            updatedDevice = rows[0] ?? device;
          }
          return {
            status: 200,
            body: {
              device: await deviceResponse(tx, updatedDevice, family, now),
              forceLock: forceLockDto(updatedDevice),
              serverTime: now.toISOString(),
            },
          };
        });
        if (changed) events.publish(c.req.param("deviceId"), "force_lock");
        return result;
      },
    );
  });

  app.delete("/api/family/devices/:deviceId/force-lock", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      db,
      { identity: auth.parent.id, key, body: {}, required: true },
      async () => {
        let changed = false;
        const result = await db.transaction(async (tx) => {
          const family = await loadFamilyByParent(tx, auth.parent.id, now);
          if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
          const device = await findFamilyDevice(tx, family.id, c.req.param("deviceId"));
          if (!device) fail(404, "NOT_FOUND", "设备不存在");
          let updatedDevice = device;
          if (device.forceLockActive) {
            changed = true;
            const rows = await tx
              .update(devices)
              .set({
                forceLockActive: false,
                forceLockId: null,
                forceLockStartedAt: null,
                forceLockRevision: device.forceLockRevision + 1,
              })
              .where(eq(devices.id, device.id))
              .returning();
            updatedDevice = rows[0] ?? device;
          }
          return {
            status: 200,
            body: {
              device: await deviceResponse(tx, updatedDevice, family, now),
              forceLock: forceLockDto(updatedDevice),
              serverTime: now.toISOString(),
            },
          };
        });
        if (changed) events.publish(c.req.param("deviceId"), "force_unlock");
        return result;
      },
    );
  });

  app.get("/api/family/devices", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const family = await loadFamilyByParent(db, auth.parent.id, now);
    if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
    await expireAllUnlocks(db, now);
    const deviceRows = await loadActiveDevices(db, family.id);
    const summaries = [];
    for (const device of deviceRows) {
      summaries.push(await buildDeviceSummary(db, device, family, deviceRows, now));
    }
    return headerJson(c, { devices: summaries, serverTime: now.toISOString() });
  });

  app.get("/api/family/devices/:deviceId", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const family = await loadFamilyByParent(db, auth.parent.id, now);
    if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
    await expireAllUnlocks(db, now);
    const deviceRows = await db
      .select()
      .from(devices)
      .where(
        and(
          eq(devices.id, c.req.param("deviceId")),
          eq(devices.familyId, family.id),
          isNull(devices.unboundAt),
        ),
      )
      .limit(1);
    const device = deviceRows[0];
    if (!device) fail(404, "NOT_FOUND", "设备不存在");
    const deviceList = await loadActiveDevices(db, family.id);
    const summary = await buildDeviceSummary(db, device, family, deviceList, now);
    const activeUnlock = await loadActiveUnlock(db, device.id, now);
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
      device: summary,
      today: summary.today,
      activeUnlock: activeUnlock ? unlockDto(activeUnlock) : null,
      unlockHistory: historyRows.map(unlockDto),
    });
  });

  app.delete("/api/family/devices/:deviceId", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      db,
      { identity: auth.parent.id, key, body: {}, required: true },
      async () => {
        const family = await loadFamilyByParent(db, auth.parent.id, now);
        if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
        const result = await db.transaction(async (tx) => {
          await expireAllUnlocks(tx, now);
          const deviceRows = await tx
            .select()
            .from(devices)
            .where(
              and(
                eq(devices.id, c.req.param("deviceId")),
                eq(devices.familyId, family.id),
                isNull(devices.unboundAt),
              ),
            )
            .for("update");
          const device = deviceRows[0];
          if (!device) fail(404, "NOT_FOUND", "设备不存在");
          const activeRows = await tx
            .select()
            .from(unlocks)
            .where(and(eq(unlocks.deviceId, device.id), eq(unlocks.status, "active")))
            .for("update");
          let revision = device.bypassRevision;
          for (const unlock of activeRows) {
            const endsAt = toDate(unlock.endsAt);
            const endedEarly = now.getTime() < endsAt.getTime() - 1000;
            await tx
              .update(unlocks)
              .set({ status: "ended", endedAt: now, endedEarly, updatedAt: now })
              .where(eq(unlocks.id, unlock.id));
            revision += 1;
          }
          await tx
            .update(devices)
            .set({ unboundAt: now, bypassRevision: revision })
            .where(eq(devices.id, device.id));
          await tx
            .update(families)
            .set({ epoch: sql`${families.epoch} + 1`, updatedAt: now })
            .where(eq(families.id, family.id));
          return { deviceId: device.id, unboundAt: now.toISOString() };
        });
        events.publish(result.deviceId, "unbind");
        return {
          status: 200,
          body: { ok: true, deviceId: result.deviceId, unboundAt: result.unboundAt },
        };
      },
    );
  });
}
