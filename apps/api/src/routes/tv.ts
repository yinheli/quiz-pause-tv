import { and, eq, sql } from "drizzle-orm";
import type { Hono } from "hono";

import type { Db } from "../db";
import { fail, validationFailed } from "../errors";
import type { TvEventHub } from "../events";
import { buildConfigSnapshot, effectiveRules, ensureLedger, loadFamilyById } from "../family";
import { type AppEnv, getNow, headerJson, readJsonBody, requireDevice } from "../http";
import { deviceDailyLedgers, deviceEvents, deviceUsage, devices, quizAttempts } from "../schema";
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

const GUARD_STATUSES = new Set(["watching", "not_watching", "screen_off", "screensaver"]);

type GuardStatus = "watching" | "not_watching" | "screen_off" | "screensaver";

interface StateInput {
  continuousSeconds: number;
  wrongStreak: number;
  gateOpen: boolean;
  gateSuspended: boolean;
  restActive: boolean;
  restEndsAt: Date | null;
  locked: boolean;
  lockReason: "hardcap" | "bypass" | null;
  guardStatus: GuardStatus | null;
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
  let guardStatus: GuardStatus | null = null;
  if (raw.guardStatus !== null && raw.guardStatus !== undefined) {
    if (typeof raw.guardStatus !== "string" || !GUARD_STATUSES.has(raw.guardStatus)) {
      errors.push(
        "state.guardStatus 必须是 watching、not_watching、screen_off、screensaver 或 null",
      );
    } else {
      guardStatus = raw.guardStatus as GuardStatus;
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
    guardStatus,
  };
}

export function registerTvRoutes(app: Hono<AppEnv>, db: Db, events: TvEventHub): void {
  app.get("/api/tv/events", async (c) => {
    const now = getNow(c);
    const device = await requireDevice(c, db, now);
    const encoder = new TextEncoder();
    let cleanup = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        const send = (chunk: string) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            closed = true;
          }
        };
        send(
          `event: ready\ndata: ${JSON.stringify({ deviceId: device.id, serverTime: now.toISOString() })}\n\n`,
        );
        const unsubscribe = events.subscribe(device.id, () => {
          send(
            `event: change\ndata: ${JSON.stringify({ reason: "state_changed", serverTime: new Date().toISOString() })}\n\n`,
          );
        });
        const heartbeat = setInterval(() => send(": ping\n\n"), 15000);
        cleanup = () => {
          if (closed) return;
          closed = true;
          clearInterval(heartbeat);
          unsubscribe();
          try {
            controller.close();
          } catch {
            // Stream may already be closed by the client.
          }
        };
        c.req.raw.signal.addEventListener("abort", () => cleanup(), { once: true });
      },
      cancel() {
        cleanup();
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  });

  app.get("/api/tv/config", async (c) => {
    const now = getNow(c);
    const device = await requireDevice(c, db, now);
    const family = await loadFamilyById(db, device.familyId, now);
    if (!family) fail(401, "DEVICE_UNBOUND", "电视已解绑，请重新绑定");
    return headerJson(c, await buildConfigSnapshot(db, family, device, now));
  });

  app.post("/api/tv/sync", async (c) => {
    const now = getNow(c);
    const device = await requireDevice(c, db, now);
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
    const family = await loadFamilyById(db, device.familyId, now);
    if (!family) fail(401, "DEVICE_UNBOUND", "电视已解绑，请重新绑定");
    const familyRules = effectiveRules(family);

    const acceptedUsageIds: string[] = [];
    const duplicateUsageIds: string[] = [];
    const acceptedEventIds: string[] = [];
    const duplicateEventIds: string[] = [];

    await db.transaction(async (tx) => {
      await ensureLedger(tx, device.id, day, now);
      await tx
        .update(devices)
        .set({
          appliedEpoch: sql`greatest(coalesce(${devices.appliedEpoch}, 0), ${appliedEpoch})`,
          guardStatus: state?.guardStatus ?? null,
        })
        .where(eq(devices.id, device.id));
      for (const usage of usages) {
        const inserted = await tx
          .insert(deviceUsage)
          .values({
            deviceId: device.id,
            usageId: usage.usageId,
            day,
            kind: usage.kind,
            seconds: usage.seconds,
            sessionId: usage.sessionId,
            receivedAt: now,
          })
          .onConflictDoNothing({ target: [deviceUsage.deviceId, deviceUsage.usageId] })
          .returning({ usageId: deviceUsage.usageId });
        if (inserted.length === 0) {
          duplicateUsageIds.push(usage.usageId);
          continue;
        }
        acceptedUsageIds.push(usage.usageId);
        if (usage.kind === "child") {
          await tx
            .update(deviceDailyLedgers)
            .set({
              watchedSeconds: sql`${deviceDailyLedgers.watchedSeconds} + ${usage.seconds}`,
              updatedAt: now,
            })
            .where(
              and(eq(deviceDailyLedgers.deviceId, device.id), eq(deviceDailyLedgers.day, day)),
            );
        } else {
          await tx
            .update(deviceDailyLedgers)
            .set({
              parentSeconds: sql`${deviceDailyLedgers.parentSeconds} + ${usage.seconds}`,
              updatedAt: now,
            })
            .where(
              and(eq(deviceDailyLedgers.deviceId, device.id), eq(deviceDailyLedgers.day, day)),
            );
        }
      }

      for (const event of events) {
        const inserted = await tx
          .insert(deviceEvents)
          .values({
            deviceId: device.id,
            clientEventId: event.clientEventId,
            day,
            type: event.type,
            occurredAt: event.occurredAt,
            data: event.data,
            receivedAt: now,
          })
          .onConflictDoNothing({ target: [deviceEvents.deviceId, deviceEvents.clientEventId] })
          .returning({ clientEventId: deviceEvents.clientEventId });
        if (inserted.length === 0) {
          duplicateEventIds.push(event.clientEventId);
          continue;
        }
        acceptedEventIds.push(event.clientEventId);
        if (event.type === "gate_open") {
          await tx
            .update(deviceDailyLedgers)
            .set({
              gateTriggers: sql`${deviceDailyLedgers.gateTriggers} + 1`,
              updatedAt: now,
            })
            .where(
              and(eq(deviceDailyLedgers.deviceId, device.id), eq(deviceDailyLedgers.day, day)),
            );
        } else if (event.type === "rest_start") {
          await tx
            .update(deviceDailyLedgers)
            .set({
              reminderCount: sql`${deviceDailyLedgers.reminderCount} + 1`,
              updatedAt: now,
            })
            .where(
              and(eq(deviceDailyLedgers.deviceId, device.id), eq(deviceDailyLedgers.day, day)),
            );
        } else if (event.type === "lock") {
          await tx
            .update(deviceDailyLedgers)
            .set({
              lockEvents: sql`${deviceDailyLedgers.lockEvents} + 1`,
              updatedAt: now,
            })
            .where(
              and(eq(deviceDailyLedgers.deviceId, device.id), eq(deviceDailyLedgers.day, day)),
            );
        } else if (event.type === "quiz_answer") {
          const attemptId = event.data.attemptId as string;
          const existingAttempt = await tx
            .select({ attemptId: quizAttempts.attemptId })
            .from(quizAttempts)
            .where(and(eq(quizAttempts.deviceId, device.id), eq(quizAttempts.attemptId, attemptId)))
            .limit(1);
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
          const prior = await tx
            .select({ count: sql<number>`count(*)::int` })
            .from(quizAttempts)
            .where(
              and(
                eq(quizAttempts.deviceId, device.id),
                eq(quizAttempts.day, day),
                eq(quizAttempts.gateId, gateId),
              ),
            );
          const isFirstForGate = (prior[0]?.count ?? 0) === 0;
          await tx.insert(quizAttempts).values({
            deviceId: device.id,
            attemptId,
            familyId: family.id,
            day,
            gateId,
            questionId,
            optionIndex,
            correct,
            wrongStreakAfter,
            easyNext,
            source: "event",
            rewardGainMinutes: reward?.gainMinutes ?? null,
            rewardTruncated: reward?.truncated ?? null,
            rewardAllowedMinutes: allowedMinutes,
            rewardRemainingSeconds: reward?.remainingSeconds ?? null,
            rewardKAfter: reward?.kAfter ?? null,
            requestHash: null,
            responseJson: null,
            occurredAt: event.occurredAt,
            receivedAt: now,
          });
          await tx
            .update(deviceDailyLedgers)
            .set({
              attempts: sql`${deviceDailyLedgers.attempts} + 1`,
              correctAnswers: sql`${deviceDailyLedgers.correctAnswers} + ${correct ? 1 : 0}`,
              firstTryCorrect: sql`${deviceDailyLedgers.firstTryCorrect} + ${correct && isFirstForGate ? 1 : 0}`,
              rewardMinutes: sql`${deviceDailyLedgers.rewardMinutes} + ${correct && reward ? reward.gainMinutes : 0}`,
              k: sql`greatest(${deviceDailyLedgers.k}, ${correct && reward ? reward.kAfter : 0})`,
              updatedAt: now,
            })
            .where(
              and(eq(deviceDailyLedgers.deviceId, device.id), eq(deviceDailyLedgers.day, day)),
            );
        }
      }

      if (state) {
        await tx
          .update(deviceDailyLedgers)
          .set({
            continuousSeconds: state.continuousSeconds,
            wrongStreak: state.wrongStreak,
            gateOpen: state.gateOpen,
            gateSuspended: state.gateSuspended,
            restActive: state.restActive,
            restEndsAt: state.restEndsAt,
            locked: state.locked,
            lockReason: state.lockReason,
            updatedAt: now,
          })
          .where(and(eq(deviceDailyLedgers.deviceId, device.id), eq(deviceDailyLedgers.day, day)));
      }
    });

    const updatedDeviceRows = await db
      .select()
      .from(devices)
      .where(eq(devices.id, device.id))
      .limit(1);
    const updatedDevice = updatedDeviceRows[0] ?? device;
    const refreshedFamily = (await loadFamilyById(db, family.id, now)) ?? family;
    const config = await buildConfigSnapshot(db, refreshedFamily, updatedDevice, now, day);
    return headerJson(c, {
      serverTime: now.toISOString(),
      day,
      accepted: { usageIds: acceptedUsageIds, eventIds: acceptedEventIds },
      duplicates: { usageIds: duplicateUsageIds, eventIds: duplicateEventIds },
      config,
    });
  });
}
