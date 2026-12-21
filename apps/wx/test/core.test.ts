import { describe, expect, test } from "bun:test";

import {
  formatHourMinute,
  formatTodayStatusCopy,
  AGE_TIER_CHOICES as SHARED_AGE_TIER_CHOICES,
  AGE_TIER_LABELS as SHARED_AGE_TIER_LABELS,
  AGE_TIERS as SHARED_AGE_TIERS,
  FACTORY_RULES as SHARED_FACTORY_RULES,
  DEVICE_NAME_MAX_LENGTH as SHARED_DEVICE_NAME_MAX_LENGTH,
  FREE_DEVICE_LIMIT as SHARED_FREE_DEVICE_LIMIT,
  FREE_PRESETS as SHARED_FREE_PRESETS,
  MODES as SHARED_MODES,
  RULE_COPY as SHARED_RULE_COPY,
  RULE_FIELDS as SHARED_RULE_FIELDS,
  RULE_LABELS as SHARED_RULE_LABELS,
  RULE_RANGES as SHARED_RULE_RANGES,
  RULE_STEP_MINUTES as SHARED_RULE_STEP_MINUTES,
  UNLOCK_DURATION_MAX_MEMBER as SHARED_UNLOCK_DURATION_MAX_MEMBER,
  UNLOCK_DURATION_MIN as SHARED_UNLOCK_DURATION_MIN,
  UNLOCK_DURATION_PRESETS as SHARED_UNLOCK_DURATION_PRESETS,
  UNLOCK_DURATION_STEP as SHARED_UNLOCK_DURATION_STEP,
  formatAnswerCorrectCopy as sharedAnswerCorrectCopy,
  formatRuleDescription as sharedRuleDescription,
  formatRuleSummary as sharedRuleSummary,
  validateDeviceName as sharedValidateDeviceName,
  validateRules as sharedValidateRules,
  validateUnlockDuration as sharedValidateUnlockDuration,
} from "@quiz-pause/shared";

import {
  APP_COPY,
  DEVICE_NAME_MAX_LENGTH,
  formatAgeTierLabel,
  formatModeName,
  formatModeNameWithSuffix,
  formatRuleDescription,
  formatRuleSummary,
  RULE_COPY,
  validateDeviceName,
} from "../src/core/copy";
import {
  ApiError,
  errorText,
  extractErrorMessages,
  mapApiError,
  parseApiError,
} from "../src/core/errors";
import {
  buildReportView,
  deriveTodayStatus,
  floorMinutes,
  formatAverageAttempts,
  formatClockFromIso,
  formatDateKeyFromIso,
  formatDateTimeFromIso,
  formatDeviceStatus,
  formatMembershipStatus,
  formatPairCode,
  formatParentAuthLine,
  formatRecentUnlockLine,
  formatReportRate,
  formatUnlockRecord,
  minutesFromSeconds,
  parseIsoMs,
} from "../src/core/format";
import { createDevUserId, createIdempotencyKey } from "../src/core/ids";
import {
  AGE_TIERS,
  FACTORY_RULES,
  FREE_DEVICE_LIMIT,
  FREE_PRESETS,
  isAgeTier,
  isMode,
  AGE_TIER_CHOICES as LOCAL_AGE_TIER_CHOICES,
  AGE_TIER_LABELS as LOCAL_AGE_TIER_LABELS,
  MODES,
  mergeRuleParams,
  RULE_FIELDS,
  RULE_LABELS,
  RULE_RANGES,
  RULE_STEP_MINUTES,
  stepUnlockMinutes,
  UNLOCK_DURATION_MAX_MEMBER,
  UNLOCK_DURATION_MIN,
  UNLOCK_DURATION_PRESETS,
  UNLOCK_DURATION_STEP,
  validateRules,
  validateUnlockDuration,
} from "../src/core/rules";
import type {
  DeviceRuntimeSummaryDto,
  DeviceSummaryDto,
  FamilyDto,
  ReportDeviceDto,
  TodayReportResponse,
  UnlockRecordDto,
} from "../src/core/types";

const OFFSET_CN = 480;

