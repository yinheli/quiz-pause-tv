import type {
  QuestionLevel,
  QuizAnswerResponse,
  RewardResultDto,
  RuleParams,
} from "@quiz-pause/shared";
import { and, asc, eq, sql } from "drizzle-orm";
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
import { deviceDailyLedgers, quizAttempts, quizQuestions } from "../schema";
import { canonicalJson, isNonEmptyString, isNonNegativeInt, sha256 } from "../util";
import { validateDayAndOffset } from "../validation";

type AttemptRow = typeof quizAttempts.$inferSelect;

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
  const correctIndex = question ? correctIndexForRow(question) : attempt.optionIndex;
  const explain = question?.explain ?? "";
  let reward: RewardResultDto | null = null;
  if (
    attempt.correct &&
    familyMode === "challenge" &&
    attempt.rewardGainMinutes !== null &&
    attempt.rewardKAfter !== null
  ) {
    const kAfter = attempt.rewardKAfter;
    const kBefore = Math.max(0, kAfter - 1);
    const allowedBeforeMinutes = maxAllowed(rules, kBefore);
    const allowedAfterMinutes = maxAllowed(rules, kAfter);
    const gainMinutes = attempt.rewardGainMinutes;
    reward = {
      kBefore,
      kAfter,
      allowedBeforeSeconds: allowedBeforeMinutes * 60,
      allowedAfterSeconds: allowedAfterMinutes * 60,
      gainMinutes,
      gainSeconds: gainMinutes * 60,
      truncated: attempt.rewardTruncated ?? gainMinutes < rules.B,
      hardCapMinutes: rules.H,
      remainingSeconds: attempt.rewardRemainingSeconds ?? 0,
    };
  }
  return {
    attemptId: attempt.attemptId,
    questionId: attempt.questionId,
    correct: attempt.correct,
    correctIndex,
    explain,
    reward,
    day: attempt.day,
    serverTime,
  };
}

export function registerQuizRoutes(app: Hono<AppEnv>, db: Db): void {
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
    const device = await requireDevice(c, db, now);
    const family = await loadFamilyById(db, device.familyId, now);
    if (!family) fail(401, "DEVICE_UNBOUND", "电视已解绑，请重新绑定");
    const requestedLevel: QuestionLevel = (body.level as QuestionLevel | undefined) ?? "normal";
    const otherLevel: QuestionLevel = requestedLevel === "normal" ? "easy" : "normal";
    const rows = await db
      .select()
      .from(quizQuestions)
      .where(eq(quizQuestions.tier, family.ageTier))
      .orderBy(asc(quizQuestions.id));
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
    const device = await requireDevice(c, db, now);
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
    const family = await loadFamilyById(db, device.familyId, now);
    if (!family) fail(401, "DEVICE_UNBOUND", "电视已解绑，请重新绑定");
    const rules = effectiveRules(family);

    const responseBody = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${device.id}:${attemptId}`}))`);
      const existingRows = await tx
        .select()
        .from(quizAttempts)
        .where(and(eq(quizAttempts.deviceId, device.id), eq(quizAttempts.attemptId, attemptId)))
        .limit(1);
      const existing = existingRows[0];
      if (existing) {
        if (existing.requestHash !== null) {
          if (existing.requestHash !== payloadHash) {
            fail(409, "IDEMPOTENCY_CONFLICT", "相同 attemptId 的作答内容不一致");
          }
        } else if (
          existing.questionId !== questionId ||
          existing.optionIndex !== optionIndex ||
          existing.gateId !== gateId ||
          existing.day !== day
        ) {
          fail(409, "IDEMPOTENCY_CONFLICT", "相同 attemptId 的作答内容不一致");
        }
        if (existing.responseJson !== null && existing.responseJson !== undefined) {
          return existing.responseJson;
        }
        const questionRows = await tx
          .select()
          .from(quizQuestions)
          .where(eq(quizQuestions.id, existing.questionId))
          .limit(1);
        const response = reconstructResponse(
          existing,
          questionRows[0] ?? null,
          family.mode,
          rules,
          now.toISOString(),
        );
        await tx
          .update(quizAttempts)
          .set({ requestHash: payloadHash, responseJson: response })
          .where(and(eq(quizAttempts.deviceId, device.id), eq(quizAttempts.attemptId, attemptId)));
        return response;
      }

      const questionRows = await tx
        .select()
        .from(quizQuestions)
        .where(eq(quizQuestions.id, questionId))
        .limit(1);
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
      const ledgerRows = await tx
        .select({ k: deviceDailyLedgers.k, watchedSeconds: deviceDailyLedgers.watchedSeconds })
        .from(deviceDailyLedgers)
        .where(and(eq(deviceDailyLedgers.deviceId, device.id), eq(deviceDailyLedgers.day, day)))
        .for("update");
      const ledger = ledgerRows[0];
      if (!ledger) throw new Error("ledger missing");
      const priorRows = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(quizAttempts)
        .where(
          and(
            eq(quizAttempts.deviceId, device.id),
            eq(quizAttempts.day, day),
            eq(quizAttempts.gateId, gateId),
          ),
        );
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
          remainingSeconds: Math.max(0, allowedAfterMinutes * 60 - ledger.watchedSeconds),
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
      await tx.insert(quizAttempts).values({
        deviceId: device.id,
        attemptId,
        familyId: family.id,
        day,
        gateId,
        questionId,
        optionIndex,
        correct,
        wrongStreakAfter: null,
        easyNext: null,
        source: "online",
        rewardGainMinutes: reward ? reward.gainMinutes : null,
        rewardTruncated: reward ? reward.truncated : null,
        rewardAllowedMinutes: reward ? Math.round(reward.allowedAfterSeconds / 60) : null,
        rewardRemainingSeconds: reward ? reward.remainingSeconds : null,
        rewardKAfter: reward ? reward.kAfter : null,
        requestHash: payloadHash,
        responseJson: response,
        occurredAt: now,
        receivedAt: now,
      });
      await tx
        .update(deviceDailyLedgers)
        .set({
          attempts: sql`${deviceDailyLedgers.attempts} + 1`,
          correctAnswers: sql`${deviceDailyLedgers.correctAnswers} + ${correct ? 1 : 0}`,
          firstTryCorrect: sql`${deviceDailyLedgers.firstTryCorrect} + ${correct && isFirstForGate ? 1 : 0}`,
          rewardMinutes: sql`${deviceDailyLedgers.rewardMinutes} + ${correct && reward ? reward.gainMinutes : 0}`,
          k: reward ? reward.kAfter : ledger.k,
          updatedAt: now,
        })
        .where(and(eq(deviceDailyLedgers.deviceId, device.id), eq(deviceDailyLedgers.day, day)));
      return response;
    });

    return headerJson(c, responseBody);
  });
}
