import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { QUESTIONS } from "./questions";
import { QUESTION_ICON_KEYS } from "./types";
import { validateQuestionBank } from "./validate";

const iconDirectory = resolve(import.meta.dir, "../assets/icons");
const files = readdirSync(iconDirectory)
  .filter((name) => name.endsWith(".svg"))
  .sort();
const iconKeys = files.map((name) => name.replace(/\.svg$/, ""));
const errors: string[] = [];

const expectedKeys: readonly string[] = [...QUESTION_ICON_KEYS].sort();
if (JSON.stringify(iconKeys) !== JSON.stringify(expectedKeys)) {
  const missing = expectedKeys.filter((key) => !iconKeys.includes(key));
  const extra = iconKeys.filter((key) => !expectedKeys.includes(key));
  if (missing.length > 0) errors.push(`missing SVG assets: ${missing.join(", ")}`);
  if (extra.length > 0) errors.push(`unexpected SVG assets: ${extra.join(", ")}`);
}

for (const file of files) {
  const content = readFileSync(resolve(iconDirectory, file), "utf8");
  const trimmed = content.trim();
  if (!trimmed.startsWith("<svg") || !trimmed.endsWith("</svg>")) {
    errors.push(`${file}: not a standalone SVG document`);
  }
  if (!trimmed.includes('xmlns="http://www.w3.org/2000/svg"')) {
    errors.push(`${file}: missing SVG namespace`);
  }
}

const validation = validateQuestionBank(QUESTIONS, { iconKeys });
errors.push(...validation.errors);

if (errors.length > 0) {
  for (const error of errors) {
    console.error(`quiz-bank: ${error}`);
  }
  process.exit(1);
}

const counts = QUESTIONS.reduce<Record<string, number>>((acc, question) => {
  acc[question.tier] = (acc[question.tier] ?? 0) + 1;
  return acc;
}, {});
console.log(
  `quiz-bank: ${QUESTIONS.length} questions validated (${Object.entries(counts)
    .map(([tier, count]) => `${tier}: ${count}`)
    .join(", ")}), ${iconKeys.length} icons validated`,
);
