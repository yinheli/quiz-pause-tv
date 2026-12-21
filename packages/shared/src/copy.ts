import type { LockReason, Mode, RuleParams } from "./rules-params";

export const EPS = 1e-6;

export function cleanNumber(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

export function floorMinutes(value: number): number {
  return Math.floor(value + EPS);
}

export function displayWatchedMinutes(rawWatchedMinutes: number): number {
  return Math.max(0, floorMinutes(rawWatchedMinutes));
}

export function displayRemainingMinutes(allowedMinutes: number, rawWatchedMinutes: number): number {
  return Math.max(0, floorMinutes(allowedMinutes - rawWatchedMinutes));
}

export const RULE_COPY = {
  modeNames: {
    challenge: "挑战模式",
    gentle: "温馨提醒",
  },
  modeNamesWithSuffix: {
    challenge: "挑战模式",
    gentle: "温馨提醒模式",
  },
  lockedPill: "今天已锁定 · 明天再来",
  lockedTitle: "今天已经看够了",
  unlockedTitle: "今天已经看了",
} as const;

export function formatModeName(mode: Mode): string {
  return RULE_COPY.modeNames[mode];
}

export function formatRuleSummary(mode: Mode, rules: RuleParams): string {
  if (mode === "gentle") {
    return `每天最多 ${rules.H} 分钟，每看 ${rules.R} 分钟休息 ${rules.T} 分钟`;
  }
  return `每天最多 ${rules.H} 分钟，每看 ${rules.S} 分钟答一题，答对加 ${rules.B} 分钟`;
}

export function formatRuleDescription(mode: Mode, rules: RuleParams): string {
  if (mode === "gentle") {
    return `不答题。每看满 ${rules.R} 分钟进入 ${rules.T} 分钟休息倒计时，结束后自动继续；到 ${rules.H} 分钟当天停止。`;
  }
  return `每天先有 ${rules.D} 分钟，答对一题加 ${rules.B} 分钟，最多累计到 ${rules.H} 分钟。`;
}

export function formatModeRuleCardLine(mode: Mode, rules: RuleParams): string {
  if (mode === "gentle") {
    return `每看 ${rules.R} 分钟，休息 ${rules.T} 分钟`;
  }
  return `每看 ${rules.S} 分钟，答一题再继续`;
}

export interface TodayStatusCopyInput {
  watchedMinutes: number;
  allowedMinutes: number;
  hardCapMinutes: number;
  locked: boolean;
  bypass?: { active: boolean; untilLabel: string } | null;
}

export interface TodayStatusCopy {
  title: string;
  value: string;
  primaryPill: string;
  hardCapPill: string;
  bypassPill: string | null;
  locked: boolean;
  watchedMinutes: number;
  remainingMinutes: number;
}

export function formatTodayStatusCopy(input: TodayStatusCopyInput): TodayStatusCopy {
  const watched = displayWatchedMinutes(input.watchedMinutes);
  const remaining = displayRemainingMinutes(input.allowedMinutes, input.watchedMinutes);
  const hardCap = Math.max(0, input.hardCapMinutes);
  const bypassActive = Boolean(input.bypass?.active);
  const value = `${watched} 分钟`;
  const hardCapPill = `今天最多 ${hardCap} 分钟`;

  if (bypassActive && input.bypass) {
    const primaryPill = remaining > 0 ? `孩子额度剩余 ${remaining} 分钟` : "孩子今日额度已用完";
    return {
      title: RULE_COPY.unlockedTitle,
      value,
      primaryPill,
      hardCapPill,
      bypassPill: `家长授权中 · 至 ${input.bypass.untilLabel}`,
      locked: false,
      watchedMinutes: watched,
      remainingMinutes: remaining,
    };
  }

  if (input.locked) {
    return {
      title: RULE_COPY.lockedTitle,
      value,
      primaryPill: RULE_COPY.lockedPill,
      hardCapPill,
      bypassPill: null,
      locked: true,
      watchedMinutes: watched,
      remainingMinutes: remaining,
    };
  }

  return {
    title: RULE_COPY.unlockedTitle,
    value,
    primaryPill: `现在还能看 ${remaining} 分钟`,
    hardCapPill,
    bypassPill: null,
    locked: false,
    watchedMinutes: watched,
    remainingMinutes: remaining,
  };
}

export interface AnswerCorrectCopyInput {
  gainMinutes: number;
  truncated: boolean;
  remainingMinutes: number;
  hardCapMinutes: number;
}

export interface AnswerCorrectCopy {
  kicker: string;
  title: string;
  subtitle: string;
}

export function formatAnswerCorrectCopy(input: AnswerCorrectCopyInput): AnswerCorrectCopy {
  const remaining = Math.max(0, floorMinutes(input.remainingMinutes));
  const truncated = input.truncated || input.gainMinutes <= 0;
  if (truncated) {
    return {
      kicker: "答对啦",
      title: `继续看吧，今天还剩 ${remaining} 分钟`,
      subtitle: `今天最多能看到 ${input.hardCapMinutes} 分钟`,
    };
  }
  return {
    kicker: "答对啦",
    title: `${input.gainMinutes} 分钟到手！`,
    subtitle: `现在还能看 ${remaining} 分钟`,
  };
}

export interface LockCopy {
  tag: string | null;
  title: string;
  detail: string;
}

export function formatLockCopy(reason: LockReason | null | undefined): LockCopy {
  return {
    tag: reason === "bypass" ? "家长授权结束啦" : null,
    title: "今天已经看够啦，明天再来",
    detail: "如果今天有特别安排，可以请爸爸妈妈在手机上帮忙。",
  };
}

export function formatBypassBadge(untilLabel: string): string {
  return `家长授权中 · 至 ${untilLabel}`;
}

export function formatBypassValidity(untilLabel: string): string {
  return `授权至 ${untilLabel}`;
}

export function formatCountdown(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds + EPS));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