function unlockRecord(overrides: Partial<UnlockRecordDto> = {}): UnlockRecordDto {
  return {
    id: "unl_1",
    deviceId: "dev_1",
    familyId: "fam_1",
    status: "active",
    minutes: 30,
    startedAt: "2026-12-20T12:00:00.000Z",
    endsAt: "2026-12-20T12:30:00.000Z",
    endedAt: null,
    endedEarly: false,
    createdByParentId: "par_1",
    extensionCount: 0,
    ...overrides,
  };
}

function today(overrides: Partial<DeviceRuntimeSummaryDto> = {}): DeviceRuntimeSummaryDto {
  return {
    day: "2026-12-20",
    watchedSeconds: 720,
    parentSeconds: 0,
    allowedSeconds: 1200,
    remainingSeconds: 480,
    continuousSeconds: 0,
    k: 0,
    locked: false,
    lockReason: null,
    gateOpen: false,
    gateSuspended: false,
    restActive: false,
    restEndsAt: null,
    gateTriggers: 1,
    attempts: 2,
    correctAnswers: 1,
    firstTryCorrect: 1,
    rewardMinutes: 10,
    reminderCount: 0,
    lockEvents: 0,
    ...overrides,
  };
}

function device(overrides: Partial<DeviceSummaryDto> = {}): DeviceSummaryDto {
  return {
    id: "dev_1",
    name: "客厅电视",
    model: "BRAVIA",
    androidVersion: "11",
    appVersion: "0.1.0",
    boundAt: "2026-12-20T11:00:00.000Z",
    lastSeenAt: "2026-12-20T12:00:00.000Z",
    online: true,
    guardStatus: null,
    guarded: true,
    suspendReason: null,
    appliedEpoch: 1,
    strictLockEnabled: false,
    forceLock: { revision: 0, active: false, lockId: null, startedAt: null },
    today: null,
    activeUnlock: null,
    ...overrides,
  };
}

function family(overrides: Partial<FamilyDto> = {}): FamilyDto {
  return {
    id: "fam_1",
    childNickname: "果果",
    ageTier: "3-5",
    membership: {
      plan: "free",
      active: false,
      expiresAt: null,
      updatedAt: "2026-12-20T12:00:00.000Z",
    },
    mode: "challenge",
    rules: { ...FACTORY_RULES },
    epoch: 1,
    createdAt: "2026-12-20T11:00:00.000Z",
    updatedAt: "2026-12-20T12:00:00.000Z",
    devices: [],
    ...overrides,
  };
}

