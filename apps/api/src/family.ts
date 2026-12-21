import {
  type DeviceConfigSnapshot,
  type DeviceForceLockDto,
  type DeviceRuntimeSummaryDto,
  type DeviceSummaryDto,
  type FamilyDto,
  FREE_PRESETS,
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
import { and, asc, desc, eq, gt, isNotNull, isNull, lte, sql } from "drizzle-orm";

import type { Queryable } from "./db";
import {
  deviceDailyLedgers,
  devices,
  families,
  familyManagedApps,
  managedAppsBuiltin,
  parents,
  unlocks,
} from "./schema";
import { toDate, toIso } from "./time";
import { isRecord } from "./util";

export type ParentRow = typeof parents.$inferSelect;
export type FamilyRow = typeof families.$inferSelect;
export type DeviceRow = typeof devices.$inferSelect;
export type LedgerRow = typeof deviceDailyLedgers.$inferSelect;
export type UnlockRow = typeof unlocks.$inferSelect;

export const ONLINE_WINDOW_MS = 10000;

export function parentDto(row: ParentRow): ParentDto {
  return {
    id: row.id,
    displayName: row.displayName,
    createdAt: toIso(row.createdAt),
  };
}

export function membershipDto(family: FamilyRow): MembershipDto {
  return {
    plan: family.membershipPlan,
    active: family.membershipActive,
    expiresAt: family.membershipExpiresAt ? toIso(family.membershipExpiresAt) : null,
    updatedAt: toIso(family.membershipUpdatedAt),
  };
}

export function storedRules(family: FamilyRow): RuleParams {
  return mergeRuleParams(
    isRecord(family.storedRules) ? (family.storedRules as Partial<RuleParams>) : null,
  );
}

export function effectiveRules(family: FamilyRow): RuleParams {
  return family.membershipActive ? storedRules(family) : { ...FREE_PRESETS[family.mode] };
}

export function rulesDto(family: FamilyRow): RulesDto {
  const rules = effectiveRules(family);
  const editable = family.membershipActive;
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
  const rows = await db.select().from(parents).where(eq(parents.id, parentId)).limit(1);
  return rows[0] ?? null;
}

async function expireMembershipRow(
  db: Queryable,
  family: FamilyRow,
  now: Date,
): Promise<FamilyRow> {
  if (
    family.membershipPlan === "member" &&
    family.membershipActive &&
    family.membershipExpiresAt !== null &&
    toDate(family.membershipExpiresAt).getTime() <= now.getTime()
  ) {
    const rows = await db
      .update(families)
      .set({
        membershipActive: false,
        membershipUpdatedAt: now,
        epoch: sql`${families.epoch} + 1`,
        updatedAt: now,
      })
      .where(eq(families.id, family.id))
      .returning();
    return rows[0] ?? family;
  }
  return family;
}

export async function loadFamilyByParent(
  db: Queryable,
  parentId: string,
  now: Date,
): Promise<FamilyRow | null> {
  const rows = await db.select().from(families).where(eq(families.parentId, parentId)).limit(1);
  const family = rows[0];
  if (!family) return null;
  return expireMembershipRow(db, family, now);
}

export async function loadFamilyById(
  db: Queryable,
  familyId: string,
  now: Date,
): Promise<FamilyRow | null> {
  const rows = await db.select().from(families).where(eq(families.id, familyId)).limit(1);
  const family = rows[0];
  if (!family) return null;
  return expireMembershipRow(db, family, now);
}

export async function expireAllMemberships(db: Queryable, now: Date): Promise<void> {
  await db
    .update(families)
    .set({
      membershipActive: false,
      membershipUpdatedAt: now,
      epoch: sql`${families.epoch} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(families.membershipPlan, "member"),
        eq(families.membershipActive, true),
        isNotNull(families.membershipExpiresAt),
        lte(families.membershipExpiresAt, now),
      ),
    );
}

export async function expireAllUnlocks(db: Queryable, now: Date): Promise<void> {
  await db
    .update(unlocks)
    .set({
      status: "expired",
      endedAt: sql`${unlocks.endsAt}`,
      endedEarly: false,
      updatedAt: now,
    })
    .where(and(eq(unlocks.status, "active"), lte(unlocks.endsAt, now)));
}

export function deviceIsOnline(device: DeviceRow, now: Date): boolean {
  if (!device.lastSeenAt) return false;
  return now.getTime() - toDate(device.lastSeenAt).getTime() <= ONLINE_WINDOW_MS;
}

export async function loadActiveDevices(db: Queryable, familyId: string): Promise<DeviceRow[]> {
  return db
    .select()
    .from(devices)
    .where(and(eq(devices.familyId, familyId), isNull(devices.unboundAt)))
    .orderBy(asc(devices.boundAt), asc(devices.boundSeq));
}

export function isGuardedDevice(
  device: DeviceRow,
  orderedDevices: DeviceRow[],
  membershipActive: boolean,
): boolean {
  if (membershipActive) return true;
  return orderedDevices[0]?.id === device.id;
}

export function forceLockDto(device: DeviceRow): DeviceForceLockDto {
  return {
    revision: device.forceLockRevision,
    active: device.forceLockActive,
    lockId: device.forceLockId,
    startedAt: device.forceLockStartedAt ? toIso(device.forceLockStartedAt) : null,
  };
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
    deviceId: row.deviceId,
    familyId: row.familyId,
    status: row.status,
    minutes: row.minutes,
    startedAt: toIso(row.startedAt),
    endsAt: toIso(row.endsAt),
    endedAt: row.endedAt ? toIso(row.endedAt) : null,
    endedEarly: row.endedEarly,
    createdByParentId: row.createdByParentId,
    extensionCount: row.extensionCount,
  };
}

export async function loadActiveUnlock(
  db: Queryable,
  deviceId: string,
  now: Date,
): Promise<UnlockRow | null> {
  const rows = await db
    .select()
    .from(unlocks)
    .where(
      and(eq(unlocks.deviceId, deviceId), eq(unlocks.status, "active"), gt(unlocks.endsAt, now)),
    )
    .orderBy(desc(unlocks.startedAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function loadLatestLedger(db: Queryable, deviceId: string): Promise<LedgerRow | null> {
  const rows = await db
    .select()
    .from(deviceDailyLedgers)
    .where(eq(deviceDailyLedgers.deviceId, deviceId))
    .orderBy(desc(deviceDailyLedgers.day))
    .limit(1);
  return rows[0] ?? null;
}

export async function loadLedger(
  db: Queryable,
  deviceId: string,
  day: string,
): Promise<LedgerRow | null> {
  const rows = await db
    .select()
    .from(deviceDailyLedgers)
    .where(and(eq(deviceDailyLedgers.deviceId, deviceId), eq(deviceDailyLedgers.day, day)))
    .limit(1);
  return rows[0] ?? null;
}

export async function ensureLedger(
  db: Queryable,
  deviceId: string,
  day: string,
  now: Date,
): Promise<LedgerRow> {
  await db
    .insert(deviceDailyLedgers)
    .values({ deviceId, day, updatedAt: now })
    .onConflictDoNothing({ target: [deviceDailyLedgers.deviceId, deviceDailyLedgers.day] });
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
  const remainingSeconds = Math.max(0, allowedSeconds - ledger.watchedSeconds);
  return {
    day: ledger.day,
    watchedSeconds: ledger.watchedSeconds,
    parentSeconds: ledger.parentSeconds,
    allowedSeconds,
    remainingSeconds,
    continuousSeconds: ledger.continuousSeconds,
    k: ledger.k,
    locked: ledger.locked,
    lockReason: ledger.lockReason,
    gateOpen: ledger.gateOpen,
    gateSuspended: ledger.gateSuspended,
    restActive: ledger.restActive,
    restEndsAt: ledger.restEndsAt ? toIso(ledger.restEndsAt) : null,
    gateTriggers: ledger.gateTriggers,
    attempts: ledger.attempts,
    correctAnswers: ledger.correctAnswers,
    firstTryCorrect: ledger.firstTryCorrect,
    rewardMinutes: ledger.rewardMinutes,
    reminderCount: ledger.reminderCount,
    lockEvents: ledger.lockEvents,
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
  const guarded = isGuardedDevice(device, orderedDevices, family.membershipActive);
  return {
    id: device.id,
    name: device.name,
    model: device.model,
    androidVersion: device.androidVersion,
    appVersion: device.appVersion,
    boundAt: toIso(device.boundAt),
    lastSeenAt: device.lastSeenAt ? toIso(device.lastSeenAt) : null,
    online: deviceIsOnline(device, now),
    guardStatus: device.guardStatus ?? null,
    guarded,
    suspendReason: guarded ? null : "membership_expired",
    appliedEpoch: device.appliedEpoch,
    strictLockEnabled: device.strictLockEnabled,
    forceLock: forceLockDto(device),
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
  const deviceRows = await loadActiveDevices(db, family.id);
  const deviceDtos: DeviceSummaryDto[] = [];
  for (const device of deviceRows) {
    deviceDtos.push(await buildDeviceSummary(db, device, family, deviceRows, now));
  }
  return {
    id: family.id,
    childNickname: family.childNickname,
    ageTier: family.ageTier,
    membership: membershipDto(family),
    mode: family.mode,
    rules: effectiveRules(family),
    epoch: family.epoch,
    createdAt: toIso(family.createdAt),
    updatedAt: toIso(family.updatedAt),
    devices: deviceDtos,
  };
}

export function deviceEffectList(deviceRows: DeviceRow[], now: Date): RuleDeviceEffectDto[] {
  return deviceRows.map((device) => {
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
  const rows = await db
    .select({
      packageName: managedAppsBuiltin.packageName,
      displayName: managedAppsBuiltin.displayName,
    })
    .from(managedAppsBuiltin)
    .where(eq(managedAppsBuiltin.enabled, true))
    .orderBy(asc(managedAppsBuiltin.sortOrder), asc(managedAppsBuiltin.id));
  return rows.map((row) => ({
    packageName: row.packageName,
    displayName: row.displayName,
    source: "builtin" as const,
  }));
}

export async function loadFamilyCustomApps(
  db: Queryable,
  familyId: string,
): Promise<ManagedAppDto[]> {
  const rows = await db
    .select({
      packageName: familyManagedApps.packageName,
      displayName: familyManagedApps.displayName,
    })
    .from(familyManagedApps)
    .where(eq(familyManagedApps.familyId, familyId))
    .orderBy(asc(familyManagedApps.sortOrder), asc(familyManagedApps.packageName));
  return rows.map((row) => ({
    packageName: row.packageName,
    displayName: row.displayName,
    source: "custom" as const,
  }));
}

export async function buildManagedAppsDto(
  db: Queryable,
  family: FamilyRow,
): Promise<ManagedAppsDto> {
  const builtin = await loadBuiltinManagedApps(db);
  const custom = await loadFamilyCustomApps(db, family.id);
  const editable = family.membershipActive;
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
  const guarded = isGuardedDevice(device, orderedDevices, family.membershipActive);
  const remainingSeconds = activeUnlock
    ? Math.max(0, Math.ceil((toDate(activeUnlock.endsAt).getTime() - now.getTime()) / 1000))
    : 0;
  return {
    serverTime: now.toISOString(),
    epoch: family.epoch,
    device: {
      id: device.id,
      name: device.name,
      guarded,
      suspendReason: guarded ? null : "membership_expired",
      boundAt: toIso(device.boundAt),
      strictLockEnabled: device.strictLockEnabled,
    },
    family: {
      id: family.id,
      childNickname: family.childNickname,
      ageTier: family.ageTier,
      membership: membershipDto(family),
    },
    mode: family.mode,
    rules,
    customRulesActive: family.membershipActive,
    managedApps: managedAppsDto.effective,
    bypass: {
      revision: device.bypassRevision,
      active: Boolean(activeUnlock),
      unlockId: activeUnlock?.id ?? null,
      startedAt: activeUnlock ? toIso(activeUnlock.startedAt) : null,
      endsAt: activeUnlock ? toIso(activeUnlock.endsAt) : null,
      remainingSeconds,
      grantedMinutes: activeUnlock ? activeUnlock.minutes : null,
    },
    forceLock: forceLockDto(device),
    today: ledger ? ledgerSummary(ledger, family, rules) : null,
  };
}

export async function bumpFamilyEpoch(
  db: Queryable,
  familyId: string,
  now: Date,
): Promise<FamilyRow> {
  const rows = await db
    .update(families)
    .set({ epoch: sql`${families.epoch} + 1`, updatedAt: now })
    .where(eq(families.id, familyId))
    .returning();
  const row = rows[0];
  if (!row) throw new Error("family missing for epoch bump");
  return row;
}

export async function bumpAllFamiliesEpoch(db: Queryable, now: Date): Promise<void> {
  await db.update(families).set({ epoch: sql`${families.epoch} + 1`, updatedAt: now });
}
