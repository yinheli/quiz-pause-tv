import type { Hono } from "hono";
import type { Db } from "../db";
import { fail, validationFailed } from "../errors";
import {
  buildConfigSnapshot,
  type DeviceRow,
  effectiveRules,
  ensureLedger,
  loadFamilyById,
} from "../family";
import { type AppEnv, getNow, headerJson, readJsonBody, requireDevice } from "../http";
import { isNonEmptyString, isNonNegativeInt, isRecord } from "../util";
import { isPlainObject, validateDayAndOffset } from "../validation";

const EVENT_TYPES = new Set([
  "gate_open",
  "gate_suspended",
  "quiz_answer",
  "rest_start",
  "rest_end",
  "lock",
  "unlocked_by_rules",
]);

interface UsageInput {
  usageId: string;
  kind: "child" | "parent";
  seconds: number;
  sessionId: string | null;
}

interface QuizRewardInput {
  gainMinutes: number;
  truncated: boolean;
  allowedMinutes: number;
  remainingSeconds: number;
  kAfter: number;
}

interface NormalizedEvent {
  clientEventId: string;
  type: string;
  occurredAt: Date;
  data: Record<string, unknown>;
  quizReward: QuizRewardInput | null;
}

interface StateInput {
  continuousSeconds: number;
  wrongStreak: number;
  gateOpen: boolean;
  gateSuspended: boolean;
  restActive: boolean;
  restEndsAt: Date | null;
  locked: boolean;
  lockReason: "hardcap" | "bypass" | null;
}

function parseUsage(raw: unknown, index: number, errors: string[]): UsageInput | null {
  if (!isRecord(raw)) {
    errors.push(`usage[${index}] 必须是对象`);
    return null;
  }
  const usageId = raw.usageId;
  const kind = raw.kind;
  const seconds = raw.seconds;
  if (!isNonEmptyString(usageId)) errors.push(`usage[${index}].usageId 必须是非空字符串`);
  if (kind !== "child" && kind !== "parent") {
    errors.push(`usage[${index}].kind 必须是 child 或 parent`);
  }
  if (!isNonNegativeInt(seconds)) {
    errors.push(`usage[${index}].seconds 必须是非负整数`);
  }
  let sessionId: string | null = null;
  if (raw.sessionId !== undefined && raw.sessionId !== null) {
    if (!isNonEmptyString(raw.sessionId)) {
      errors.push(`usage[${index}].sessionId 必须是非空字符串`);
    } else {
      sessionId = raw.sessionId;
    }
  }
  if (
    typeof usageId !== "string" ||
    (kind !== "child" && kind !== "parent") ||
    typeof seconds !== "number"
  ) {
    return null;
  }
  return { usageId, kind, seconds, sessionId };
}

function parseQuizReward(raw: unknown, prefix: string, errors: string[]): QuizRewardInput | null {
  if (raw === null || raw === undefined) return null;
  if (!isRecord(raw)) {
    errors.push(`${prefix} 必须是对象或 null`);
    return null;
  }
  const gainMinutes = raw.gainMinutes;
  const truncated = raw.truncated;
  const allowedMinutes = raw.allowedMinutes;
  const remainingSeconds = raw.remainingSeconds;
  const kAfter = raw.kAfter;
  if (!isNonNegativeInt(gainMinutes)) errors.push(`${prefix}.gainMinutes 必须是非负整数`);
  if (typeof truncated !== "boolean") errors.push(`${prefix}.truncated 必须是布尔值`);
  if (!isNonNegativeInt(allowedMinutes)) errors.push(`${prefix}.allowedMinutes 必须是非负整数`);
  if (!isNonNegativeInt(remainingSeconds)) {
    errors.push(`${prefix}.remainingSeconds 必须是非负整数`);
  }
  if (!isNonNegativeInt(kAfter)) errors.push(`${prefix}.kAfter 必须是非负整数`);
  if (
    typeof gainMinutes !== "number" ||
    typeof truncated !== "boolean" ||
    typeof allowedMinutes !== "number" ||
    typeof remainingSeconds !== "number" ||
    typeof kAfter !== "number"
  ) {
    return null;
  }
  return { gainMinutes, truncated, allowedMinutes, remainingSeconds, kAfter };
}