describe("pure rules module parity with @quiz-pause/shared", () => {
  test("constants match shared contract", () => {
    expect(MODES).toEqual(SHARED_MODES);
    expect(AGE_TIERS).toEqual(SHARED_AGE_TIERS);
    expect(LOCAL_AGE_TIER_CHOICES).toEqual(SHARED_AGE_TIER_CHOICES);
    expect(LOCAL_AGE_TIER_LABELS).toEqual(SHARED_AGE_TIER_LABELS);
    expect(LOCAL_AGE_TIER_CHOICES).toEqual(SHARED_AGE_TIER_CHOICES);
    expect(RULE_FIELDS).toEqual(SHARED_RULE_FIELDS);
    expect(RULE_LABELS).toEqual(SHARED_RULE_LABELS);
    expect(RULE_RANGES).toEqual(SHARED_RULE_RANGES);
    expect(RULE_STEP_MINUTES).toBe(SHARED_RULE_STEP_MINUTES);
    expect(FACTORY_RULES).toEqual(SHARED_FACTORY_RULES);
    expect(FREE_PRESETS).toEqual(SHARED_FREE_PRESETS);
    expect(UNLOCK_DURATION_PRESETS).toEqual(SHARED_UNLOCK_DURATION_PRESETS);
    expect(UNLOCK_DURATION_MIN).toBe(SHARED_UNLOCK_DURATION_MIN);
    expect(UNLOCK_DURATION_MAX_MEMBER).toBe(SHARED_UNLOCK_DURATION_MAX_MEMBER);
    expect(UNLOCK_DURATION_STEP).toBe(SHARED_UNLOCK_DURATION_STEP);
    expect(FREE_DEVICE_LIMIT).toBe(SHARED_FREE_DEVICE_LIMIT);
    expect(RULE_COPY.modeNames).toEqual(SHARED_RULE_COPY.modeNames);
    expect(RULE_COPY.modeNamesWithSuffix).toEqual({
      challenge: SHARED_RULE_COPY.modeNames.challenge,
      gentle: `${SHARED_RULE_COPY.modeNames.gentle}模式`,
    });
  });

  test("validateRules matches shared for valid, invalid, and warning cases", () => {
    const cases: unknown[] = [
      { D: 20, S: 10, B: 10, H: 30, R: 10, T: 5 },
      { D: 25, S: 10, B: 10, H: 45, R: 10, T: 5 },
      { D: 20, S: 10, B: 10, H: 20, R: 10, T: 5 },
      { D: 20, S: 10, B: 10, H: 10, R: 10, T: 5 },
      { D: 20, S: 25, B: 10, H: 30, R: 10, T: 5 },
      { D: 20, S: 10, B: 10, H: 15, R: 10, T: 5 },
      { D: 22, S: 10, B: 10, H: 30, R: 10, T: 5 },
      { D: 20, S: 10, B: 10, H: 30, R: 5, T: 65 },
      { D: "20", S: 10, B: 10, H: 30, R: 10, T: 5 },
      null,
      { D: 20, S: 10, B: 10, H: 30, R: 10, T: 5, extra: 1 },
    ];
    for (const input of cases) {
      expect(validateRules(input)).toEqual(sharedValidateRules(input));
    }
  });

  test("validateDeviceName matches shared for trimming, empty and length limits", () => {
    expect(DEVICE_NAME_MAX_LENGTH).toBe(SHARED_DEVICE_NAME_MAX_LENGTH);
    const cases: unknown[] = [
      "",
      "   ",
      "  客厅电视  ",
      "卧室电视",
      "a".repeat(20),
      "a".repeat(21),
      null,
      123,
    ];
    for (const input of cases) {
      expect(validateDeviceName(input)).toEqual(sharedValidateDeviceName(input));
    }
    expect(validateDeviceName("  卧室电视 ")).toEqual({
      ok: true,
      name: "卧室电视",
      error: null,
    });
    expect(validateDeviceName("").ok).toBe(false);
    expect(validateDeviceName("a".repeat(21)).error).toContain("20");
  });

  test("validateUnlockDuration matches shared for free and member", () => {
    const cases: Array<[unknown, boolean]> = [
      [15, false],
      [30, false],
      [45, false],
      [60, false],
      [15, true],
      [20, true],
      [45, true],
      [180, true],
      [185, true],
      [12, true],
      [22, true],
      [15.5, true],
      ["30", false],
    ];
    for (const [minutes, member] of cases) {
      expect(validateUnlockDuration(minutes, member)).toEqual(
        sharedValidateUnlockDuration(minutes, member),
      );
    }
  });

  test("formatRuleSummary and formatRuleDescription match shared", () => {
    const rules = { D: 25, S: 15, B: 10, H: 45, R: 20, T: 10 };
    expect(formatRuleSummary("challenge", rules)).toBe(sharedRuleSummary("challenge", rules));
    expect(formatRuleSummary("gentle", rules)).toBe(sharedRuleSummary("gentle", rules));
    expect(formatRuleDescription("challenge", rules)).toBe(
      sharedRuleDescription("challenge", rules),
    );
    expect(formatRuleDescription("gentle", rules)).toBe(sharedRuleDescription("gentle", rules));
    expect(formatModeName("challenge")).toBe("挑战模式");
    expect(formatModeName("gentle")).toBe("温馨提醒");
    expect(formatModeNameWithSuffix("gentle")).toBe("温馨提醒模式");
    expect(formatAgeTierLabel("9-10")).toBe("9–10 岁");
    expect(
      sharedAnswerCorrectCopy({
        gainMinutes: 10,
        truncated: false,
        remainingMinutes: 20,
        hardCapMinutes: 30,
      }).title,
    ).toBe("10 分钟到手！");
  });

  test("formatClockFromIso matches shared.formatHourMinute", () => {
    const samples = [
      { ms: Date.parse("2026-12-20T12:00:00.000Z"), offset: 480, expected: "20:00" },
      { ms: Date.parse("2026-12-20T12:00:00.000Z"), offset: 0, expected: "12:00" },
      { ms: Date.parse("2026-12-20T23:59:59.999Z"), offset: 480, expected: "07:59" },
      { ms: Date.parse("2026-12-20T00:10:00.000Z"), offset: -300, expected: "19:10" },
    ];
    for (const sample of samples) {
      const iso = new Date(sample.ms).toISOString();
      expect(formatClockFromIso(iso, sample.offset)).toBe(sample.expected);
      expect(formatClockFromIso(iso, sample.offset)).toBe(
        formatHourMinute(sample.ms, sample.offset),
      );
    }
    expect(formatClockFromIso("not-a-date", 480)).toBe("--:--");
    expect(formatDateKeyFromIso("2026-12-20T23:59:59.999Z", 480)).toBe("2026-12-21");
    expect(formatDateTimeFromIso("2026-12-20T12:00:00.000Z", 480)).toBe("2026-12-20 20:00");
    expect(parseIsoMs(null)).toBeNull();
  });

  test("mergeRuleParams and type guards", () => {
    expect(mergeRuleParams({ D: 40 })).toEqual({ ...FACTORY_RULES, D: 40 });
    expect(isMode("gentle")).toBe(true);
    expect(isMode("free")).toBe(false);
    expect(isAgeTier("6-8")).toBe(true);
    expect(isAgeTier("11-12")).toBe(false);
  });
});

