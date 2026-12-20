import type {
  AgeTier,
  OptionStyle,
  QuestionLevel,
  QuizAudioDto,
  QuizOptionAdminDto,
  QuizOptionPublicDto,
  QuizQuestionAdminDto,
  QuizQuestionPublicDto,
  QuizVisualDto,
} from "@quiz-pause/shared";
import { isRecord } from "./util";

export interface QuestionRow {
  id: string;
  tier: AgeTier;
  level: QuestionLevel;
  prompt: string;
  option_style: OptionStyle;
  options: unknown;
  explain: string;
  visual: unknown;
  audio: unknown;
  created_at: Date | string;
  updated_at: Date | string;
}

function asOptions(value: unknown): QuizOptionAdminDto[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => isRecord(item))
    .map((item) => ({
      label: typeof item.label === "string" ? item.label : "",
      ...(typeof item.icon === "string" ? { icon: item.icon } : {}),
      correct: item.correct === true,
    }));
}

function asVisual(value: unknown): QuizVisualDto | undefined {
  if (!isRecord(value)) return undefined;
  if (value.type === "items" && typeof value.icon === "string" && typeof value.count === "number") {
    return { type: "items", icon: value.icon, count: value.count };
  }
  if (
    value.type === "groups" &&
    typeof value.icon === "string" &&
    Array.isArray(value.groups) &&
    value.groups.every((item) => typeof item === "number")
  ) {
    return { type: "groups", icon: value.icon, groups: value.groups as number[] };
  }
  return undefined;
}

function asAudio(value: unknown): QuizAudioDto | undefined {
  if (!isRecord(value)) return undefined;
  const audio: QuizAudioDto = {};
  if (typeof value.prompt === "string" && value.prompt.length > 0) audio.prompt = value.prompt;
  if (typeof value.explain === "string" && value.explain.length > 0) audio.explain = value.explain;
  return Object.keys(audio).length > 0 ? audio : undefined;
}

export function questionAdminDto(row: QuestionRow): QuizQuestionAdminDto {
  const visual = asVisual(row.visual);
  const audio = asAudio(row.audio);
  return {
    id: row.id,
    tier: row.tier,
    level: row.level,
    prompt: row.prompt,
    optionStyle: row.option_style,
    options: asOptions(row.options),
    explain: row.explain,
    ...(visual ? { visual } : {}),
    ...(audio ? { audio } : {}),
  };
}

export function questionPublicDto(row: QuestionRow): QuizQuestionPublicDto {
  const options: QuizOptionPublicDto[] = asOptions(row.options).map((option) => ({
    label: option.label,
    ...(option.icon ? { icon: option.icon } : {}),
  }));
  const visual = asVisual(row.visual);
  const audio = asAudio(row.audio);
  return {
    id: row.id,
    tier: row.tier,
    level: row.level,
    prompt: row.prompt,
    optionStyle: row.option_style,
    options,
    ...(visual ? { visual } : {}),
    ...(audio ? { audio } : {}),
  };
}

export function correctIndexForRow(row: QuestionRow): number {
  return asOptions(row.options).findIndex((option) => option.correct);
}

export function optionsForRow(row: QuestionRow): QuizOptionAdminDto[] {
  return asOptions(row.options);
}
