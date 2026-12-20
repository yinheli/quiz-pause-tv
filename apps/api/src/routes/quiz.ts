import type {
  QuestionLevel,
  QuizAnswerResponse,
  RewardResultDto,
  RuleParams,
} from "@quiz-pause/shared";
import type { Hono } from "hono";
import type { Db } from "../db";
import { fail, validationFailed } from "../errors";
import { effectiveRules, ensureLedger, loadFamilyById } from "../family";
import { type AppEnv, getNow, headerJson, readJsonBody, requireDevice } from "../http";
import {
  correctIndexForRow,
  optionsForRow,
  type QuestionRow,
  questionPublicDto,
} from "../questions";
import { canonicalJson, isNonEmptyString, isNonNegativeInt, sha256 } from "../util";
import { validateDayAndOffset } from "../validation";

interface AttemptRow {
  seq: number;
  device_id: string;
  attempt_id: string;
  family_id: string;
  day: string;
  gate_id: string;
  question_id: string;
  option_index: number;
  correct: boolean;
  wrong_streak_after: number | null;
  easy_next: boolean | null;
  source: string;
  reward_gain_minutes: number | null;
  reward_truncated: boolean | null;
  reward_allowed_minutes: number | null;
  reward_remaining_seconds: number | null;
  reward_k_after: number | null;
  request_hash: string | null;
  response_json: unknown;
}

function maxAllowed(rules: RuleParams, k: number): number {
  return Math.max(0, Math.min(rules.D + k * rules.B, rules.H));
}

function reconstructResponse(
  attempt: AttemptRow,
  question: QuestionRow | null,
  familyMode: "challenge" | "gentle",
  rules: RuleParams,
  serverTime: string,
): QuizAnswerResponse {
  const correctIndex = question ? correctIndexForRow(question) : attempt.option_index;
  const explain = question?.explain ?? "";
  let reward: RewardResultDto | null = null;
  if (
    attempt.correct &&
    familyMode === "challenge" &&
    attempt.reward_gain_minutes !== null &&
    attempt.reward_k_after !== null
  ) {
    const kAfter = attempt.reward_k_after;
    const kBefore = Math.max(0, kAfter - 1);
    const allowedBeforeMinutes = maxAllowed(rules, kBefore);
    const allowedAfterMinutes = maxAllowed(rules, kAfter);
    const gainMinutes = attempt.reward_gain_minutes;
    reward = {
      kBefore,
      kAfter,
      allowedBeforeSeconds: allowedBeforeMinutes * 60,
      allowedAfterSeconds: allowedAfterMinutes * 60,
      gainMinutes,
      gainSeconds: gainMinutes * 60,
      truncated: attempt.reward_truncated ?? gainMinutes < rules.B,
      hardCapMinutes: rules.H,
      remainingSeconds: attempt.reward_remaining_seconds ?? 0,
    };
  }
  return {
    attemptId: attempt.attempt_id,
    questionId: attempt.question_id,
    correct: attempt.correct,
    correctIndex,
    explain,
    reward,
    day: attempt.day,
    serverTime,
  };
}