describe("today status mapping", () => {
  const base = {
    mode: "challenge" as const,
    rules: { ...FACTORY_RULES },
    nowMs: Date.parse("2026-12-20T12:05:00.000Z"),
    offsetMinutes: OFFSET_CN,
  };

  test("unlocked state matches product-defaults copy", () => {
    const status = deriveTodayStatus({
      ...base,
      today: today(),
      activeUnlock: null,
    });
    expect(status.title).toBe("今天已经看了");
    expect(status.value).toBe("12 分钟");
    expect(status.primaryPill).toBe("现在还能看 8 分钟");
    expect(status.hardCapPill).toBe("今天最多 30 分钟");
    expect(status.bypassPill).toBeNull();
    expect(status.locked).toBe(false);
    expect(status.progressPercent).toBe("40.0");
    expect(status.modeName).toBe("挑战模式");
    expect(status.summary).toBe("每天最多 30 分钟，每看 10 分钟答一题，答对加 10 分钟");

    const shared = formatTodayStatusCopy({
      watchedMinutes: 12,
      allowedMinutes: 20,
      hardCapMinutes: 30,
      locked: false,
    });
    expect(status.title).toBe(shared.title);
    expect(status.value).toBe(shared.value);
    expect(status.primaryPill).toBe(shared.primaryPill);
    expect(status.hardCapPill).toBe(shared.hardCapPill);
  });

  test("locked state hides remaining quota", () => {
    const status = deriveTodayStatus({
      ...base,
      today: today({
        watchedSeconds: 1800,
        allowedSeconds: 1800,
        remainingSeconds: 0,
        locked: true,
        lockReason: "hardcap",
      }),
      activeUnlock: null,
    });
    expect(status.title).toBe("今天已经看够了");
    expect(status.primaryPill).toBe("今天已锁定 · 明天再来");
    expect(status.locked).toBe(true);
    expect(status.remainingMinutes).toBe(0);
    expect(status.progressPercent).toBe("100.0");

    const shared = formatTodayStatusCopy({
      watchedMinutes: 30,
      allowedMinutes: 30,
      hardCapMinutes: 30,
      locked: true,
    });
    expect(status.title).toBe(shared.title);
    expect(status.primaryPill).toBe(shared.primaryPill);
  });

  test("bypass active preserves child quota and adds bypass copy", () => {
    const active = unlockRecord({ endsAt: "2026-12-20T12:35:00.000Z" });
    const status = deriveTodayStatus({
      ...base,
      today: today({
        watchedSeconds: 1200,
        allowedSeconds: 1200,
        remainingSeconds: 0,
        parentSeconds: 300,
        locked: true,
        lockReason: "bypass",
      }),
      activeUnlock: active,
    });
    expect(status.bypassActive).toBe(true);
    expect(status.locked).toBe(false);
    expect(status.title).toBe("今天已经看了");
    expect(status.primaryPill).toBe("孩子今日额度已用完");
    expect(status.bypassPill).toBe("家长授权中 · 至 20:35");
    expect(status.unlockUntilLabel).toBe("20:35");
    expect(status.unlockRemainingMinutes).toBe(30);
    expect(status.parentSeconds).toBe(300);
    expect(formatParentAuthLine(status.parentSeconds)).toBe(
      "今日家长授权时长：5 分钟（不计入孩子额度）",
    );

    const shared = formatTodayStatusCopy({
      watchedMinutes: 20,
      allowedMinutes: 20,
      hardCapMinutes: 30,
      locked: true,
      bypass: { active: true, untilLabel: "20:35" },
    });
    expect(status.bypassPill).toBe(shared.bypassPill);
    expect(status.primaryPill).toBe(shared.primaryPill);
  });

  test("force lock overrides active bypass and pauses status", () => {
    const active = unlockRecord({ endsAt: "2026-12-20T12:35:00.000Z" });
    const status = deriveTodayStatus({
      ...base,
      today: today({ locked: true, lockReason: "bypass" }),
      activeUnlock: active,
      forceLockActive: true,
    });
    expect(status.forceLocked).toBe(true);
    expect(status.bypassActive).toBe(false);
    expect(status.bypassPill).toBeNull();
    expect(status.locked).toBe(false);
    expect(status.primaryPill).toBe(APP_COPY.lock.forceLockedPill);
    expect(status.unlockRemainingMinutes).toBe(0);
    expect(status.unlockUntilLabel).toBe("");
  });

  test("expired unlock no longer counts as active bypass", () => {
    const expired = unlockRecord({ endsAt: "2026-12-20T12:00:00.000Z" });
    const status = deriveTodayStatus({
      ...base,
      today: today({ locked: true, lockReason: "bypass" }),
      activeUnlock: expired,
    });
    expect(status.forceLocked).toBe(false);
    expect(status.bypassActive).toBe(false);
    expect(status.bypassPill).toBeNull();
    expect(status.locked).toBe(true);
    expect(status.unlockRemainingMinutes).toBe(0);
  });

  test("bypass active with remaining quota shows child remaining pill", () => {
    const active = unlockRecord({ endsAt: "2026-12-20T12:15:00.000Z" });
    const status = deriveTodayStatus({
      ...base,
      today: today({ watchedSeconds: 600, allowedSeconds: 1200, remainingSeconds: 600 }),
      activeUnlock: active,
    });
    expect(status.primaryPill).toBe("孩子额度剩余 10 分钟");
    expect(status.unlockRemainingMinutes).toBe(10);
  });

  test("gentle mode and empty ledger use hard cap", () => {
    const status = deriveTodayStatus({
      ...base,
      mode: "gentle",
      today: null,
      activeUnlock: null,
    });
    expect(status.watchedMinutes).toBe(0);
    expect(status.allowedMinutes).toBe(30);
    expect(status.remainingMinutes).toBe(30);
    expect(status.modeName).toBe("温馨提醒");
    expect(status.summary).toBe("每天最多 30 分钟，每看 10 分钟休息 5 分钟");
  });

  test("minute flooring tolerates floating error", () => {
    expect(floorMinutes(19.9999996)).toBe(20);
    expect(minutesFromSeconds(59)).toBe(0);
    expect(minutesFromSeconds(60)).toBe(1);
    expect(minutesFromSeconds(119.999)).toBe(1);
    expect(minutesFromSeconds(120)).toBe(2);
    expect(minutesFromSeconds(-10)).toBe(0);
  });
});