function parseEvent(raw: unknown, index: number, errors: string[]): NormalizedEvent | null {
  if (!isRecord(raw)) {
    errors.push(`events[${index}] 必须是对象`);
    return null;
  }
  const prefix = `events[${index}]`;
  const clientEventId = raw.clientEventId;
  const type = raw.type;
  const occurredAtRaw = raw.occurredAt;
  if (!isNonEmptyString(clientEventId)) errors.push(`${prefix}.clientEventId 必须是非空字符串`);
  if (typeof type !== "string" || !EVENT_TYPES.has(type)) {
    errors.push(`${prefix}.type 不是支持的事件类型`);
  }
  const occurredAt =
    typeof occurredAtRaw === "string" ? new Date(occurredAtRaw) : new Date(Number.NaN);
  if (Number.isNaN(occurredAt.getTime())) {
    errors.push(`${prefix}.occurredAt 必须是 ISO 8601 时间`);
  }
  const dataRaw = raw.data === undefined ? {} : raw.data;
  if (!isPlainObject(dataRaw)) {
    errors.push(`${prefix}.data 必须是对象`);
    return null;
  }
  const data: Record<string, unknown> = { ...dataRaw };
  let quizReward: QuizRewardInput | null = null;
  if (typeof type === "string") {
    switch (type) {
      case "gate_open":
        if (!isNonEmptyString(data.gateId)) errors.push(`${prefix}.data.gateId 必须是非空字符串`);
        break;
      case "gate_suspended":
        if (data.gateId !== null && data.gateId !== undefined && !isNonEmptyString(data.gateId)) {
          errors.push(`${prefix}.data.gateId 必须是字符串或 null`);
        }
        data.gateId = data.gateId ?? null;
        break;
      case "rest_start":
        if (typeof data.minutesLabel !== "number" || !Number.isFinite(data.minutesLabel)) {
          errors.push(`${prefix}.data.minutesLabel 必须是数字`);
        }
        if (typeof data.restMinutes !== "number" || !Number.isFinite(data.restMinutes)) {
          errors.push(`${prefix}.data.restMinutes 必须是数字`);
        }
        break;
      case "lock":
        if (data.reason !== "hardcap" && data.reason !== "bypass") {
          errors.push(`${prefix}.data.reason 必须是 hardcap 或 bypass`);
        }
        break;
      case "quiz_answer": {
        if (!isNonEmptyString(data.attemptId))
          errors.push(`${prefix}.data.attemptId 必须是非空字符串`);
        if (!isNonEmptyString(data.gateId)) errors.push(`${prefix}.data.gateId 必须是非空字符串`);
        if (!isNonEmptyString(data.questionId)) {
          errors.push(`${prefix}.data.questionId 必须是非空字符串`);
        }
        if (!isNonNegativeInt(data.optionIndex)) {
          errors.push(`${prefix}.data.optionIndex 必须是非负整数`);
        }
        if (typeof data.correct !== "boolean") errors.push(`${prefix}.data.correct 必须是布尔值`);
        if (!isNonNegativeInt(data.wrongStreakAfter)) {
          errors.push(`${prefix}.data.wrongStreakAfter 必须是非负整数`);
        }
        if (typeof data.easyNext !== "boolean") errors.push(`${prefix}.data.easyNext 必须是布尔值`);
        quizReward = parseQuizReward(data.reward, `${prefix}.data.reward`, errors);
        break;
      }
      default:
        break;
    }
  }
  if (!isNonEmptyString(clientEventId) || typeof type !== "string") return null;
  return {
    clientEventId,
    type,
    occurredAt,
    data,
    quizReward,
  };
}

function parseState(raw: unknown, errors: string[]): StateInput | null {
  if (!isPlainObject(raw)) {
    errors.push("state 必须是对象");
    return null;
  }
  if (!isNonNegativeInt(raw.continuousSeconds)) {
    errors.push("state.continuousSeconds 必须是非负整数");
  }
  if (!isNonNegativeInt(raw.wrongStreak)) {
    errors.push("state.wrongStreak 必须是非负整数");
  }
  for (const field of ["gateOpen", "gateSuspended", "restActive", "locked"] as const) {
    if (typeof raw[field] !== "boolean") errors.push(`state.${field} 必须是布尔值`);
  }
  let restEndsAt: Date | null = null;
  if (raw.restEndsAt !== null && raw.restEndsAt !== undefined) {
    if (typeof raw.restEndsAt !== "string") {
      errors.push("state.restEndsAt 必须是 ISO 时间或 null");
    } else {
      const parsed = new Date(raw.restEndsAt);
      if (Number.isNaN(parsed.getTime())) {
        errors.push("state.restEndsAt 必须是 ISO 时间或 null");
      } else {
        restEndsAt = parsed;
      }
    }
  }
  if (raw.lockReason !== null && raw.lockReason !== undefined) {
    if (raw.lockReason !== "hardcap" && raw.lockReason !== "bypass") {
      errors.push("state.lockReason 必须是 hardcap、bypass 或 null");
    }
  }
  if (
    typeof raw.continuousSeconds !== "number" ||
    typeof raw.wrongStreak !== "number" ||
    typeof raw.gateOpen !== "boolean" ||
    typeof raw.gateSuspended !== "boolean" ||
    typeof raw.restActive !== "boolean" ||
    typeof raw.locked !== "boolean"
  ) {
    return null;
  }
  return {
    continuousSeconds: raw.continuousSeconds,
    wrongStreak: raw.wrongStreak,
    gateOpen: raw.gateOpen,
    gateSuspended: raw.gateSuspended,
    restActive: raw.restActive,
    restEndsAt,
    locked: raw.locked,
    lockReason: (raw.lockReason as "hardcap" | "bypass" | null | undefined) ?? null,
  };
}

