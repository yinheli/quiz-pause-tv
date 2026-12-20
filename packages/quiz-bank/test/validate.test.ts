import { describe, expect, test } from "bun:test";

import {
  correctOption,
  EXPECTED_TIER_COUNTS,
  getQuestionById,
  QUESTION_ICON_KEYS,
  QUESTIONS,
  questionsForTier,
  validateQuestion,
  validateQuestionBank,
  voiceForQuestion,
} from "../src";

describe("seed quiz bank", () => {
  test("contains the 25 prototype questions in expected tiers", () => {
    expect(QUESTIONS).toHaveLength(25);
    expect(validateQuestionBank(QUESTIONS)).toEqual({ ok: true, errors: [] });
    expect(QUESTIONS_BY_TIER_COUNTS()).toEqual(EXPECTED_TIER_COUNTS);
    expect(new Set(QUESTIONS.map((question) => question.id)).size).toBe(25);
  });

  test("maps labeled icon option style to text while keeping option icons", () => {
    const question = getQuestionById("q68-5");
    expect(question?.optionStyle).toBe("text");
    expect(question?.options.every((option) => typeof option.icon === "string")).toBe(true);
    expect(question?.options.filter((option) => option.correct)).toHaveLength(1);
    if (question) {
      expect(correctOption(question)).toMatchObject({ label: "小鸟", correct: true });
    }
  });

  test("finds tier questions and builds voice text", () => {
    expect(questionsForTier("3-5")).toHaveLength(9);
    expect(questionsForTier("6-8", "easy")).toHaveLength(3);
    const question = QUESTIONS[0];
    expect(question).toBeDefined();
    if (!question) return;
    expect(voiceForQuestion(question)).toContain("选项有：");
  });

  test("validator rejects duplicate correct answers, wrong option counts, and unknown icons", () => {
    const base = QUESTIONS[0];
    expect(base).toBeDefined();
    if (!base) return;
    const twoCorrect = {
      ...base,
      options: base.options.map((option) => ({ ...option, correct: true })),
    };
    expect(validateQuestion(twoCorrect).errors.join("")).toContain("exactly one option");

    const missingIcon = {
      ...base,
      options: base.options.map((option, index) =>
        index === 0 ? { ...option, icon: undefined } : option,
      ),
    };
    expect(validateQuestion(missingIcon).ok).toBe(false);

    const unknownIcon = {
      ...base,
      options: base.options.map((option, index) =>
        index === 0 ? { ...option, icon: "nope" } : option,
      ),
    };
    expect(validateQuestion(unknownIcon).errors.join("")).toContain("unknown icon");

    const badCount = {
      ...base,
      options: [base.options[0]],
    };
    expect(validateQuestion(badCount).ok).toBe(false);
    expect(validateQuestionBank(QUESTIONS.slice(1)).errors.join("")).toContain("expected 9");
    expect(validateQuestionBank([base, base]).errors.join("")).toContain("duplicate question id");
    expect(QUESTION_ICON_KEYS).toHaveLength(13);
  });
});

function QUESTIONS_BY_TIER_COUNTS(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const question of QUESTIONS) {
    counts[question.tier] = (counts[question.tier] ?? 0) + 1;
  }
  return counts;
}