describe("unlock, device, membership and report formatting", () => {
  const nowMs = Date.parse("2026-12-20T12:05:00.000Z");

  test("pair code formatting", () => {
    expect(formatPairCode("482916")).toBe("482 916");
    expect(formatPairCode("0482")).toBe("048 2");
  });

  test("unlock record views cover active, early end and expiry", () => {
    const active = formatUnlockRecord(unlockRecord(), OFFSET_CN, nowMs);
    expect(active.active).toBe(true);
    expect(active.timeRange).toBe("20:00–进行中");
    expect(active.meta).toBe("30 分钟");

    const ended = formatUnlockRecord(
      unlockRecord({
        status: "ended",
        endedAt: "2026-12-20T12:20:00.000Z",
        endedEarly: true,
        minutes: 45,
      }),
      OFFSET_CN,
      nowMs,
    );
    expect(ended.active).toBe(false);
    expect(ended.timeRange).toBe("20:00–20:20");
    expect(ended.meta).toBe("45 分钟 · 提前结束");
    expect(ended.endedEarly).toBe(true);

    const expired = formatUnlockRecord(
      unlockRecord({
        status: "expired",
        endedAt: "2026-12-20T12:30:00.000Z",
        endedEarly: false,
      }),
      OFFSET_CN,
      nowMs,
    );
    expect(expired.statusLabel).toBe("已到期");
    expect(expired.timeRange).toBe("20:00–20:30");
  });

  test("recent unlock line reflects empty and ended history", () => {
    expect(formatRecentUnlockLine([], OFFSET_CN, nowMs)).toBe("今天还没有临时解除记录");
    const ended = unlockRecord({
      id: "unl_old",
      status: "ended",
      startedAt: "2026-12-20T11:00:00.000Z",
      endsAt: "2026-12-20T11:15:00.000Z",
      endedAt: "2026-12-20T11:10:00.000Z",
      endedEarly: true,
      minutes: 15,
    });
    expect(formatRecentUnlockLine([ended], OFFSET_CN, nowMs)).toBe(
      "最近一次临时解除：19:00–19:10（15 分钟，提前结束）",
    );
  });

  test("device status mapping covers online, offline and expired membership", () => {
    const online = formatDeviceStatus(device(), OFFSET_CN);
    expect(online.label).toBe("在线");
    expect(online.dotClass).toBe("online");
    expect(online.lastSeenLabel).toBe("最后在线 20:00");

    const offline = formatDeviceStatus(device({ online: false, lastSeenAt: null }), OFFSET_CN);
    expect(offline.label).toBe("离线 · 本地守护继续");
    expect(offline.dotClass).toBe("offline");
    expect(offline.lastSeenLabel).toBe("尚未连接过网络");

    const suspended = formatDeviceStatus(
      device({ online: true, guarded: false, suspendReason: "membership_expired" }),
      OFFSET_CN,
    );
    expect(suspended.label).toBe("会员已到期，请续费");
    expect(suspended.dotClass).toBe("expired");
    expect(suspended.suspended).toBe(true);
  });

  test("device status shows guard state only while online", () => {
    expect(formatDeviceStatus(device({ guardStatus: "watching" }), OFFSET_CN).label).toBe(
      "在线 · 看视频",
    );
    expect(formatDeviceStatus(device({ guardStatus: "not_watching" }), OFFSET_CN).label).toBe(
      "在线 · 未看视频",
    );
    expect(formatDeviceStatus(device({ guardStatus: "screen_off" }), OFFSET_CN).label).toBe(
      "在线 · 待机（息屏）",
    );
    expect(formatDeviceStatus(device({ guardStatus: "screensaver" }), OFFSET_CN).label).toBe(
      "在线 · 屏保",
    );
    expect(
      formatDeviceStatus(device({ online: false, guardStatus: "watching" }), OFFSET_CN).label,
    ).toBe("离线 · 本地守护继续");
    expect(
      formatDeviceStatus(
        device({
          online: true,
          guardStatus: "watching",
          guarded: false,
          suspendReason: "membership_expired",
        }),
        OFFSET_CN,
      ).label,
    ).toBe("会员已到期，请续费");
  });

  test("membership status copy covers free, active and expired", () => {
    const free = formatMembershipStatus(family().membership, OFFSET_CN);
    expect(free.tag).toBe("免费版");
    expect(free.active).toBe(false);
    expect(free.detail).toContain("15 / 30 / 60");

    const active = formatMembershipStatus(
      {
        plan: "member",
        active: true,
        expiresAt: "2027-01-19T12:00:00.000Z",
        updatedAt: "2026-12-20T12:00:00.000Z",
      },
      OFFSET_CN,
    );
    expect(active.tag).toBe("会员");
    expect(active.expiresLabel).toBe("有效期至 2027-01-19 20:00");

    const expired = formatMembershipStatus(
      {
        plan: "member",
        active: false,
        expiresAt: "2026-12-19T12:00:00.000Z",
        updatedAt: "2026-12-20T12:00:00.000Z",
      },
      OFFSET_CN,
    );
    expect(expired.tag).toBe("会员已到期");
    expect(expired.expired).toBe(true);
    expect(expired.detail).toContain("仅首台继续守护");
  });

  test("report rates and device/totals views handle nulls and seconds", () => {
    expect(formatReportRate(null)).toBe("—");
    expect(formatReportRate(1)).toBe("100%");
    expect(formatReportRate(0.5)).toBe("50%");
    expect(formatReportRate(0.3333)).toBe("33.3%");
    expect(formatAverageAttempts(null)).toBe("—");
    expect(formatAverageAttempts(1.5)).toBe("1.5");
    expect(formatAverageAttempts(2)).toBe("2");

    const reportDevice: ReportDeviceDto = {
      deviceId: "dev_1",
      deviceName: "客厅电视",
      day: "2026-12-20",
      online: true,
      guardedWatchSeconds: 1200,
      parentWatchSeconds: 600,
      longestChildSessionSeconds: 640,
      quiz: {
        gateTriggers: 2,
        completedGates: 2,
        attempts: 3,
        completionRate: 1,
        firstTryCorrect: 1,
        firstTryCorrectRate: 0.5,
        correctAnswers: 2,
        averageAttempts: 1.5,
        rewardsGranted: 1,
        rewardMinutes: 10,
      },
      restCount: 1,
      lockEvents: 2,
      unlocks: [
        {
          unlockId: "unl_1",
          status: "ended",
          startedAt: "2026-12-20T12:06:00.000Z",
          endsAt: "2026-12-20T12:36:00.000Z",
          endedAt: "2026-12-20T12:20:00.000Z",
          minutes: 30,
          endedEarly: true,
          initiatorParentId: "par_1",
        },
      ],
    };
    const report: TodayReportResponse = {
      date: "2026-12-20",
      membership: {
        plan: "member",
        active: true,
        expiresAt: null,
        updatedAt: "2026-12-20T12:00:00.000Z",
      },
      devices: [reportDevice],
      totals: {
        guardedWatchSeconds: 1200,
        parentWatchSeconds: 600,
        quiz: { ...reportDevice.quiz },
        restCount: 1,
        lockEvents: 2,
        unlockCount: 1,
      },
      serverTime: "2026-12-20T12:08:00.000Z",
    };
    const view = buildReportView(report, OFFSET_CN, nowMs);
    expect(view.hasDevices).toBe(true);
    expect(view.totals.guardedMinutes).toBe(20);
    expect(view.totals.parentMinutes).toBe(10);
    expect(view.totals.quiz.completionRateLabel).toBe("100%");
    expect(view.totals.quiz.firstTryCorrectRateLabel).toBe("50%");
    expect(view.totals.quiz.averageAttemptsLabel).toBe("1.5");
    expect(view.devices[0]?.longestSessionMinutes).toBe(10);
    expect(view.devices[0]?.unlocks[0]?.timeRange).toBe("20:06–20:20");
    expect(view.devices[0]?.unlocks[0]?.meta).toBe("30 分钟 · 提前结束");
  });

  test("unlock step helper clamps to member range in 5-minute steps", () => {
    expect(stepUnlockMinutes(15, -5)).toBe(15);
    expect(stepUnlockMinutes(180, 5)).toBe(180);
    expect(stepUnlockMinutes(45, 5)).toBe(50);
    expect(stepUnlockMinutes(45, -5)).toBe(40);
    expect(stepUnlockMinutes(177, 0)).toBe(175);
    expect(stepUnlockMinutes(182, 0)).toBe(180);
  });
});

