import type { AgeTier } from "@quiz-pause/shared";

export type QuestionLevel = "normal" | "easy";
export type OptionStyle = "icons" | "numeric" | "text";

export interface QuestionOption {
  readonly label: string;
  readonly icon?: string;
  readonly correct: boolean;
}

export type QuestionVisual =
  | { readonly type: "items"; readonly icon: string; readonly count: number }
  | { readonly type: "groups"; readonly icon: string; readonly groups: readonly number[] };

export interface QuestionAudio {
  readonly prompt?: string;
  readonly explain?: string;
}

export interface Question {
  readonly id: string;
  readonly tier: AgeTier;
  readonly level: QuestionLevel;
  readonly prompt: string;
  readonly optionStyle: OptionStyle;
  readonly options: readonly QuestionOption[];
  readonly explain: string;
  readonly visual?: QuestionVisual;
  readonly audio?: QuestionAudio;
}

export const EXPECTED_TIER_COUNTS: Readonly<Record<AgeTier, number>> = {
  "3-5": 9,
  "6-8": 8,
  "9-10": 8,
};

export const TIER_OPTION_COUNTS: Readonly<Record<AgeTier, readonly [number, number]>> = {
  "3-5": [2, 3],
  "6-8": [3, 3],
  "9-10": [3, 4],
};

export const QUESTION_ICON_KEYS = [
  "circleRed",
  "circleBlue",
  "squareYellow",
  "triangleGreen",
  "starYellow",
  "sun",
  "moon",
  "apple",
  "carrot",
  "balloon",
  "fish",
  "bird",
  "elephant",
] as const;

export type QuestionIconKey = (typeof QUESTION_ICON_KEYS)[number];