export interface RestCopy {
  title: string;
  watchedLabel: string;
  countdown: string;
  hint: string;
}

export function formatRestCopy(watchedMinutes: number, remainingSeconds: number): RestCopy {
  const watched = displayWatchedMinutes(watchedMinutes);
  return {
    title: "让眼睛休息一下",
    watchedLabel: `今天已经看了 ${watched} 分钟啦`,
    countdown: formatCountdown(remainingSeconds),
    hint: "倒计时结束后会自动继续播放",
  };
}

export function formatQuestionReadAloud(prompt: string, optionLabels: readonly string[]): string {
  const labels = optionLabels.map((label) => label.replace(/\s+/g, "")).join("，");
  return `${prompt} 选项有：${labels}。`;
}

export function formatWrongAnswerReadAloud(correctLabel: string, explain: string): string {
  return `没关系，正确答案是${correctLabel.replace(/\s+/g, "")}。${explain}`;
}

export function formatHourMinute(epochMs: number, utcOffsetMinutes: number): string {
  const totalMinutes = Math.floor(epochMs / 60000) + utcOffsetMinutes;
  const dayMinutes = ((totalMinutes % 1440) + 1440) % 1440;
  const hours = Math.floor(dayMinutes / 60);
  const minutes = dayMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function formatDateKey(epochMs: number, utcOffsetMinutes: number): string {
  const localMs = epochMs + utcOffsetMinutes * 60000;
  return new Date(localMs).toISOString().slice(0, 10);
}

export const QUIZ_COPY = {
  gateKicker: "到点啦，答一题继续看",
  easyTag: "这次简单一点",
  wrongKicker: "没关系，再看一下",
  correctAnswerLabel: "正确答案是",
  wrongEasyNote: "下一题会换成简单一点的。",
  changeQuestion: "换一题",
  wrongAutoHint: "稍后自动换一题，按 OK 立即继续",
  wrongOkHint: "按 OK 换一题",
  correctKicker: "答对啦",
  continueHint: "按 OK 继续看",
  restButton: "先休息一下",
  restConfirmKicker: "先休息一下",
  restConfirmTitle: "现在先休息一下吗？",
  restConfirmBody: "回来打开视频时，再接着答题。今天的时间不会被扣掉，也不会被锁住。",
  restConfirmContinue: "继续答题",
  restConfirmRest: "先休息一下",
  listenAgain: "再听一遍",
  listenPrompt: "听题",
  voiceHint35: "会自动读题和选项；按「再听一遍」可以重听。",
} as const;

export const REST_COPY = {
  title: "让眼睛休息一下",
  hint: "倒计时结束后会自动继续播放",
} as const;

export const LOCK_COPY = {
  title: "今天已经看够啦，明天再来",
  detail: "如果今天有特别安排，可以请爸爸妈妈在手机上帮忙。",
  bypassTag: "家长授权结束啦",
} as const;

export const BINDING_COPY = {
  validity: "绑定码 10 分钟内有效",
  ttlSeconds: 600,
} as const;

export const DEVICE_NAME_MAX_LENGTH = 20;

export interface DeviceNameValidationResult {
  ok: boolean;
  name: string;
  error: string | null;
}

export function validateDeviceName(input: unknown): DeviceNameValidationResult {
  if (typeof input !== "string") {
    return { ok: false, name: "", error: "请输入电视名称。" };
  }
  const name = input.trim();
  if (name.length === 0) {
    return { ok: false, name: "", error: "请输入电视名称。" };
  }
  if (name.length > DEVICE_NAME_MAX_LENGTH) {
    return {
      ok: false,
      name,
      error: `电视名称最多 ${DEVICE_NAME_MAX_LENGTH} 个字。`,
    };
  }
  return { ok: true, name, error: null };
}
