import { APP_COPY, formatModeName, formatRuleSummary, RULE_COPY } from "./copy";
import type {
  DeviceRuntimeSummaryDto,
  DeviceSummaryDto,
  GuardStatus,
  MembershipDto,
  Mode,
  ReportDeviceDto,
  ReportQuizStatsDto,
  ReportUnlockDto,
  RuleParams,
  TodayReportResponse,
  TodayReportTotalsDto,
  UnlockRecordDto,
} from "./types";

export const EPS = 1e-6;

export function floorMinutes(value: number): number {
  return Math.floor(value + EPS);
}

export function minutesFromSeconds(seconds: number): number {
  const safe = typeof seconds === "number" && Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  return floorMinutes(safe / 60);
}

export function localOffsetMinutes(): number {
  return -new Date().getTimezoneOffset();
}

export function parseIsoMs(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function formatPairCode(code: string): string {
  const text = String(code ?? "");
  if (text.length <= 3) return text;
  return `${text.slice(0, 3)} ${text.slice(3)}`;
}

export function formatClockFromIso(iso: string | null | undefined, offsetMinutes: number): string {
  const ms = parseIsoMs(iso);
  if (ms === null) return "--:--";
  const totalMinutes = Math.floor(ms / 60000) + offsetMinutes;
  const dayMinutes = ((totalMinutes % 1440) + 1440) % 1440;
  const hours = Math.floor(dayMinutes / 60);
  const minutes = dayMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function formatDateKeyFromIso(
  iso: string | null | undefined,
  offsetMinutes: number,
): string {
  const ms = parseIsoMs(iso);
  if (ms === null) return "";
  const localMs = ms + offsetMinutes * 60000;
  return new Date(localMs).toISOString().slice(0, 10);
}

export function formatDateTimeFromIso(
  iso: string | null | undefined,
  offsetMinutes: number,
): string {
  const dateKey = formatDateKeyFromIso(iso, offsetMinutes);
  if (!dateKey) return "--";
  return `${dateKey} ${formatClockFromIso(iso, offsetMinutes)}`;
}

export function formatUnlockRemainingMinutes(
  endsAt: string | null | undefined,
  nowMs: number,
): number {
  const endMs = parseIsoMs(endsAt);
  if (endMs === null) return 0;
  return Math.max(0, Math.ceil((endMs - nowMs) / 60000));
}

export interface TodayStatusInput {
  today: DeviceRuntimeSummaryDto | null;
  mode: Mode;
  rules: RuleParams;
  activeUnlock: UnlockRecordDto | null;
  forceLockActive?: boolean;
  nowMs: number;
  offsetMinutes: number;
}

export interface TodayStatusView {
  title: string;
  value: string;
  watchedMinutes: number;
  remainingMinutes: number;
  allowedMinutes: number;
  hardCapMinutes: number;
  primaryPill: string;
  hardCapPill: string;
  bypassPill: string | null;
  bypassActive: boolean;
  locked: boolean;
  forceLocked: boolean;
  progressPercent: string;
  unlockRemainingMinutes: number;
  unlockUntilLabel: string;
  parentSeconds: number;
  modeName: string;
  summary: string;
  gateTriggers: number;
  attempts: number;
  rewardMinutes: number;
  reminderCount: number;
  correctAnswers: number;
  firstTryCorrect: number;
  lockEvents: number;
}

export function deriveTodayStatus(input: TodayStatusInput): TodayStatusView {
  const today = input.today;
  const watchedSeconds = today ? today.watchedSeconds : 0;
  const parentSeconds = today ? today.parentSeconds : 0;
  const allowedSeconds = today
    ? today.allowedSeconds
    : (input.mode === "challenge" ? input.rules.D : input.rules.H) * 60;
  const remainingSeconds = today
    ? today.remainingSeconds
    : Math.max(0, allowedSeconds - watchedSeconds);
  const watchedMinutes = minutesFromSeconds(watchedSeconds);
  const allowedMinutes = minutesFromSeconds(allowedSeconds);
  const remainingMinutes = minutesFromSeconds(remainingSeconds);
  const hardCapMinutes = Math.max(0, input.rules.H);
  const rawLocked = Boolean(today?.locked);
  const unlockEndsAt = input.activeUnlock ? parseIsoMs(input.activeUnlock.endsAt) : null;
  const activeUnlock =
    input.activeUnlock &&
    input.activeUnlock.status === "active" &&
    unlockEndsAt !== null &&
    unlockEndsAt > input.nowMs
      ? input.activeUnlock
      : null;
  const forceLocked = Boolean(input.forceLockActive);
  const bypassActive = Boolean(activeUnlock) && !forceLocked;
  const locked = rawLocked && !bypassActive && !forceLocked;
  const progress =
    hardCapMinutes > 0 ? Math.min(100, Math.max(0, (watchedMinutes / hardCapMinutes) * 100)) : 0;
  const unlockUntilLabel =
    activeUnlock && bypassActive
      ? formatClockFromIso(activeUnlock.endsAt, input.offsetMinutes)
      : "";
  const unlockRemainingMinutes =
    activeUnlock && bypassActive
      ? formatUnlockRemainingMinutes(activeUnlock.endsAt, input.nowMs)
      : 0;
  const hardCapPill = `今天最多 ${hardCapMinutes} 分钟`;
  const common = {
    value: `${watchedMinutes} 分钟`,
    watchedMinutes,
    remainingMinutes,
    allowedMinutes,
    hardCapMinutes,
    hardCapPill,
    bypassActive,
    progressPercent: progress.toFixed(1),
    unlockRemainingMinutes,
    unlockUntilLabel,
    parentSeconds,
    modeName: formatModeName(input.mode),
    summary: formatRuleSummary(input.mode, input.rules),
    gateTriggers: today ? today.gateTriggers : 0,
    attempts: today ? today.attempts : 0,
    rewardMinutes: today ? today.rewardMinutes : 0,
    reminderCount: today ? today.reminderCount : 0,
    correctAnswers: today ? today.correctAnswers : 0,
    firstTryCorrect: today ? today.firstTryCorrect : 0,
    lockEvents: today ? today.lockEvents : 0,
    forceLocked: false,
  };

  if (forceLocked) {
    return {
      ...common,
      title: RULE_COPY.unlockedTitle,
      primaryPill: APP_COPY.lock.forceLockedPill,
      bypassPill: null,
      locked: false,
      forceLocked: true,
    };
  }

  if (bypassActive) {
    return {
      ...common,
      title: RULE_COPY.unlockedTitle,
      primaryPill:
        remainingMinutes > 0 ? `孩子额度剩余 ${remainingMinutes} 分钟` : "孩子今日额度已用完",
      bypassPill: `家长授权中 · 至 ${unlockUntilLabel}`,
      locked: false,
    };
  }

  if (locked) {
    return {
      ...common,
      title: RULE_COPY.lockedTitle,
      primaryPill: RULE_COPY.lockedPill,
      bypassPill: null,
      locked: true,
    };
  }

  return {
    ...common,
    title: RULE_COPY.unlockedTitle,
    primaryPill: `现在还能看 ${remainingMinutes} 分钟`,
    bypassPill: null,
    locked: false,
  };
}

export interface UnlockRecordView {
  id: string;
  timeRange: string;
  meta: string;
  statusLabel: string;
  active: boolean;
  endedEarly: boolean;
  minutes: number;
}

export function formatUnlockRecord(
  record: UnlockRecordDto | ReportUnlockDto,
  offsetMinutes: number,
  nowMs: number,
): UnlockRecordView {
  const started = formatClockFromIso(record.startedAt, offsetMinutes);
  const endsAt = "endsAt" in record ? record.endsAt : "";
  const active = record.status === "active" && (parseIsoMs(endsAt) ?? 0) > nowMs;
  if (active) {
    return {
      id: "unlockId" in record ? record.unlockId : record.id,
      timeRange: `${started}–进行中`,
      meta: `${record.minutes} 分钟`,
      statusLabel: "生效中",
      active: true,
      endedEarly: false,
      minutes: record.minutes,
    };
  }
  const endIso = record.endedAt ?? endsAt;
  const ended = formatClockFromIso(endIso, offsetMinutes);
  const suffix = record.endedEarly ? " · 提前结束" : "";
  return {
    id: "unlockId" in record ? record.unlockId : record.id,
    timeRange: `${started}–${ended}`,
    meta: `${record.minutes} 分钟${suffix}`,
    statusLabel: record.endedEarly ? "提前结束" : record.status === "expired" ? "已到期" : "已结束",
    active: false,
    endedEarly: record.endedEarly,
    minutes: record.minutes,
  };
}

export function formatRecentUnlockLine(
  history: ReadonlyArray<UnlockRecordDto>,
  offsetMinutes: number,
  nowMs: number,
): string {
  if (history.length === 0) return APP_COPY.home.recentUnlockEmpty;
  const sorted = history.slice().sort((a, b) => {
    return (parseIsoMs(b.startedAt) ?? 0) - (parseIsoMs(a.startedAt) ?? 0);
  });
  const latest = sorted[0];
  if (!latest) return APP_COPY.home.recentUnlockEmpty;
  const view = formatUnlockRecord(latest, offsetMinutes, nowMs);
  const end = view.active
    ? "进行中"
    : formatClockFromIso(latest.endedAt ?? latest.endsAt, offsetMinutes);
  const start = formatClockFromIso(latest.startedAt, offsetMinutes);
  const early = latest.endedEarly ? "，提前结束" : "";
  return `最近一次临时解除：${start}–${end}（${latest.minutes} 分钟${early}）`;
}

export function formatParentAuthLine(parentSeconds: number): string {
  return `${APP_COPY.home.parentAuthTodayPrefix}：${minutesFromSeconds(parentSeconds)} ${APP_COPY.home.parentAuthTodaySuffix}`;
}

export interface DeviceStatusView {
  online: boolean;
  dotClass: string;
  label: string;
  lastSeenLabel: string;
  suspended: boolean;
  guarded: boolean;
}

const GUARD_STATUS_LABELS: Record<GuardStatus, string> = {
  watching: "看视频",
  not_watching: "未看视频",
  screen_off: "待机（息屏）",
  screensaver: "屏保",
};

export function formatGuardStatus(status: GuardStatus | null): string {
  return status ? GUARD_STATUS_LABELS[status] : "";
}

export function formatDeviceStatus(
  device: DeviceSummaryDto,
  offsetMinutes: number,
): DeviceStatusView {
  const suspended = device.suspendReason === "membership_expired";
  const online = device.online;
  const dotClass = suspended ? "expired" : online ? "online" : "offline";
  const guardLabel = formatGuardStatus(device.guardStatus);
  const onlineLabel = guardLabel ? `在线 · ${guardLabel}` : "在线";
  const label = suspended ? "会员已到期，请续费" : online ? onlineLabel : "离线 · 本地守护继续";
  const lastSeenLabel = device.lastSeenAt
    ? `最后在线 ${formatClockFromIso(device.lastSeenAt, offsetMinutes)}`
    : "尚未连接过网络";
  return { online, dotClass, label, lastSeenLabel, suspended, guarded: device.guarded };
}

export interface MembershipStatusView {
  active: boolean;
  expired: boolean;
  plan: MembershipDto["plan"];
  tag: string;
  title: string;
  detail: string;
  expiresLabel: string;
}

export function formatMembershipStatus(
  membership: MembershipDto,
  offsetMinutes: number,
): MembershipStatusView {
  if (membership.plan === "member" && membership.active) {
    return {
      active: true,
      expired: false,
      plan: membership.plan,
      tag: "会员",
      title: "会员",
      detail: "已解锁：自定义规则数值、自定义受管视频应用、多台电视与完整报告。",
      expiresLabel: membership.expiresAt
        ? `有效期至 ${formatDateTimeFromIso(membership.expiresAt, offsetMinutes)}`
        : "长期有效",
    };
  }
  if (membership.plan === "member" && !membership.active) {
    return {
      active: false,
      expired: true,
      plan: membership.plan,
      tag: "会员已到期",
      title: "会员已到期",
      detail: APP_COPY.member.expiredDetail,
      expiresLabel: membership.expiresAt
        ? `到期时间 ${formatDateTimeFromIso(membership.expiresAt, offsetMinutes)}`
        : "已到期",
    };
  }
  return {
    active: false,
    expired: false,
    plan: membership.plan,
    tag: "免费版",
    title: "免费版",
    detail:
      "免费版包含完整的答题续看、两种模式和 15 / 30 / 60 分钟临时解除；自定义规则、多台电视和完整报告需要会员。",
    expiresLabel: "",
  };
}

export function formatReportRate(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const percent = Math.round(value * 1000) / 10;
  if (Number.isInteger(percent)) return `${percent}%`;
  return `${percent.toFixed(1)}%`;
}

export function formatAverageAttempts(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(1);
}

export interface ReportQuizView {
  gateTriggers: number;
  completedGates: number;
  attempts: number;
  correctAnswers: number;
  firstTryCorrect: number;
  rewardsGranted: number;
  rewardMinutes: number;
  completionRateLabel: string;
  firstTryCorrectRateLabel: string;
  averageAttemptsLabel: string;
}

export function formatReportQuiz(quiz: ReportQuizStatsDto): ReportQuizView {
  return {
    gateTriggers: quiz.gateTriggers,
    completedGates: quiz.completedGates,
    attempts: quiz.attempts,
    correctAnswers: quiz.correctAnswers,
    firstTryCorrect: quiz.firstTryCorrect,
    rewardsGranted: quiz.rewardsGranted,
    rewardMinutes: quiz.rewardMinutes,
    completionRateLabel: formatReportRate(quiz.completionRate),
    firstTryCorrectRateLabel: formatReportRate(quiz.firstTryCorrectRate),
    averageAttemptsLabel: formatAverageAttempts(quiz.averageAttempts),
  };
}

export interface ReportDeviceView {
  deviceId: string;
  deviceName: string;
  online: boolean;
  statusLabel: string;
  guardedMinutes: number;
  parentMinutes: number;
  longestSessionMinutes: number;
  quiz: ReportQuizView;
  restCount: number;
  lockEvents: number;
  unlocks: UnlockRecordView[];
}

export interface ReportTotalsView {
  guardedMinutes: number;
  parentMinutes: number;
  quiz: ReportQuizView;
  restCount: number;
  lockEvents: number;
  unlockCount: number;
}

export interface ReportView {
  date: string;
  totals: ReportTotalsView;
  devices: ReportDeviceView[];
  hasDevices: boolean;
}

export function formatReportDevice(
  device: ReportDeviceDto,
  offsetMinutes: number,
  nowMs: number,
): ReportDeviceView {
  return {
    deviceId: device.deviceId,
    deviceName: device.deviceName,
    online: device.online,
    statusLabel: device.online ? APP_COPY.report.online : APP_COPY.report.offline,
    guardedMinutes: minutesFromSeconds(device.guardedWatchSeconds),
    parentMinutes: minutesFromSeconds(device.parentWatchSeconds),
    longestSessionMinutes: minutesFromSeconds(device.longestChildSessionSeconds),
    quiz: formatReportQuiz(device.quiz),
    restCount: device.restCount,
    lockEvents: device.lockEvents,
    unlocks: device.unlocks.map((unlock) => formatUnlockRecord(unlock, offsetMinutes, nowMs)),
  };
}

export function formatReportTotals(totals: TodayReportTotalsDto): ReportTotalsView {
  return {
    guardedMinutes: minutesFromSeconds(totals.guardedWatchSeconds),
    parentMinutes: minutesFromSeconds(totals.parentWatchSeconds),
    quiz: formatReportQuiz(totals.quiz),
    restCount: totals.restCount,
    lockEvents: totals.lockEvents,
    unlockCount: totals.unlockCount,
  };
}

export function buildReportView(
  report: TodayReportResponse,
  offsetMinutes: number,
  nowMs: number,
): ReportView {
  const devices = report.devices.map((device) => formatReportDevice(device, offsetMinutes, nowMs));
  return {
    date: report.date,
    totals: formatReportTotals(report.totals),
    devices,
    hasDevices: devices.length > 0,
  };
}
