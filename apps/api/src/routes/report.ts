import type { ReportDeviceDto, ReportQuizStatsDto, TodayReportResponse } from "@quiz-pause/shared";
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
import {
  dateKeyInTimeZone,
  dayBoundsUtc,
  isValidDayString,
  resolveAppTimezone,
  toIso,
} from "../time";

interface ReportAttemptRow {
  gate_id: string;
  correct: boolean;
  reward_gain_minutes: number | null;
  occurred_at: Date | string;
  received_at: Date | string;
  seq: number;
}

function ratio(numerator: number, denominator: number): number | null {
  return denominator > 0 ? numerator / denominator : null;
}

async function collectQuizStats(
  sql: Db,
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
  const attempts = await sql<ReportAttemptRow[]>`
    SELECT gate_id, correct, reward_gain_minutes, occurred_at, received_at, seq
    FROM quiz_attempts
    WHERE device_id = ${deviceId} AND day = ${day}::date
    ORDER BY occurred_at ASC, received_at ASC, seq ASC
  `;
  const openGates = await sql<Array<{ gate_id: string }>>`
    SELECT DISTINCT data->>'gateId' AS gate_id
    FROM device_events
    WHERE device_id = ${deviceId} AND day = ${day}::date
      AND type = 'gate_open'
      AND data->>'gateId' IS NOT NULL
  `;
  const triggerSet = new Set<string>();
  for (const row of openGates) {
    if (row.gate_id) triggerSet.add(row.gate_id);
  }
  const attemptGates = new Set<string>();
  const gateFirstCorrect = new Map<string, boolean>();
  const correctGates = new Set<string>();
  let firstTryCorrect = 0;
  let rewardsGranted = 0;
  let rewardMinutes = 0;
  for (const attempt of attempts) {
    attemptGates.add(attempt.gate_id);
    triggerSet.add(attempt.gate_id);
    if (!gateFirstCorrect.has(attempt.gate_id)) {
      gateFirstCorrect.set(attempt.gate_id, attempt.correct);
      if (attempt.correct) firstTryCorrect += 1;
    }
    if (attempt.correct) {
      correctGates.add(attempt.gate_id);
      rewardMinutes += attempt.reward_gain_minutes ?? 0;
      if ((attempt.reward_gain_minutes ?? 0) > 0) rewardsGranted += 1;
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
    startedAt: toIso(row.started_at),
    endsAt: toIso(row.ends_at),
    endedAt: row.ended_at ? toIso(row.ended_at) : null,
    minutes: row.minutes,
    endedEarly: row.ended_early,
    initiatorParentId: row.created_by_parent_id,
  };
}

async function buildDeviceReport(
  sql: Db,
  device: DeviceRow,
  day: string,
  now: Date,
  bounds: { start: Date; end: Date },
): Promise<ReportDeviceDto> {
  const usageRows = await sql<Array<{ kind: "child" | "parent"; total: number }>>`
    SELECT kind, COALESCE(SUM(seconds), 0)::int AS total
    FROM device_usage
    WHERE device_id = ${device.id} AND day = ${day}::date
    GROUP BY kind
  `;
  let guardedWatchSeconds = 0;
  let parentWatchSeconds = 0;
  for (const row of usageRows) {
    if (row.kind === "child") guardedWatchSeconds = row.total;
    if (row.kind === "parent") parentWatchSeconds = row.total;
  }
  const sessionRows = await sql<Array<{ longest: number | null }>>`
    SELECT MAX(total)::int AS longest FROM (
      SELECT SUM(seconds) AS total
      FROM device_usage
      WHERE device_id = ${device.id} AND day = ${day}::date AND kind = 'child'
      GROUP BY COALESCE(session_id, 'usage:' || usage_id)
    ) AS sessions
  `;
  const longestChildSessionSeconds = sessionRows[0]?.longest ?? 0;
  const quiz = await collectQuizStats(sql, device.id, day);
  const eventCounts = await sql<Array<{ type: string; count: number }>>`
    SELECT type, count(*)::int AS count
    FROM device_events
    WHERE device_id = ${device.id} AND day = ${day}::date
      AND type IN ('rest_start', 'lock')
    GROUP BY type
  `;
  let restCount = 0;
  let lockEvents = 0;
  for (const row of eventCounts) {
    if (row.type === "rest_start") restCount = row.count;
    if (row.type === "lock") lockEvents = row.count;
  }
  const unlockRows = await sql<UnlockRow[]>`
    SELECT * FROM unlocks
    WHERE device_id = ${device.id}
      AND started_at < ${bounds.end}
      AND ends_at > ${bounds.start}
    ORDER BY started_at DESC
  `;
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

export function registerReportRoutes(app: Hono<AppEnv>, sql: Db): void {
  app.get("/api/family/report/today", async (c) => {
    const now = getNow(c);
    const auth = await requireParent(c, sql);
    const family = await loadFamilyByParent(sql, auth.parent.id, now);
    if (!family) fail(409, "FAMILY_REQUIRED", "请先创建家庭");
    if (!family.membership_active) {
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
    await expireAllUnlocks(sql, now);
    const bounds = dayBoundsUtc(day, timeZone);
    const devices = await loadActiveDevices(sql, family.id);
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
    for (const device of devices) {
      const report = await buildDeviceReport(sql, device, day, now, bounds);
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