describe("error mapping", () => {
  test("maps network, offline, membership and validation errors", () => {
    expect(mapApiError({ network: true })).toBe("网络连接失败，请检查网络后重试。");
    expect(mapApiError({ code: "DEVICE_OFFLINE" })).toBe("电视当前离线，现在不能远程解除。");
    expect(mapApiError({ code: "MEMBERSHIP_REQUIRED", details: { feature: "report" } })).toBe(
      "今日报告是会员功能，会员有效后可查看。",
    );
    expect(mapApiError({ code: "MEMBERSHIP_REQUIRED", details: { feature: "custom-rules" } })).toBe(
      "免费版仅支持两套预设规则，开通会员后可自定义。",
    );
    expect(mapApiError({ code: "DEVICE_LIMIT_REACHED" })).toBe(
      "绑定数量已达上限，暂时不能绑定更多电视。",
    );
    expect(mapApiError({ code: "BINDING_CODE_INVALID" })).toContain("配对码或二维码");
    expect(mapApiError({ code: "BINDING_TICKET_EXPIRED" })).toContain("刷新");
    expect(mapApiError({ code: "UNLOCK_ALREADY_ACTIVE" })).toContain("延长时间");
    expect(mapApiError({ code: "UNLOCK_NOT_ACTIVE" })).toContain("重新创建");
    expect(
      mapApiError({
        code: "UNLOCK_DURATION_INVALID",
        details: { errors: ["免费版临时解除可选 15 / 30 / 60 分钟"] },
      }),
    ).toBe("免费版临时解除可选 15 / 30 / 60 分钟");
    expect(
      mapApiError({
        code: "RULE_INVALID",
        details: { errors: ["单次连续观看上限不能大于每日基础额度"] },
      }),
    ).toBe("单次连续观看上限不能大于每日基础额度");
    expect(
      mapApiError({
        code: "VALIDATION_FAILED",
        details: { errors: ["ageTier 必须是 3-5、6-8 或 9-10"] },
      }),
    ).toBe("ageTier 必须是 3-5、6-8 或 9-10");
    expect(mapApiError({ code: "UNAUTHORIZED" })).toBe("登录已过期，请重新登录。");
    expect(mapApiError({ code: "FAMILY_REQUIRED" })).toBe("请先创建家庭。");
    expect(mapApiError({ code: "RATE_LIMITED" })).toContain("稍后再试");
    expect(mapApiError({ code: "UNKNOWN", message: "服务端说明" })).toBe("服务端说明");
  });

  test("parses API error bodies and handles redirected errors", () => {
    const parsed = parseApiError(422, {
      error: {
        code: "RULE_INVALID",
        message: "规则校验失败",
        details: { errors: ["a", "b"], warnings: [] },
        requestId: "req_1",
      },
    });
    expect(parsed.code).toBe("RULE_INVALID");
    expect(parsed.message).toBe("规则校验失败");
    expect(extractErrorMessages(parsed.details)).toEqual(["a", "b"]);
    expect(parseApiError(500, "<html>").code).toBe("INTERNAL_ERROR");
    const error = new ApiError(401, "UNAUTHORIZED", "登录已过期");
    error.redirected = true;
    expect(errorText(error)).toBe("");
    expect(errorText(new ApiError(409, "DEVICE_OFFLINE", "x"))).toBe(
      "电视当前离线，现在不能远程解除。",
    );
  });
});