export function registerQuizRoutes(app: Hono<AppEnv>, sql: Db): void {
  app.post("/api/quiz/next", async (c) => {
    const now = getNow(c);
    const body = await readJsonBody(c);
    const errors: string[] = [];
    if (body.level !== undefined && body.level !== "normal" && body.level !== "easy") {
      errors.push("level 只能是 normal 或 easy");
    }
    let excludeIds: string[] = [];
    if (body.excludeQuestionIds !== undefined) {
      if (!Array.isArray(body.excludeQuestionIds)) {
        errors.push("excludeQuestionIds 必须是字符串数组");
      } else if (body.excludeQuestionIds.length > 50) {
        errors.push("excludeQuestionIds 最多 50 个");
      } else if (!body.excludeQuestionIds.every((item) => typeof item === "string")) {
        errors.push("excludeQuestionIds 必须是字符串数组");
      } else {
        excludeIds = body.excludeQuestionIds as string[];
      }
    }
    if (errors.length > 0) validationFailed("请求参数校验失败", errors);
    const validatedDay = validateDayAndOffset(body, now);
    const device = await requireDevice(c, sql, now);
    const family = await loadFamilyById(sql, device.family_id, now);
    if (!family) fail(401, "DEVICE_UNBOUND", "电视已解绑，请重新绑定");
    const requestedLevel: QuestionLevel = (body.level as QuestionLevel | undefined) ?? "normal";
    const otherLevel: QuestionLevel = requestedLevel === "normal" ? "easy" : "normal";
    const rows = await sql<QuestionRow[]>`
      SELECT * FROM quiz_questions
      WHERE tier = ${family.age_tier}
      ORDER BY id ASC
    `;
    if (rows.length === 0) {
      fail(404, "QUIZ_QUESTION_NOT_FOUND", "当前年龄档暂无可用题目");
    }
    const excluded = new Set(excludeIds);
    const pick =
      rows.find((row) => row.level === requestedLevel && !excluded.has(row.id)) ??
      rows.find((row) => row.level === otherLevel && !excluded.has(row.id)) ??
      rows.find((row) => row.level === requestedLevel) ??
      rows.find((row) => row.level === otherLevel) ??
      rows[0];
    if (!pick) fail(404, "QUIZ_QUESTION_NOT_FOUND", "当前年龄档暂无可用题目");
    return headerJson(c, {
      question: questionPublicDto(pick),
      day: validatedDay.day,
      serverTime: now.toISOString(),
    });
  });

  app.post("/api/quiz/answer", async (c) => {
    const now = getNow(c);
    const device = await requireDevice(c, sql, now);
    const body = await readJsonBody(c);
    const errors: string[] = [];
    if (!isNonEmptyString(body.attemptId)) errors.push("attemptId 必须是非空字符串");
    if (!isNonEmptyString(body.questionId)) errors.push("questionId 必须是非空字符串");
    if (!isNonNegativeInt(body.optionIndex)) errors.push("optionIndex 必须是非负整数");
    if (!isNonEmptyString(body.gateId)) errors.push("gateId 必须是非空字符串");
    if (errors.length > 0) validationFailed("请求参数校验失败", errors);
    const validatedDay = validateDayAndOffset(body, now);
    const attemptId = body.attemptId as string;
    const questionId = body.questionId as string;
    const optionIndex = body.optionIndex as number;
    const gateId = body.gateId as string;
    const day = validatedDay.day;
    const payloadHash = sha256(
      canonicalJson({
        questionId,
        optionIndex,
        day,
        utcOffsetMinutes: validatedDay.utcOffsetMinutes,
        gateId,
      }),
    );
    const family = await loadFamilyById(sql, device.family_id, now);
    if (!family) fail(401, "DEVICE_UNBOUND", "电视已解绑，请重新绑定");
    const rules = effectiveRules(family);

    const responseBody = await sql.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext(${`${device.id}:${attemptId}`}))`;
      const existingRows = await tx<AttemptRow[]>`
        SELECT seq, device_id, attempt_id, family_id, day::text AS day, gate_id, question_id,
               option_index, correct, wrong_streak_after, easy_next, source,
               reward_gain_minutes, reward_truncated, reward_allowed_minutes,
               reward_remaining_seconds, reward_k_after, request_hash, response_json
        FROM quiz_attempts
        WHERE device_id = ${device.id} AND attempt_id = ${attemptId}
      `;
      const existing = existingRows[0];
      if (existing) {
        if (existing.request_hash !== null) {
          if (existing.request_hash !== payloadHash) {
            fail(409, "IDEMPOTENCY_CONFLICT", "相同 attemptId 的作答内容不一致");
          }
        } else if (
          existing.question_id !== questionId ||
          existing.option_index !== optionIndex ||
          existing.gate_id !== gateId ||
          existing.day !== day
        ) {
          fail(409, "IDEMPOTENCY_CONFLICT", "相同 attemptId 的作答内容不一致");
        }
        if (existing.response_json !== null && existing.response_json !== undefined) {
          return existing.response_json as QuizAnswerResponse;
        }
        const questionRows = await tx<QuestionRow[]>`
          SELECT * FROM quiz_questions WHERE id = ${existing.question_id}
        `;
        const response = reconstructResponse(
          existing,
          questionRows[0] ?? null,
          family.mode,
          rules,
          now.toISOString(),
        );
        await tx`
          UPDATE quiz_attempts
          SET request_hash = ${payloadHash}, response_json = ${JSON.stringify(response)}::jsonb
          WHERE device_id = ${device.id} AND attempt_id = ${attemptId}
        `;
        return response;
      }

      const questionRows = await tx<QuestionRow[]>`
        SELECT * FROM quiz_questions WHERE id = ${questionId}
      `;
      const question = questionRows[0];
      if (!question) fail(404, "QUIZ_QUESTION_NOT_FOUND", "题目不存在");
      const options = optionsForRow(question);
      if (optionIndex < 0 || optionIndex >= options.length) {
        fail(422, "VALIDATION_FAILED", "选项下标无效", {
          errors: ["optionIndex 超出题目选项范围"],
        });
      }
      const correctIndex = correctIndexForRow(question);
      const correct = optionIndex === correctIndex;
      await ensureLedger(tx, device.id, day, now);
      await tx`
        SELECT 1 FROM device_daily_ledgers
        WHERE device_id = ${device.id} AND day = ${day}::date
        FOR UPDATE
      `;
      const ledgerRows = await tx<
        Array<{
          k: number;
          watched_seconds: number;
        }>
      >`
        SELECT k, watched_seconds FROM device_daily_ledgers
        WHERE device_id = ${device.id} AND day = ${day}::date
      `;
      const ledger = ledgerRows[0];
      if (!ledger) throw new Error("ledger missing");
      const priorRows = await tx<Array<{ count: number }>>`
        SELECT count(*)::int AS count FROM quiz_attempts
        WHERE device_id = ${device.id} AND day = ${day}::date AND gate_id = ${gateId}
      `;
      const isFirstForGate = (priorRows[0]?.count ?? 0) === 0;

      let reward: RewardResultDto | null = null;
      if (correct && family.mode === "challenge") {
        const kBefore = ledger.k;
        const kAfter = kBefore + 1;
        const allowedBeforeMinutes = maxAllowed(rules, kBefore);
        const allowedAfterMinutes = maxAllowed(rules, kAfter);
        const gainMinutes = Math.max(0, allowedAfterMinutes - allowedBeforeMinutes);
        reward = {
          kBefore,
          kAfter,
          allowedBeforeSeconds: allowedBeforeMinutes * 60,
          allowedAfterSeconds: allowedAfterMinutes * 60,
          gainMinutes,
          gainSeconds: gainMinutes * 60,
          truncated: gainMinutes < rules.B,
          hardCapMinutes: rules.H,
          remainingSeconds: Math.max(0, allowedAfterMinutes * 60 - ledger.watched_seconds),
        };
      }

      const response: QuizAnswerResponse = {
        attemptId,
        questionId,
        correct,
        correctIndex,
        explain: question.explain,
        reward,
        day,
        serverTime: now.toISOString(),
      };
      await tx`
        INSERT INTO quiz_attempts
          (device_id, attempt_id, family_id, day, gate_id, question_id, option_index, correct,
           wrong_streak_after, easy_next, source, reward_gain_minutes, reward_truncated,
           reward_allowed_minutes, reward_remaining_seconds, reward_k_after, request_hash,
           response_json, occurred_at, received_at)
        VALUES
          (${device.id}, ${attemptId}, ${family.id}, ${day}::date, ${gateId}, ${questionId},
           ${optionIndex}, ${correct}, null, null, 'online',
           ${reward ? reward.gainMinutes : null}, ${reward ? reward.truncated : null},
           ${reward ? Math.round(reward.allowedAfterSeconds / 60) : null},
           ${reward ? reward.remainingSeconds : null}, ${reward ? reward.kAfter : null},
           ${payloadHash}, ${JSON.stringify(response)}::jsonb, ${now}, ${now})
      `;
      await tx`
        UPDATE device_daily_ledgers
        SET attempts = attempts + 1,
            correct_answers = correct_answers + ${correct ? 1 : 0},
            first_try_correct = first_try_correct + ${correct && isFirstForGate ? 1 : 0},
            reward_minutes = reward_minutes + ${correct && reward ? reward.gainMinutes : 0},
            k = ${reward ? reward.kAfter : ledger.k},
            updated_at = ${now}
        WHERE device_id = ${device.id} AND day = ${day}::date
      `;
      return response;
    });

    return headerJson(c, responseBody);
  });
}
