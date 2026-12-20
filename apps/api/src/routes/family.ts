import {
  AGE_TIERS,
  type AgeTier,
  FACTORY_RULES,
  FREE_PRESETS,
  MODES,
  type Mode,
  RULE_FIELDS,
  type RuleParams,
  validateRules,
} from "@quiz-pause/shared";
import type { Handler, Hono } from "hono";
import type { Db } from "../db";
import { fail, validationFailed } from "../errors";
import {
  buildDeviceSummary,
  buildFamilyDto,
  buildManagedAppsDto,
  bumpFamilyEpoch,
  type DeviceRow,
  deviceEffectList,
  expireAllUnlocks,
  type FamilyRow,
  loadActiveDevices,
  loadActiveUnlock,
  loadFamilyByParent,
  rulesDto,
  storedRules,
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
import { isNonEmptyString, isRecord, randomId } from "../util";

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

export function registerFamilyRoutes(app: Hono<AppEnv>, sql: Db): void {
  app.post("/api/family", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
    const body = await readJsonBody(c);
    const errors: string[] = [];
    const ageTier = parseAgeTier(body.ageTier, errors);
    const childNickname =
      body.childNickname === undefined ? null : parseNickname(body.childNickname, errors);
    if (errors.length > 0) validationFailed("请求参数校验失败", errors);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      sql,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        const existing = await loadFamilyByParent(sql, auth.parent.id, now);
        if (existing) fail(409, "FAMILY_EXISTS", "每个家长账号只能创建一个家庭");
        const familyId = randomId("fam");
        const inserted = await sql<FamilyRow[]>`
          INSERT INTO families
            (id, parent_id, child_nickname, age_tier, membership_plan, membership_active,
             membership_expires_at, membership_updated_at, mode, stored_rules, epoch, created_at, updated_at)
          VALUES
            (${familyId}, ${auth.parent.id}, ${childNickname}, ${ageTier}, 'free', false, null,
             ${now}, 'challenge', ${JSON.stringify(FACTORY_RULES)}::jsonb, 1, ${now}, ${now})
          RETURNING *
        `;
        const family = inserted[0];
        if (!family) throw new Error("family insert failed");
        return { status: 201, body: await buildFamilyDto(sql, family, now) };
      },
    );
  });

  app.get("/api/family", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
    const family = await loadFamilyByParent(sql, auth.parent.id, now);
    if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
    return headerJson(c, await buildFamilyDto(sql, family, now));
  });

  const updateFamily: Handler<AppEnv> = async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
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
      sql,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        const family = await loadFamilyByParent(sql, auth.parent.id, now);
        if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
        const nickname = nextNickname === undefined ? family.child_nickname : nextNickname;
        const ageTier = nextAgeTier === undefined ? family.age_tier : nextAgeTier;
        const nicknameChanged = nickname !== family.child_nickname;
        const ageChanged = ageTier !== family.age_tier;
        let updated = family;
        if (nicknameChanged || ageChanged) {
          const rows = await sql<FamilyRow[]>`
            UPDATE families
            SET child_nickname = ${nickname},
                age_tier = ${ageTier},
                epoch = epoch + ${ageChanged ? 1 : 0},
                updated_at = ${now}
            WHERE id = ${family.id}
            RETURNING *
          `;
          updated = rows[0] ?? family;
        }
        return { status: 200, body: await buildFamilyDto(sql, updated, now) };
      },
    );
  };
  app.put("/api/family", updateFamily);
  app.patch("/api/family", updateFamily);

  app.get("/api/family/rules", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
    const family = await loadFamilyByParent(sql, auth.parent.id, now);
    if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
    return headerJson(c, rulesDto(family));
  });

  app.put("/api/family/rules", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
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
      sql,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        const family = await loadFamilyByParent(sql, auth.parent.id, now);
        if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
        const targetMode = requestedMode ?? family.mode;
        let nextStored: RuleParams;
        if (!family.membership_active) {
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
          const rows = await sql<FamilyRow[]>`
            UPDATE families
            SET mode = ${targetMode},
                stored_rules = ${JSON.stringify(nextStored)}::jsonb,
                epoch = epoch + 1,
                updated_at = ${now}
            WHERE id = ${family.id}
            RETURNING *
          `;
          updated = rows[0] ?? family;
        }
        const devices = await loadActiveDevices(sql, family.id);
        return {
          status: 200,
          body: {
            rules: rulesDto(updated),
            epoch: updated.epoch,
            devices: deviceEffectList(devices, now),
            serverTime: now.toISOString(),
          },
        };
      },
    );
  });

  app.get("/api/family/managed-apps", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
    const family = await loadFamilyByParent(sql, auth.parent.id, now);
    if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
    return headerJson(c, await buildManagedAppsDto(sql, family));
  });

  app.put("/api/family/managed-apps", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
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
      sql,
      { identity: auth.parent.id, key, body, required: true },
      async () => {
        const family = await loadFamilyByParent(sql, auth.parent.id, now);
        if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
        if (!family.membership_active) {
          fail(403, "MEMBERSHIP_REQUIRED", "开通会员后可自定义受管应用。", {
            feature: "custom-apps",
          });
        }
        const existingRows = await sql<Array<{ package_name: string; display_name: string }>>`
          SELECT package_name, display_name FROM family_managed_apps
          WHERE family_id = ${family.id}
          ORDER BY sort_order ASC, package_name ASC
        `;
        const existing = existingRows.map((row) => ({
          packageName: row.package_name,
          displayName: row.display_name,
        }));
        const changed = JSON.stringify(existing) !== JSON.stringify(normalized);
        let updated = family;
        if (changed) {
          updated = await sql.begin(async (tx) => {
            await tx`DELETE FROM family_managed_apps WHERE family_id = ${family.id}`;
            for (const [index, app] of normalized.entries()) {
              await tx`
                INSERT INTO family_managed_apps (family_id, package_name, display_name, sort_order)
                VALUES (${family.id}, ${app.packageName}, ${app.displayName}, ${index})
              `;
            }
            return bumpFamilyEpoch(tx, family.id, now);
          });
        }
        const devices = await loadActiveDevices(sql, family.id);
        const managedApps = await buildManagedAppsDto(sql, updated);
        return {
          status: 200,
          body: {
            managedApps,
            epoch: updated.epoch,
            devices: deviceEffectList(devices, now),
            serverTime: now.toISOString(),
          },
        };
      },
    );
  });

  app.get("/api/family/devices", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
    const family = await loadFamilyByParent(sql, auth.parent.id, now);
    if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
    await expireAllUnlocks(sql, now);
    const devices = await loadActiveDevices(sql, family.id);
    const summaries = [];
    for (const device of devices) {
      summaries.push(await buildDeviceSummary(sql, device, family, devices, now));
    }
    return headerJson(c, { devices: summaries, serverTime: now.toISOString() });
  });

  app.get("/api/family/devices/:deviceId", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
    const family = await loadFamilyByParent(sql, auth.parent.id, now);
    if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
    await expireAllUnlocks(sql, now);
    const deviceRows = await sql<DeviceRow[]>`
      SELECT * FROM devices
      WHERE id = ${c.req.param("deviceId")} AND family_id = ${family.id} AND unbound_at IS NULL
    `;
    const device = deviceRows[0];
    if (!device) fail(404, "NOT_FOUND", "设备不存在");
    const devices = await loadActiveDevices(sql, family.id);
    const summary = await buildDeviceSummary(sql, device, family, devices, now);
    const activeUnlock = await loadActiveUnlock(sql, device.id, now);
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
      device: summary,
      today: summary.today,
      activeUnlock: activeUnlock ? unlockDto(activeUnlock) : null,
      unlockHistory: historyRows.map(unlockDto),
    });
  });

  app.delete("/api/family/devices/:deviceId", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
    const key = readIdempotencyKey(c, true);
    return runWithIdempotency(
      c,
      sql,
      { identity: auth.parent.id, key, body: {}, required: true },
      async () => {
        const family = await loadFamilyByParent(sql, auth.parent.id, now);
        if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
        const result = await sql.begin(async (tx) => {
          await expireAllUnlocks(tx, now);
          const deviceRows = await tx<DeviceRow[]>`
            SELECT * FROM devices
            WHERE id = ${c.req.param("deviceId")} AND family_id = ${family.id} AND unbound_at IS NULL
            FOR UPDATE
          `;
          const device = deviceRows[0];
          if (!device) fail(404, "NOT_FOUND", "设备不存在");
          const activeRows = await tx<UnlockRow[]>`
            SELECT * FROM unlocks
            WHERE device_id = ${device.id} AND status = 'active'
            FOR UPDATE
          `;
          let revision = device.bypass_revision;
          for (const unlock of activeRows) {
            const endsAt = toDate(unlock.ends_at);
            const endedEarly = now.getTime() < endsAt.getTime() - 1000;
            await tx`
              UPDATE unlocks
              SET status = 'ended', ended_at = ${now}, ended_early = ${endedEarly}, updated_at = ${now}
              WHERE id = ${unlock.id}
            `;
            revision += 1;
          }
          await tx`
            UPDATE devices
            SET unbound_at = ${now}, bypass_revision = ${revision}
            WHERE id = ${device.id}
          `;
          await tx`
            UPDATE families
            SET epoch = epoch + 1, updated_at = ${now}
            WHERE id = ${family.id}
          `;
          return { deviceId: device.id, unboundAt: now.toISOString() };
        });
        return {
          status: 200,
          body: { ok: true, deviceId: result.deviceId, unboundAt: result.unboundAt },
        };
      },
    );
  });
}
