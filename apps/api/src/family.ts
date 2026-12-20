import {
  type AgeTier,
  type DeviceConfigSnapshot,
  type DeviceRuntimeSummaryDto,
  type DeviceSummaryDto,
  type FamilyDto,
  FREE_PRESETS,
  type LockReason,
  type ManagedAppDto,
  type ManagedAppsDto,
  type MembershipDto,
  type Mode,
  mergeRuleParams,
  type ParentDto,
  type RuleDeviceEffectDto,
  type RuleParams,
  type RulesDto,
  validateRules,
} from "@quiz-pause/shared";
import type { Queryable } from "./db";
import { toDate, toIso } from "./time";
import { isRecord } from "./util";

export interface ParentRow {
  id: string;
  dev_user_id: string;
  display_name: string;
  created_at: Date | string;
}

export interface FamilyRow {
  id: string;
  parent_id: string;
  child_nickname: string | null;
  age_tier: AgeTier;
  membership_plan: "free" | "member";
  membership_active: boolean;
  membership_expires_at: Date | string | null;
  membership_updated_at: Date | string;
  mode: Mode;
  stored_rules: unknown;
  epoch: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface DeviceRow {
  id: string;
  family_id: string;
  installation_id: string;
  name: string;
  model: string | null;
  android_version: string | null;
  app_version: string | null;
  bound_at: Date | string;
  last_seen_at: Date | string | null;
  unbound_at: Date | string | null;
  token_hash: string | null;
  applied_epoch: number | null;
  bypass_revision: number;
  created_at: Date | string;
}

export interface LedgerRow {
  device_id: string;
  day: string;
  watched_seconds: number;
  parent_seconds: number;
  k: number;
  continuous_seconds: number;
  wrong_streak: number;
  gate_open: boolean;
  gate_suspended: boolean;
  rest_active: boolean;
  rest_ends_at: Date | string | null;
  locked: boolean;
  lock_reason: LockReason | null;
  gate_triggers: number;
  attempts: number;
  correct_answers: number;
  first_try_correct: number;
  reward_minutes: number;
  reminder_count: number;
  lock_events: number;
  updated_at: Date | string;
}

export interface UnlockRow {
  id: string;
  device_id: string;
  family_id: string;
  status: "active" | "expired" | "ended";
  minutes: number;
  started_at: Date | string;
  ends_at: Date | string;
  ended_at: Date | string | null;
  ended_early: boolean;
  created_by_parent_id: string;
  extension_count: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export const ONLINE_WINDOW_MS = 10000;

export function parentDto(row: ParentRow): ParentDto {
  return {
    id: row.id,
    displayName: row.display_name,
    createdAt: toIso(row.created_at),
  };
}

export function membershipDto(family: FamilyRow): MembershipDto {
  return {
    plan: family.membership_plan,
    active: family.membership_active,
    expiresAt: family.membership_expires_at ? toIso(family.membership_expires_at) : null,
    updatedAt: toIso(family.membership_updated_at),
  };
}

export function storedRules(family: FamilyRow): RuleParams {
  return mergeRuleParams(
    isRecord(family.stored_rules) ? (family.stored_rules as Partial<RuleParams>) : null,
  );
}

export function effectiveRules(family: FamilyRow): RuleParams {
  return family.membership_active ? storedRules(family) : { ...FREE_PRESETS[family.mode] };
}

export function rulesDto(family: FamilyRow): RulesDto {
  const rules = effectiveRules(family);
  const editable = family.membership_active;
  return {
    mode: family.mode,
    rules,
    storedRules: storedRules(family),
    presets: { challenge: { ...FREE_PRESETS.challenge }, gentle: { ...FREE_PRESETS.gentle } },
    editable,
    customRulesActive: editable,
    validation: validateRules(rules),
    epoch: family.epoch,
  };
}

export async function loadParent(db: Queryable, parentId: string): Promise<ParentRow | null> {
  const rows = await db<ParentRow[]>`SELECT * FROM parents WHERE id = ${parentId}`;
  return rows[0] ?? null;
}

async function expireMembershipRow(
  db: Queryable,
  family: FamilyRow,
  now: Date,
): Promise<FamilyRow> {
  if (
    family.membership_plan === "member" &&
    family.membership_active &&
    family.membership_expires_at !== null &&
    toDate(family.membership_expires_at).getTime() <= now.getTime()
  ) {
    const rows = await db<FamilyRow[]>`
      UPDATE families
      SET membership_active = false,
          membership_updated_at = ${now},
          epoch = epoch + 1,
          updated_at = ${now}
      WHERE id = ${family.id}
      RETURNING *
    `;
    return rows[0] ?? family;
  }
  return family;
}

export async function loadFamilyByParent(
  db: Queryable,
  parentId: string,
  now: Date,
): Promise<FamilyRow | null> {
  const rows = await db<FamilyRow[]>`SELECT * FROM families WHERE parent_id = ${parentId}`;
  const family = rows[0];
  if (!family) return null;
  return expireMembershipRow(db, family, now);
}

export async function loadFamilyById(
  db: Queryable,
  familyId: string,
  now: Date,
): Promise<FamilyRow | null> {
  const rows = await db<FamilyRow[]>`SELECT * FROM families WHERE id = ${familyId}`;
  const family = rows[0];
  if (!family) return null;
  return expireMembershipRow(db, family, now);
}

export async function expireAllMemberships(db: Queryable, now: Date): Promise<void> {
  await db`
    UPDATE families
    SET membership_active = false,
        membership_updated_at = ${now},
        epoch = epoch + 1,
        updated_at = ${now}
    WHERE membership_plan = 'member'
      AND membership_active = true
      AND membership_expires_at IS NOT NULL
      AND membership_expires_at <= ${now}
  `;
}

export async function expireAllUnlocks(db: Queryable, now: Date): Promise<void> {
  await db`
    UPDATE unlocks
    SET status = 'expired',
        ended_at = ends_at,
        ended_early = false,
        updated_at = ${now}
    WHERE status = 'active'
      AND ends_at <= ${now}
  `;
}

export function deviceIsOnline(device: DeviceRow, now: Date): boolean {
  if (!device.last_seen_at) return false;
  return now.getTime() - toDate(device.last_seen_at).getTime() <= ONLINE_WINDOW_MS;
}

export async function loadActiveDevices(db: Queryable, familyId: string): Promise<DeviceRow[]> {
  return db<DeviceRow[]>`
    SELECT * FROM devices
    WHERE family_id = ${familyId} AND unbound_at IS NULL
    ORDER BY bound_at ASC, bound_seq ASC
  `;
}

export function isGuardedDevice(
  device: DeviceRow,
  orderedDevices: DeviceRow[],
  membershipActive: boolean,
): boolean {
  if (membershipActive) return true;
  return orderedDevices[0]?.id === device.id;
}

export function unlockDto(row: UnlockRow): {
  id: string;
  deviceId: string;
  familyId: string;
  status: "active" | "expired" | "ended";
  minutes: number;
  startedAt: string;
  endsAt: string;
  endedAt: string | null;
  endedEarly: boolean;
  createdByParentId: string;
  extensionCount: number;
} {
  return {
    id: row.id,
    deviceId: row.device_id,
    familyId: row.family_id,
    status: row.status,
    minutes: row.minutes,
    startedAt: toIso(row.started_at),
    endsAt: toIso(row.ends_at),
    endedAt: row.ended_at ? toIso(row.ended_at) : null,
    endedEarly: row.ended_early,
    createdByParentId: row.created_by_parent_id,
    extensionCount: row.extension_count,
  };
}

export async function loadActiveUnlock(
  db: Queryable,
  deviceId: string,
  now: Date,
): Promise<UnlockRow | null> {
  const rows = await db<UnlockRow[]>`
    SELECT * FROM unlocks
    WHERE device_id = ${deviceId}
      AND status = 'active'
      AND ends_at > ${now}
    ORDER BY started_at DESC
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function loadLatestLedger(db: Queryable, deviceId: string): Promise<LedgerRow | null> {
  const rows = await db<LedgerRow[]>`
    SELECT device_id, day::text AS day, watched_seconds, parent_seconds, k,
           continuous_seconds, wrong_streak, gate_open, gate_suspended, rest_active,
           rest_ends_at, locked, lock_reason, gate_triggers, attempts, correct_answers,
           first_try_correct, reward_minutes, reminder_count, lock_events, updated_at
    FROM device_daily_ledgers
    WHERE device_id = ${deviceId}
    ORDER BY day DESC
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function loadLedger(
  db: Queryable,
  deviceId: string,
  day: string,
): Promise<LedgerRow | null> {
  const rows = await db<LedgerRow[]>`
    SELECT device_id, day::text AS day, watched_seconds, parent_seconds, k,
           continuous_seconds, wrong_streak, gate_open, gate_suspended, rest_active,
           rest_ends_at, locked, lock_reason, gate_triggers, attempts, correct_answers,
           first_try_correct, reward_minutes, reminder_count, lock_events, updated_at
    FROM device_daily_ledgers
    WHERE device_id = ${deviceId} AND day = ${day}::date
  `;
  return rows[0] ?? null;
}

export async function ensureLedger(
  db: Queryable,
  deviceId: string,
  day: string,
  now: Date,
): Promise<LedgerRow> {
  await db`
    INSERT INTO device_daily_ledgers (device_id, day, updated_at)
    VALUES (${deviceId}, ${day}::date, ${now})
    ON CONFLICT (device_id, day) DO NOTHING
  `;
  const ledger = await loadLedger(db, deviceId, day);
  if (!ledger) throw new Error("ledger missing after ensure");
  return ledger;
}

export function maxAllowedMinutes(mode: Mode, rules: RuleParams, k: number): number {
  if (mode === "gentle") return Math.max(0, rules.H);
  return Math.max(0, Math.min(rules.D + k * rules.B, rules.H));
}

export function ledgerSummary(
  ledger: LedgerRow,
  family: FamilyRow,
  rules: RuleParams,
): DeviceRuntimeSummaryDto {
  const allowedMinutes = maxAllowedMinutes(family.mode, rules, ledger.k);
  const allowedSeconds = allowedMinutes * 60;
  const remainingSeconds = Math.max(0, allowedSeconds - ledger.watched_seconds);
  return {
    day: ledger.day,
    watchedSeconds: ledger.watched_seconds,
    parentSeconds: ledger.parent_seconds,
    allowedSeconds,
    remainingSeconds,
    continuousSeconds: ledger.continuous_seconds,
    k: ledger.k,
    locked: ledger.locked,
    lockReason: ledger.lock_reason,
    gateOpen: ledger.gate_open,
    gateSuspended: ledger.gate_suspended,
    restActive: ledger.rest_active,
    restEndsAt: ledger.rest_ends_at ? toIso(ledger.rest_ends_at) : null,
    gateTriggers: ledger.gate_triggers,
    attempts: ledger.attempts,
    correctAnswers: ledger.correct_answers,
    firstTryCorrect: ledger.first_try_correct,
    rewardMinutes: ledger.reward_minutes,
    reminderCount: ledger.reminder_count,
    lockEvents: ledger.lock_events,
  };
}

export async function buildDeviceSummary(
  db: Queryable,
  device: DeviceRow,
  family: FamilyRow,
  orderedDevices: DeviceRow[],
  now: Date,
): Promise<DeviceSummaryDto> {
  const rules = effectiveRules(family);
  const ledger = await loadLatestLedger(db, device.id);
  const activeUnlock = await loadActiveUnlock(db, device.id, now);
  const guarded = isGuardedDevice(device, orderedDevices, family.membership_active);
  return {
    id: device.id,
    name: device.name,
    model: device.model,
    androidVersion: device.android_version,
    appVersion: device.app_version,
    boundAt: toIso(device.bound_at),
    lastSeenAt: device.last_seen_at ? toIso(device.last_seen_at) : null,
    online: deviceIsOnline(device, now),
    guarded,
    suspendReason: guarded ? null : "membership_expired",
    appliedEpoch: device.applied_epoch,
    today: ledger ? ledgerSummary(ledger, family, rules) : null,
    activeUnlock: activeUnlock ? unlockDto(activeUnlock) : null,
  };
}

export async function buildFamilyDto(
  db: Queryable,
  family: FamilyRow,
  now: Date,
): Promise<FamilyDto> {
  await expireAllUnlocks(db, now);
  const devices = await loadActiveDevices(db, family.id);
  const deviceDtos: DeviceSummaryDto[] = [];
  for (const device of devices) {
    deviceDtos.push(await buildDeviceSummary(db, device, family, devices, now));
  }
  return {
    id: family.id,
    childNickname: family.child_nickname,
    ageTier: family.age_tier,
    membership: membershipDto(family),
    mode: family.mode,
    rules: effectiveRules(family),
    epoch: family.epoch,
    createdAt: toIso(family.created_at),
    updatedAt: toIso(family.updated_at),
    devices: deviceDtos,
  };
}

export function deviceEffectList(devices: DeviceRow[], now: Date): RuleDeviceEffectDto[] {
  return devices.map((device) => {
    const online = deviceIsOnline(device, now);
    return {
      deviceId: device.id,
      online,
      applied: online ? "immediate" : "on-sync",
      pendingSync: !online,
    };
  });
}

export async function loadBuiltinManagedApps(db: Queryable): Promise<ManagedAppDto[]> {
  const rows = await db<Array<{ package_name: string; display_name: string }>>`
    SELECT package_name, display_name
    FROM managed_apps_builtin
    WHERE enabled = true
    ORDER BY sort_order ASC, id ASC
  `;
  return rows.map((row) => ({
    packageName: row.package_name,
    displayName: row.display_name,
    source: "builtin" as const,
  }));
}

export async function loadFamilyCustomApps(
  db: Queryable,
  familyId: string,
): Promise<ManagedAppDto[]> {
  const rows = await db<Array<{ package_name: string; display_name: string }>>`
    SELECT package_name, display_name
    FROM family_managed_apps
    WHERE family_id = ${familyId}
    ORDER BY sort_order ASC, package_name ASC
  `;
  return rows.map((row) => ({
    packageName: row.package_name,
    displayName: row.display_name,
    source: "custom" as const,
  }));
}

export async function buildManagedAppsDto(
  db: Queryable,
  family: FamilyRow,
): Promise<ManagedAppsDto> {
  const builtin = await loadBuiltinManagedApps(db);
  const custom = await loadFamilyCustomApps(db, family.id);
  const editable = family.membership_active;
  let effective: ManagedAppDto[];
  if (editable) {
    const merged = new Map<string, ManagedAppDto>();
    for (const app of builtin) merged.set(app.packageName, app);
    for (const app of custom) {
      merged.set(app.packageName, {
        packageName: app.packageName,
        displayName: app.displayName,
        source: "custom",
      });
    }
    effective = Array.from(merged.values());
  } else {
    effective = builtin.map((app) => ({ ...app }));
  }
  return { builtin, custom, effective, editable };
}

export async function buildConfigSnapshot(
  db: Queryable,
  family: FamilyRow,
  device: DeviceRow,
  now: Date,
  ledgerDay?: string,
): Promise<DeviceConfigSnapshot> {
  await expireAllUnlocks(db, now);
  const orderedDevices = await loadActiveDevices(db, family.id);
  const rules = effectiveRules(family);
  const managedAppsDto = await buildManagedAppsDto(db, family);
  const ledger = ledgerDay
    ? await loadLedger(db, device.id, ledgerDay)
    : await loadLatestLedger(db, device.id);
  const activeUnlock = await loadActiveUnlock(db, device.id, now);
  const guarded = isGuardedDevice(device, orderedDevices, family.membership_active);
  const remainingSeconds = activeUnlock
    ? Math.max(0, Math.ceil((toDate(activeUnlock.ends_at).getTime() - now.getTime()) / 1000))
    : 0;
  return {
    serverTime: now.toISOString(),
    epoch: family.epoch,
    device: {
      id: device.id,
      name: device.name,
      guarded,
      suspendReason: guarded ? null : "membership_expired",
      boundAt: toIso(device.bound_at),
    },
    family: {
      id: family.id,
      childNickname: family.child_nickname,
      ageTier: family.age_tier,
      membership: membershipDto(family),
    },
    mode: family.mode,
    rules,
    customRulesActive: family.membership_active,
    managedApps: managedAppsDto.effective,
    bypass: {
      revision: device.bypass_revision,
      active: Boolean(activeUnlock),
      unlockId: activeUnlock?.id ?? null,
      startedAt: activeUnlock ? toIso(activeUnlock.started_at) : null,
      endsAt: activeUnlock ? toIso(activeUnlock.ends_at) : null,
      remainingSeconds,
      grantedMinutes: activeUnlock ? activeUnlock.minutes : null,
    },
    today: ledger ? ledgerSummary(ledger, family, rules) : null,
  };
}

export async function bumpFamilyEpoch(
  db: Queryable,
  familyId: string,
  now: Date,
): Promise<FamilyRow> {
  const rows = await db<FamilyRow[]>`
    UPDATE families
    SET epoch = epoch + 1, updated_at = ${now}
    WHERE id = ${familyId}
    RETURNING *
  `;
  const row = rows[0];
  if (!row) throw new Error("family missing for epoch bump");
  return row;
}

export async function bumpAllFamiliesEpoch(db: Queryable, now: Date): Promise<void> {
  await db`
    UPDATE families
    SET epoch = epoch + 1, updated_at = ${now}
  `;
}
