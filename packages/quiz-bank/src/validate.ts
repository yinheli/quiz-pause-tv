import { AGE_TIERS, type AgeTier } from "@quiz-pause/shared";

import {
  EXPECTED_TIER_COUNTS,
  type OptionStyle,
  QUESTION_ICON_KEYS,
  type QuestionLevel,
  TIER_OPTION_COUNTS,
} from "./types";

const TIERS: readonly AgeTier[] = AGE_TIERS;
const LEVELS: readonly QuestionLevel[] = ["normal", "easy"];
const OPTION_STYLES: readonly OptionStyle[] = ["icons", "numeric", "text"];
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

export interface QuestionValidationResult {
  ok: boolean;
  errors: string[];
}

export interface ValidateQuestionOptions {
  iconKeys?: readonly string[];
}

export interface ValidateBankOptions extends ValidateQuestionOptions {
  expectedTierCounts?: Partial<Record<AgeTier, number>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validateIconName(
  icon: unknown,
  iconSet: ReadonlySet<string>,
  path: string,
  errors: string[],
): void {
  if (!isNonEmptyString(icon)) {
    errors.push(`${path}: icon must be a non-empty string`);
    return;
  }
  if (!iconSet.has(icon)) {
    errors.push(`${path}: unknown icon "${icon}"`);
  }
}

export function validateQuestion(
  input: unknown,
  options: ValidateQuestionOptions = {},
): QuestionValidationResult {
  const errors: string[] = [];
  const iconSet = new Set(options.iconKeys ?? QUESTION_ICON_KEYS);
  if (!isRecord(input)) {
    return { ok: false, errors: ["question must be an object"] };
  }
  const id = isNonEmptyString(input.id) ? input.id : "(missing id)";
  const prefix = id;

  if (!isNonEmptyString(input.id) || !ID_PATTERN.test(input.id)) {
    errors.push(`${prefix}: id must match ${ID_PATTERN.source}`);
  }
  const tier = input.tier;
  if (typeof tier !== "string" || !(TIERS as readonly string[]).includes(tier)) {
    errors.push(`${prefix}: tier must be one of ${TIERS.join(", ")}`);
  }
  const level = input.level;
  if (typeof level !== "string" || !(LEVELS as readonly string[]).includes(level)) {
    errors.push(`${prefix}: level must be normal or easy`);
  }
  if (!isNonEmptyString(input.prompt)) {
    errors.push(`${prefix}: prompt is required`);
  }
  const optionStyle = input.optionStyle;
  if (
    typeof optionStyle !== "string" ||
    !(OPTION_STYLES as readonly string[]).includes(optionStyle)
  ) {
    errors.push(`${prefix}: optionStyle must be icons, numeric, or text`);
  }
  if (!isNonEmptyString(input.explain)) {
    errors.push(`${prefix}: explain is required`);
  }

  const rawOptions = input.options;
  if (!Array.isArray(rawOptions)) {
    errors.push(`${prefix}: options must be an array`);
  } else {
    const optionRange =
      typeof tier === "string" && tier in TIER_OPTION_COUNTS
        ? TIER_OPTION_COUNTS[tier as AgeTier]
        : [2, 4];
    if (rawOptions.length < optionRange[0] || rawOptions.length > optionRange[1]) {
      errors.push(
        `${prefix}: expects ${optionRange[0]}-${optionRange[1]} options for tier ${String(tier)}`,
      );
    }
    let correctCount = 0;
    rawOptions.forEach((option, index) => {
      const optionPath = `${prefix}.options[${index}]`;
      if (!isRecord(option)) {
        errors.push(`${optionPath}: option must be an object`);
        return;
      }
      if (!isNonEmptyString(option.label)) {
        errors.push(`${optionPath}: label is required`);
      }
      if (typeof option.correct !== "boolean") {
        errors.push(`${optionPath}: correct must be a boolean`);
      } else if (option.correct) {
        correctCount += 1;
      }
      if (option.icon !== undefined) {
        validateIconName(option.icon, iconSet, optionPath, errors);
      } else if (optionStyle === "icons") {
        errors.push(`${optionPath}: icon is required for icons style`);
      }
    });
    if (correctCount !== 1) {
      errors.push(`${prefix}: exactly one option must be correct (found ${correctCount})`);
    }
  }

  if (input.visual !== undefined) {
    const visual = input.visual;
    if (!isRecord(visual)) {
      errors.push(`${prefix}: visual must be an object`);
    } else if (visual.type === "items") {
      validateIconName(visual.icon, iconSet, `${prefix}.visual`, errors);
      if (
        typeof visual.count !== "number" ||
        !Number.isInteger(visual.count) ||
        visual.count < 1 ||
        visual.count > 10
      ) {
        errors.push(`${prefix}.visual: count must be an integer between 1 and 10`);
      }
    } else if (visual.type === "groups") {
      validateIconName(visual.icon, iconSet, `${prefix}.visual`, errors);
      if (!Array.isArray(visual.groups) || visual.groups.length === 0) {
        errors.push(`${prefix}.visual: groups must be a non-empty array`);
      } else {
        let total = 0;
        for (const [index, group] of visual.groups.entries()) {
          if (typeof group !== "number" || !Number.isInteger(group) || group < 1) {
            errors.push(`${prefix}.visual.groups[${index}]: must be a positive integer`);
          } else {
            total += group;
          }
        }
        if (total > 10) {
          errors.push(`${prefix}.visual: total item count must not exceed 10`);
        }
      }
    } else {
      errors.push(`${prefix}.visual: type must be items or groups`);
    }
  }

  if (input.audio !== undefined) {
    const audio = input.audio;
    if (!isRecord(audio)) {
      errors.push(`${prefix}: audio must be an object`);
    } else {
      for (const key of ["prompt", "explain"] as const) {
        const value = audio[key];
        if (value !== undefined && !isNonEmptyString(value)) {
          errors.push(`${prefix}.audio.${key}: must be a non-empty path`);
        }
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

export function validateQuestionBank(
  questions: readonly unknown[],
  options: ValidateBankOptions = {},
): QuestionValidationResult {
  const errors: string[] = [];
  const iconSet = new Set(options.iconKeys ?? QUESTION_ICON_KEYS);
  const expectedCounts = { ...EXPECTED_TIER_COUNTS, ...(options.expectedTierCounts ?? {}) };
  const seenIds = new Set<string>();
  const tierCounts: Record<AgeTier, number> = { "3-5": 0, "6-8": 0, "9-10": 0 };
  const levelCounts: Record<AgeTier, { normal: number; easy: number }> = {
    "3-5": { normal: 0, easy: 0 },
    "6-8": { normal: 0, easy: 0 },
    "9-10": { normal: 0, easy: 0 },
  };

  if (!Array.isArray(questions)) {
    return { ok: false, errors: ["question bank must be an array"] };
  }

  questions.forEach((question, index) => {
    const result = validateQuestion(question, { iconKeys: Array.from(iconSet) });
    errors.push(...result.errors);
    if (!isRecord(question)) return;
    if (isNonEmptyString(question.id)) {
      if (seenIds.has(question.id)) {
        errors.push(`duplicate question id "${question.id}" at index ${index}`);
      }
      seenIds.add(question.id);
    }
    if (typeof question.tier === "string" && (TIERS as readonly string[]).includes(question.tier)) {
      const tier = question.tier as AgeTier;
      tierCounts[tier] += 1;
      if (question.level === "normal" || question.level === "easy") {
        levelCounts[tier][question.level] += 1;
      }
    }
  });

  for (const tier of TIERS) {
    const expected = expectedCounts[tier];
    if (tierCounts[tier] !== expected) {
      errors.push(`tier ${tier}: expected ${expected} questions, found ${tierCounts[tier]}`);
    }
    if (levelCounts[tier].normal < 1) {
      errors.push(`tier ${tier}: needs at least one normal-level question`);
    }
    if (levelCounts[tier].easy < 1) {
      errors.push(`tier ${tier}: needs at least one easy-level question`);
    }
  }

  return { ok: errors.length === 0, errors };
}
