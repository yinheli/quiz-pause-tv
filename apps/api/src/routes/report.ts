import type { ReportDeviceDto, ReportQuizStatsDto, TodayReportResponse } from "@quiz-pause/shared";
import { and, asc, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import type { Hono } from "hono";

import type { Db } from "../db";
import { fail, validationFailed } from "../errors";
import {
  type DeviceRow,
  deviceIsOnline,
  expireAllUnlocks,
  loadActiveDevices,
  loadFamilyByParent,
  membershipDto,
  type UnlockRow,
} from "../family";
import { type AppEnv, getNow, headerJson, requireParent } from "../http";
import { deviceEvents, deviceUsage, quizAttempts, unlocks } from "../schema";
import {
  dateKeyInTimeZone,
  dayBoundsUtc,
  isValidDayString,
  resolveAppTimezone,
  toIso,
} from "../time";

function ratio(numerator: number, denominator: number): number | null {
  return denominator > 0 ? numerator / denominator : null;
}

async function collectQuizStats(
  db: Db,
  deviceId: string,
  day: string,
): Promise<{
  stats: ReportQuizStatsDto;
  raw: {
    gateTriggers: number;
    completedGates: number;
    attempts: number;
    firstTryCorrect: number;
    correctAnswers: number;
    rewardsGranted: number;
    rewardMinutes: number;
  };
}> {
  const attempts = await db
    .select({
      gateId: quizAttempts.gateId,
      correct: quizAttempts.correct,
      rewardGainMinutes: quizAttempts.rewardGainMinutes,
      occurredAt: quizAttempts.occurredAt,
      receivedAt: quizAttempts.receivedAt,
      seq: quizAttempts.seq,
    })
    .from(quizAttempts)
    .where(and(eq(quizAttempts.deviceId, deviceId), eq(quizAttempts.day, day)))
    .orderBy(asc(quizAttempts.occurredAt), asc(quizAttempts.receivedAt), asc(quizAttempts.seq));
  const openGates = await db
    .selectDistinct({ gateId: sql<string | null>`${deviceEvents.data}->>'gateId'` })
    .from(deviceEvents)
    .where(
      and(
        eq(deviceEvents.deviceId, deviceId),
        eq(deviceEvents.day, day),
        eq(deviceEvents.type, "gate_open"),
        sql`${deviceEvents.data}->>'gateId' is not null`,
      ),
    );
  const triggerSet = new Set<string>();
  for (const row of openGates) {
    if (row.gateId) triggerSet.add(row.gateId);
  }
  const attemptGates = new Set<string>();
  const gateFirstCorrect = new Map<string, boolean>();
  const correctGates = new Set<string>();
  let firstTryCorrect = 0;
  let rewardsGranted = 0;
  let rewardMinutes = 0;
  for (const attempt of attempts) {
    attemptGates.add(attempt.gateId);
    triggerSet.add(attempt.gateId);
    if (!gateFirstCorrect.has(attempt.gateId)) {
      gateFirstCorrect.set(attempt.gateId, attempt.correct);
      if (attempt.correct) firstTryCorrect += 1;
    }
    if (attempt.correct) {
      correctGates.add(attempt.gateId);
      rewardMinutes += attempt.rewardGainMinutes ?? 0;
      if ((attempt.rewardGainMinutes ?? 0) > 0) rewardsGranted += 1;
    }
  }
  const gateTriggers = triggerSet.size;
  const completedGates = attemptGates.size;
  const attemptsCount = attempts.length;
  const correctAnswers = correctGates.size;
  const raw = {
    gateTriggers,
    completedGates,
    attempts: attemptsCount,
    firstTryCorrect,
    correctAnswers,
    rewardsGranted,
    rewardMinutes,
  };
  return {
    raw,
    stats: {
      gateTriggers,
      completedGates,
      attempts: attemptsCount,
      completionRate: ratio(completedGates, gateTriggers),
      firstTryCorrect,
      firstTryCorrectRate: ratio(firstTryCorrect, completedGates),
      correctAnswers,
      averageAttempts: ratio(attemptsCount, correctAnswers),
      rewardsGranted,
      rewardMinutes,
    },
  };
}

function unlockRecord(row: UnlockRow) {
  return {
    unlockId: row.id,
    status: row.status,
    startedAt: toIso(row.startedAt),
    endsAt: toIso(row.endsAt),
    endedAt: row.endedAt ? toIso(row.endedAt) : null,
    minutes: row.minutes,
    endedEarly: row.endedEarly,
    initiatorParentId: row.createdByParentId,
  };
}

async function buildDeviceReport(
  db: Db,
  device: DeviceRow,
  day: string,
  now: Date,
  bounds: { start: Date; end: Date },
): Promise<ReportDeviceDto> {
  const usageRows = await db
    .select({
      kind: deviceUsage.kind,
      total: sql<number>`coalesce(sum(${deviceUsage.seconds}), 0)::int`,
    })
    .from(deviceUsage)
    .where(and(eq(deviceUsage.deviceId, device.id), eq(deviceUsage.day, day)))
    .groupBy(deviceUsage.kind);
  let guardedWatchSeconds = 0;
  let parentWatchSeconds = 0;
  for (const row of usageRows) {
    if (row.kind === "child") guardedWatchSeconds = row.total;
    if (row.kind === "parent") parentWatchSeconds = row.total;
  }
  const sessionRows = await db.execute<{ longest: number | null }>(sql`
    SELECT MAX(total)::int AS longest FROM (
      SELECT SUM(${deviceUsage.seconds}) AS total
      FROM ${deviceUsage}
      WHERE ${deviceUsage.deviceId} = ${device.id}
        AND ${deviceUsage.day} = ${day}
        AND ${deviceUsage.kind} = 'child'
      GROUP BY COALESCE(${deviceUsage.sessionId}, 'usage:' || ${deviceUsage.usageId})
    ) AS sessions
  `);
  const longestChildSessionSeconds = sessionRows[0]?.longest ?? 0;
  const quiz = await collectQuizStats(db, device.id, day);
  const eventCounts = await db
    .select({
      type: deviceEvents.type,
      count: sql<number>`count(*)::int`,
    })
    .from(deviceEvents)
    .where(
      and(
        eq(deviceEvents.deviceId, device.id),
        eq(deviceEvents.day, day),
        inArray(deviceEvents.type, ["rest_start", "lock"]),
      ),
    )
    .groupBy(deviceEvents.type);
  let restCount = 0;
  let lockEvents = 0;
  for (const row of eventCounts) {
    if (row.type === "rest_start") restCount = row.count;
    if (row.type === "lock") lockEvents = row.count;
  }
  const unlockRows = await db
    .select()
    .from(unlocks)
    .where(
      and(
        eq(unlocks.deviceId, device.id),
        lt(unlocks.startedAt, bounds.end),
        gt(unlocks.endsAt, bounds.start),
      ),
    )
    .orderBy(desc(unlocks.startedAt));
  return {
    deviceId: device.id,
    deviceName: device.name,
    day,
    online: deviceIsOnline(device, now),
    guardedWatchSeconds,
    parentWatchSeconds,
    longestChildSessionSeconds,
    quiz: quiz.stats,
    restCount,
    lockEvents,
    unlocks: unlockRows.map(unlockRecord),
  };
}

export function registerReportRoutes(app: Hono<AppEnv>, db: Db): void {
  app.get("/api/family/report/today", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, db);
    const family = await loadFamilyByParent(db, auth.parent.id, now);
    if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
    if (!family.membershipActive) {
      fail(403, "MEMBERSHIP_REQUIRED", "今日报告是会员功能。", { feature: "report" });
    }
    const timeZone = resolveAppTimezone();
    const dateParam = c.req.query("date");
    let day: string;
    if (dateParam !== undefined && dateParam.length > 0) {
      if (!isValidDayString(dateParam)) {
        validationFailed("请求参数校验失败", ["date 必须是 YYYY-MM-DD 格式的有效日期"]);
      }
      day = dateParam;
    } else {
      day = dateKeyInTimeZone(now, timeZone);
    }
    await expireAllUnlocks(db, now);
    const bounds = dayBoundsUtc(day, timeZone);
    const deviceRows = await loadActiveDevices(db, family.id);
    const deviceReports: ReportDeviceDto[] = [];
    const totalRaw = {
      gateTriggers: 0,
      completedGates: 0,
      attempts: 0,
      firstTryCorrect: 0,
      correctAnswers: 0,
      rewardsGranted: 0,
      rewardMinutes: 0,
    };
    let totalGuarded = 0;
    let totalParent = 0;
    let totalRest = 0;
    let totalLocks = 0;
    let totalUnlocks = 0;
    for (const device of deviceRows) {
      const report = await buildDeviceReport(db, device, day, now, bounds);
      deviceReports.push(report);
      totalGuarded += report.guardedWatchSeconds;
      totalParent += report.parentWatchSeconds;
      totalRest += report.restCount;
      totalLocks += report.lockEvents;
      totalUnlocks += report.unlocks.length;
      totalRaw.gateTriggers += report.quiz.gateTriggers;
      totalRaw.completedGates += report.quiz.completedGates;
      totalRaw.attempts += report.quiz.attempts;
      totalRaw.firstTryCorrect += report.quiz.firstTryCorrect;
      totalRaw.correctAnswers += report.quiz.correctAnswers;
      totalRaw.rewardsGranted += report.quiz.rewardsGranted;
      totalRaw.rewardMinutes += report.quiz.rewardMinutes;
    }
    const response: TodayReportResponse = {
      date: day,
      membership: membershipDto(family),
      devices: deviceReports,
      totals: {
        guardedWatchSeconds: totalGuarded,
        parentWatchSeconds: totalParent,
        quiz: {
          ...totalRaw,
          completionRate: ratio(totalRaw.completedGates, totalRaw.gateTriggers),
          firstTryCorrectRate: ratio(totalRaw.firstTryCorrect, totalRaw.completedGates),
          averageAttempts: ratio(totalRaw.attempts, totalRaw.correctAnswers),
        },
        restCount: totalRest,
        lockEvents: totalLocks,
        unlockCount: totalUnlocks,
      },
      serverTime: now.toISOString(),
    };
    return headerJson(c, response);
  });
}