export function registerTvRoutes(app: Hono<AppEnv>, sql: Db): void {
  app.get("/api/tv/config", async (c) => {
    const now = getNow(c);
    const device = await requireDevice(c, sql, now);
    const family = await loadFamilyById(sql, device.family_id, now);
    if (!family) fail(401, "DEVICE_UNBOUND", "电视已解绑，请重新绑定");
    return headerJson(c, await buildConfigSnapshot(sql, family, device, now));
  });

  app.post("/api/tv/sync", async (c) => {
    const now = getNow(c);
    const device = await requireDevice(c, sql, now);
    const body = await readJsonBody(c);
    const validatedDay = validateDayAndOffset(body, now);
    const errors: string[] = [];
    if (!isNonEmptyString(body.batchId)) errors.push("batchId 必须是非空字符串");
    if (!isNonNegativeInt(body.appliedEpoch)) errors.push("appliedEpoch 必须是非负整数");
    const usageRaw = body.usage === undefined ? [] : body.usage;
    const eventsRaw = body.events === undefined ? [] : body.events;
    if (!Array.isArray(usageRaw)) errors.push("usage 必须是数组");
    if (!Array.isArray(eventsRaw)) errors.push("events 必须是数组");
    if (Array.isArray(usageRaw) && usageRaw.length > 500) errors.push("usage 单次最多 500 条");
    if (Array.isArray(eventsRaw) && eventsRaw.length > 500) errors.push("events 单次最多 500 条");
    const usages: UsageInput[] = [];
    if (Array.isArray(usageRaw)) {
      usageRaw.forEach((item, index) => {
        const parsed = parseUsage(item, index, errors);
        if (parsed) usages.push(parsed);
      });
    }
    const events: NormalizedEvent[] = [];
    if (Array.isArray(eventsRaw)) {
      eventsRaw.forEach((item, index) => {
        const parsed = parseEvent(item, index, errors);
        if (parsed) events.push(parsed);
      });
    }
    const state = parseState(body.state, errors);
    if (errors.length > 0) validationFailed("同步请求校验失败", errors);

    const appliedEpoch = body.appliedEpoch as number;
    const day = validatedDay.day;
    const family = await loadFamilyById(sql, device.family_id, now);
    if (!family) fail(401, "DEVICE_UNBOUND", "电视已解绑，请重新绑定");
    const familyRules = effectiveRules(family);

    const acceptedUsageIds: string[] = [];
    const duplicateUsageIds: string[] = [];
    const acceptedEventIds: string[] = [];
    const duplicateEventIds: string[] = [];

    await sql.begin(async (tx) => {
      await ensureLedger(tx, device.id, day, now);
      await tx`
        UPDATE devices
        SET applied_epoch = GREATEST(COALESCE(applied_epoch, 0), ${appliedEpoch})
        WHERE id = ${device.id}
      `;
      for (const usage of usages) {
        const inserted = await tx<Array<{ usage_id: string }>>`
          INSERT INTO device_usage (device_id, usage_id, day, kind, seconds, session_id, received_at)
          VALUES (${device.id}, ${usage.usageId}, ${day}::date, ${usage.kind}, ${usage.seconds}, ${usage.sessionId}, ${now})
          ON CONFLICT (device_id, usage_id) DO NOTHING
          RETURNING usage_id
        `;
        if (inserted.length === 0) {
          duplicateUsageIds.push(usage.usageId);
          continue;
        }
        acceptedUsageIds.push(usage.usageId);
        if (usage.kind === "child") {
          await tx`
            UPDATE device_daily_ledgers
            SET watched_seconds = watched_seconds + ${usage.seconds}, updated_at = ${now}
            WHERE device_id = ${device.id} AND day = ${day}::date
          `;
        } else {
          await tx`
            UPDATE device_daily_ledgers
            SET parent_seconds = parent_seconds + ${usage.seconds}, updated_at = ${now}
            WHERE device_id = ${device.id} AND day = ${day}::date
          `;
        }
      }

      for (const event of events) {
        const inserted = await tx<Array<{ client_event_id: string }>>`
          INSERT INTO device_events (device_id, client_event_id, day, type, occurred_at, data, received_at)
          VALUES (
            ${device.id}, ${event.clientEventId}, ${day}::date, ${event.type}, ${event.occurredAt},
            ${JSON.stringify(event.data)}::jsonb, ${now}
          )
          ON CONFLICT (device_id, client_event_id) DO NOTHING
          RETURNING client_event_id
        `;
        if (inserted.length === 0) {
          duplicateEventIds.push(event.clientEventId);
          continue;
        }
        acceptedEventIds.push(event.clientEventId);
        if (event.type === "gate_open") {
          await tx`
            UPDATE device_daily_ledgers
            SET gate_triggers = gate_triggers + 1, updated_at = ${now}
            WHERE device_id = ${device.id} AND day = ${day}::date
          `;
        } else if (event.type === "rest_start") {
          await tx`
            UPDATE device_daily_ledgers
            SET reminder_count = reminder_count + 1, updated_at = ${now}
            WHERE device_id = ${device.id} AND day = ${day}::date
          `;
        } else if (event.type === "lock") {
          await tx`
            UPDATE device_daily_ledgers
            SET lock_events = lock_events + 1, updated_at = ${now}
            WHERE device_id = ${device.id} AND day = ${day}::date
          `;
        } else if (event.type === "quiz_answer") {
          const attemptId = event.data.attemptId as string;
          const existingAttempt = await tx<Array<{ attempt_id: string }>>`
            SELECT attempt_id FROM quiz_attempts
            WHERE device_id = ${device.id} AND attempt_id = ${attemptId}
          `;
          if (existingAttempt.length > 0) continue;
          const gateId = event.data.gateId as string;
          const questionId = event.data.questionId as string;
          const optionIndex = event.data.optionIndex as number;
          const correct = event.data.correct as boolean;
          const wrongStreakAfter = event.data.wrongStreakAfter as number;
          const easyNext = event.data.easyNext as boolean;
          const reward = event.quizReward;
          const allowedMinutes =
            reward !== null ? Math.min(reward.allowedMinutes, familyRules.H) : null;
          const prior = await tx<Array<{ count: number }>>`
            SELECT count(*)::int AS count FROM quiz_attempts
            WHERE device_id = ${device.id} AND day = ${day}::date AND gate_id = ${gateId}
          `;
          const isFirstForGate = (prior[0]?.count ?? 0) === 0;
          await tx`
            INSERT INTO quiz_attempts
              (device_id, attempt_id, family_id, day, gate_id, question_id, option_index, correct,
               wrong_streak_after, easy_next, source, reward_gain_minutes, reward_truncated,
               reward_allowed_minutes, reward_remaining_seconds, reward_k_after, request_hash,
               response_json, occurred_at, received_at)
            VALUES
              (${device.id}, ${attemptId}, ${family.id}, ${day}::date, ${gateId}, ${questionId},
               ${optionIndex}, ${correct}, ${wrongStreakAfter}, ${easyNext}, 'event',
               ${reward?.gainMinutes ?? null}, ${reward?.truncated ?? null}, ${allowedMinutes},
               ${reward?.remainingSeconds ?? null}, ${reward?.kAfter ?? null}, null, null,
               ${event.occurredAt}, ${now})
          `;
          await tx`
            UPDATE device_daily_ledgers
            SET attempts = attempts + 1,
                correct_answers = correct_answers + ${correct ? 1 : 0},
                first_try_correct = first_try_correct + ${correct && isFirstForGate ? 1 : 0},
                reward_minutes = reward_minutes + ${correct && reward ? reward.gainMinutes : 0},
                k = GREATEST(k, ${correct && reward ? reward.kAfter : 0}),
                updated_at = ${now}
            WHERE device_id = ${device.id} AND day = ${day}::date
          `;
        }
      }

      if (state) {
        await tx`
          UPDATE device_daily_ledgers
          SET continuous_seconds = ${state.continuousSeconds},
              wrong_streak = ${state.wrongStreak},
              gate_open = ${state.gateOpen},
              gate_suspended = ${state.gateSuspended},
              rest_active = ${state.restActive},
              rest_ends_at = ${state.restEndsAt},
              locked = ${state.locked},
              lock_reason = ${state.lockReason},
              updated_at = ${now}
          WHERE device_id = ${device.id} AND day = ${day}::date
        `;
      }
    });

    const updatedDeviceRows = await sql<DeviceRow[]>`
      SELECT * FROM devices WHERE id = ${device.id}
    `;
    const updatedDevice = updatedDeviceRows[0] ?? device;
    const refreshedFamily = (await loadFamilyById(sql, family.id, now)) ?? family;
    const config = await buildConfigSnapshot(sql, refreshedFamily, updatedDevice, now, day);
    return headerJson(c, {
      serverTime: now.toISOString(),
      day,
      accepted: { usageIds: acceptedUsageIds, eventIds: acceptedEventIds },
      duplicates: { usageIds: duplicateUsageIds, eventIds: duplicateEventIds },
      config,
    });
  });
}