describe("identifiers and copy guardrails", () => {
  test("idempotency keys follow UUID v4 shape", () => {
    for (let i = 0; i < 20; i += 1) {
      expect(createIdempotencyKey()).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    }
    expect(createDevUserId()).toMatch(/^dev-parent-[0-9a-f]{6}$/);
  });

  test("validateDeviceName trims, rejects empty and enforces length limit", () => {
    expect(DEVICE_NAME_MAX_LENGTH).toBe(20);
    expect(validateDeviceName("  卧室电视 ")).toEqual({
      ok: true,
      name: "卧室电视",
      error: null,
    });
    expect(validateDeviceName("").ok).toBe(false);
    expect(validateDeviceName("   ").ok).toBe(false);
    expect(validateDeviceName("a".repeat(20)).ok).toBe(true);
    expect(validateDeviceName("a".repeat(21)).error).toContain("20");
    expect(validateDeviceName(null).ok).toBe(false);
  });

  test("guardrail copy stays honest and aligned with copy deck", () => {
    expect(APP_COPY.boundaries.cannotList.join("")).toContain("强制停止应用");
    expect(APP_COPY.boundaries.cannotList.join("")).toContain("HDMI");
    expect(APP_COPY.boundaries.cannotList.join("")).toContain("投屏");
    expect(APP_COPY.boundaries.cannotList.join("")).toContain("关闭悬浮窗或使用情况权限");
    expect(APP_COPY.privacy.noAdsTitle).toContain("无广告");
    expect(APP_COPY.privacy.noAdsBody).toContain("第三方追踪");
    expect(APP_COPY.member.noPaymentNote).toContain("暂未开放");
    expect(APP_COPY.member.downgradeNote).toContain("会员已到期，请续费");
    expect(APP_COPY.report.fineprint).toContain("家长授权时长单独统计");
    expect(APP_COPY.unlock.endConfirmBody).toContain("重新锁定");
    expect(APP_COPY.home.offlineBanner).toContain("暂时不能远程解除");
  });
});
