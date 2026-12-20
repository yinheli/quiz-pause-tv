import type { AgeTier } from "@quiz-pause/shared";
import { formatQuestionReadAloud, formatWrongAnswerReadAloud } from "@quiz-pause/shared";

import { QUESTIONS } from "./questions";
import type { Question, QuestionLevel, QuestionOption } from "./types";

export const QUESTIONS_BY_ID: ReadonlyMap<string, Question> = new Map(
  QUESTIONS.map((question) => [question.id, question]),
);

export function getQuestionById(id: string): Question | undefined {
  return QUESTIONS_BY_ID.get(id);
}

export function questionsForTier(tier: AgeTier, level?: QuestionLevel): Question[] {
  return QUESTIONS.filter(
    (question) => question.tier === tier && (level === undefined || question.level === level),
  );
}

export function correctOption(question: Question): QuestionOption | undefined {
  return question.options.find((option) => option.correct);
}

export function voiceForQuestion(question: Question): string {
  return formatQuestionReadAloud(
    question.prompt,
    question.options.map((option) => option.label),
  );
}

export function explainVoiceForQuestion(question: Question): string {
  const answer = correctOption(question);
  return formatWrongAnswerReadAloud(answer?.label ?? "", question.explain);
}
