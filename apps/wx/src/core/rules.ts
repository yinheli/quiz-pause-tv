import type { AgeTier, Mode, RuleField, RuleParams, RuleValidationResult } from "./types";

export const MODES = ["challenge", "gentle"] as const;
export const AGE_TIERS = ["3-5", "6-8", "9-10"] as const;

export const AGE_TIER_LABELS: Record<AgeTier, string> = {
  "3-5": "3–5 岁",
  "6-8": "6–8 岁",
  "9-10": "9–10 岁",
};

export interface AgeTierChoice {
  tier: AgeTier;
  title: string;
  description: string;
  label: string;
}

export const AGE_TIER_CHOICES: ReadonlyArray<AgeTierChoice> = [
  {
    tier: "3-5",
    title: "3–5 岁",
    description: "图画 + 语音读题，2–3 个大选项",
    label: "3–5 岁：图画 + 语音读题，2–3 个大选项",
  },
  {
    tier: "6-8",
    title: "6–8 岁",
    description: "文字 + 图形，3 个选项，可听题",
    label: "6–8 岁：文字 + 图形，3 个选项，可听题",
  },
  {
    tier: "9-10",
    title: "9–10 岁",
    description: "文字为主，3–4 个选项",
    label: "9–10 岁：文字为主，3–4 个选项",
  },
];

export const RULE_FIELDS = ["D", "S", "B", "H", "R", "T"] as const;

export const RULE_LABELS: Record<RuleField, string> = {
  D: "每日基础额度",
  S: "单次连续观看上限",
  B: "答对奖励",
  H: "每日绝对硬上限",
  R: "温馨提醒间隔",
  T: "休息时间",
};

export const RULE_DESCRIPTIONS: Record<RuleField, string> = {
  D: "当天先有的观看时间",
  S: "看满就先答一题",
  B: "答对一题增加的时间",
  H: "无论如何当天最多看到这里",
  R: "每看多久开始休息",
  T: "看满后休息多久",
};

export const RULE_RANGES: Record<RuleField, readonly [number, number]> = {
  D: [5, 120],
  S: [5, 60],
  B: [5, 60],
  H: [10, 180],
  R: [5, 60],
  T: [5, 60],
};

export const RULE_STEP_MINUTES = 5;

export const FACTORY_RULES: RuleParams = Object.freeze({
  D: 20,
  S: 10,
  B: 10,
  H: 30,
  R: 10,
  T: 5,
});

export const FREE_PRESETS: Record<Mode, RuleParams> = Object.freeze({
  challenge: Object.freeze({ ...FACTORY_RULES }),
  gentle: Object.freeze({ ...FACTORY_RULES }),
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isMode(value: unknown): value is Mode {
  return value === "challenge" || value === "gentle";
}

export function isAgeTier(value: unknown): value is AgeTier {
  return value === "3-5" || value === "6-8" || value === "9-10";
}

export function isRuleParams(value: unknown): value is RuleParams {
  if (!isRecord(value)) return false;
  for (const field of RULE_FIELDS) {
    if (typeof value[field] !== "number") return false;
  }
  return true;
}

export function validateRules(input: unknown): RuleValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const rules = isRecord(input) ? input : {};

  for (const field of RULE_FIELDS) {
    const value = rules[field];
    const range = RULE_RANGES[field];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      errors.push(`${RULE_LABELS[field]}需要一个数字`);
      continue;
    }
    if (value < range[0] || value > range[1]) {
      errors.push(`${RULE_LABELS[field]}需要在 ${range[0]}–${range[1]} 分钟之间`);
    } else if (value % RULE_STEP_MINUTES !== 0) {
      errors.push(`${RULE_LABELS[field]}需要按 5 分钟为一档调整`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors, warnings };
  }

  const D = rules.D as number;
  const S = rules.S as number;
  const H = rules.H as number;
  const R = rules.R as number;

  if (S > D) errors.push("单次连续观看上限不能大于每日基础额度");
  if (D > H) errors.push("每日基础额度不能大于每日绝对硬上限");
  if (D === H) warnings.push("硬上限等于基础额度，答题奖励将不会生效");
  if (R >= H) warnings.push("提醒间隔大于或等于每日上限，当天不会出现提醒");

  return { ok: errors.length === 0, errors, warnings };
}

export function mergeRuleParams(
  ...sources: Array<Partial<RuleParams> | null | undefined>
): RuleParams {
  const merged: RuleParams = { ...FACTORY_RULES };
  for (const source of sources) {
    if (!source) continue;
    for (const field of RULE_FIELDS) {
      const value = source[field];
      if (typeof value === "number") merged[field] = value;
    }
  }
  return merged;
}

export const UNLOCK_DURATION_PRESETS = [15, 30, 60] as const;
export const UNLOCK_DURATION_MIN = 15;
export const UNLOCK_DURATION_MAX_MEMBER = 180;
export const UNLOCK_DURATION_STEP = 5;
export const FREE_DEVICE_LIMIT = 1;

export interface DurationValidationResult {
  ok: boolean;
  errors: string[];
}

export function validateUnlockDuration(
  minutes: unknown,
  member: boolean,
): DurationValidationResult {
  const errors: string[] = [];
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || !Number.isInteger(minutes)) {
    return { ok: false, errors: ["临时解除时长需要是整数分钟"] };
  }
  if (!member) {
    if (!(UNLOCK_DURATION_PRESETS as readonly number[]).includes(minutes)) {
      errors.push("免费版临时解除可选 15 / 30 / 60 分钟");
    }
    return { ok: errors.length === 0, errors };
  }
  if (minutes < UNLOCK_DURATION_MIN || minutes > UNLOCK_DURATION_MAX_MEMBER) {
    errors.push(`临时解除时长需要在 ${UNLOCK_DURATION_MIN}–${UNLOCK_DURATION_MAX_MEMBER} 分钟之间`);
  } else if (minutes % UNLOCK_DURATION_STEP !== 0) {
    errors.push("临时解除时长需要按 5 分钟为一档调整");
  }
  return { ok: errors.length === 0, errors };
}

export function stepUnlockMinutes(current: number, delta: number): number {
  const next = current + delta;
  const clamped = Math.max(UNLOCK_DURATION_MIN, Math.min(UNLOCK_DURATION_MAX_MEMBER, next));
  const stepped =
    UNLOCK_DURATION_MIN +
    Math.round((clamped - UNLOCK_DURATION_MIN) / UNLOCK_DURATION_STEP) * UNLOCK_DURATION_STEP;
  return Math.max(UNLOCK_DURATION_MIN, Math.min(UNLOCK_DURATION_MAX_MEMBER, stepped));
}
