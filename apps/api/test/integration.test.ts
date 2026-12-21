import { afterAll, beforeAll, expect, test } from "bun:test";

import { QUESTIONS } from "@quiz-pause/quiz-bank";
import type { Hono } from "hono";

import { createApp } from "../src/app";
import type { Database } from "../src/db";
import { fail } from "../src/errors";
import { createEventHub, type TvEventHub } from "../src/events";
import type { AppEnv } from "../src/http";
import { resetDatabase } from "../src/reset";
import type { WxGateway } from "../src/wx";
import { ADMIN_TOKEN, api, prepareTestDatabase } from "./helpers";

let database: Database;
let app: Hono<AppEnv>;
let nowMs = Date.UTC(2026, 11, 20, 4, 0, 0);
const day = "2026-12-20";
const offset = 480;

function advance(ms: number): void {
  nowMs += ms;
}

function stubWxGateway(mapping: Record<string, string>): WxGateway {
  return {
    async codeToSession(code: string) {
      if (code === "invalid-code") fail(401, "WX_CODE_INVALID", "微信登录凭证无效，请重试");
      const openid = mapping[code];
      if (!openid) fail(502, "WX_UPSTREAM_ERROR", "微信服务暂时不可用");
      return { openid };
    },
  };
}

function state(overrides: Record<string, unknown> = {}) {
  return {
    continuousSeconds: 0,
    wrongStreak: 0,
    gateOpen: false,
    gateSuspended: false,
    restActive: false,
    restEndsAt: null,
    locked: false,
    lockReason: null,
    guardStatus: null,
    ...overrides,
  };
}

async function loginParent(devUserId: string, displayName: string): Promise<string> {
  const login = await api(app, "POST", "/api/auth/dev-login", {
    key: null,
    body: { devUserId, displayName },
  });
  expect(login.status).toBe(200);
  return login.body.token as string;
}

async function createFamilyFor(
  token: string,
  ageTier = "3-5",
  childNickname = "豆豆",
): Promise<{ id: string; epoch: number }> {
  const created = await api(app, "POST", "/api/family", {
    token,
    body: { childNickname, ageTier },
  });
  expect(created.status).toBe(201);
  return { id: created.body.id as string, epoch: created.body.epoch as number };
}

async function bindDevice(
  token: string,
  installationId: string,
  deviceName = "测试电视",
): Promise<{ deviceId: string; deviceToken: string; ticketId: string }> {
  const ticket = await api(app, "POST", "/api/tv/binding-tickets", {
    key: null,
    body: {
      installationId,
      deviceName,
      model: "TEST-TV",
      androidVersion: "11",
      appVersion: "0.1.0",
    },
  });
  expect(ticket.status).toBe(201);
  const ticketId = ticket.body.ticketId as string;
  const claim = await api(app, "POST", "/api/binding/claim", {
    token,
    body: { ticketId },
  });
  expect(claim.status).toBe(201);
  const bound = await api(app, "GET", `/api/tv/binding-tickets/${ticketId}`, {
    token: ticket.body.pollToken as string,
  });
  expect(bound.status).toBe(200);
  return {
    deviceId: claim.body.device instanceof Object ? (claim.body.device as { id: string }).id : "",
    deviceToken: bound.body.deviceToken as string,
    ticketId,
  };
}

beforeAll(async () => {
  database = await prepareTestDatabase();
  app = createApp({ db: database.db, clock: () => nowMs, allowDevLogin: true });
});

afterAll(async () => {
  await database.end();
});

test("main flow: login -> family -> bind -> sync -> quiz reward/truncation -> lock -> unlock -> report -> rules -> admin", async () => {
  const health = await api(app, "GET", "/health");
  expect(health.status).toBe(200);
  expect(health.body.ok).toBe(true);
  expect(health.body.db).toBe(true);
  expect(health.headers.get("X-Server-Time")).toBeTruthy();

  const login = await api(app, "POST", "/api/auth/dev-login", {
    key: null,
    body: { devUserId: "dev-parent-main", displayName: "果果妈妈" },
  });
  expect(login.status).toBe(200);
  const parentToken = login.body.token as string;
  expect(parentToken.startsWith("qps_")).toBe(true);
  expect(login.body.family).toBeNull();
  const parent = login.body.parent as { id: string; displayName: string };
  expect(parent.displayName).toBe("果果妈妈");

  const noFamily = await api(app, "GET", "/api/family", { token: parentToken });
  expect(noFamily.status).toBe(409);
  expect((noFamily.body.error as { code: string }).code).toBe("FAMILY_REQUIRED");

  const missingKey = await api(app, "POST", "/api/family", {
    token: parentToken,
    key: null,
    body: { childNickname: "果果", ageTier: "3-5" },
  });
  expect(missingKey.status).toBe(400);
  expect((missingKey.body.error as { code: string }).code).toBe("BAD_REQUEST");

  const familyKey = "family-create-1";
  const familyCreate = await api(app, "POST", "/api/family", {
    token: parentToken,
    key: familyKey,
    body: { childNickname: "果果", ageTier: "3-5" },
  });
  expect(familyCreate.status).toBe(201);
  const family = familyCreate.body as {
    id: string;
    epoch: number;
    mode: string;
    rules: Record<string, number>;
    membership: { plan: string; active: boolean };
    devices: unknown[];
  };
  expect(family.mode).toBe("challenge");
  expect(family.epoch).toBe(1);
  expect(family.rules).toEqual({ D: 20, S: 10, B: 10, H: 30, R: 10, T: 5 });
  expect(family.membership).toMatchObject({ plan: "free", active: false });
  expect(family.devices).toEqual([]);

  const familyReplay = await api(app, "POST", "/api/family", {
    token: parentToken,
    key: familyKey,
    body: { childNickname: "果果", ageTier: "3-5" },
  });
  expect(familyReplay.status).toBe(201);
  expect((familyReplay.body as { id: string }).id).toBe(family.id);

  const familyConflict = await api(app, "POST", "/api/family", {
    token: parentToken,
    key: familyKey,
    body: { childNickname: "果果2", ageTier: "3-5" },
  });
  expect(familyConflict.status).toBe(409);
  expect((familyConflict.body.error as { code: string }).code).toBe("IDEMPOTENCY_CONFLICT");

  const rulesRead = await api(app, "GET", "/api/family/rules", { token: parentToken });
  expect(rulesRead.status).toBe(200);
  expect(rulesRead.body.editable).toBe(false);
  expect(rulesRead.body.customRulesActive).toBe(false);
  expect(rulesRead.body.epoch).toBe(1);

  const freeCustomRules = await api(app, "PUT", "/api/family/rules", {
    token: parentToken,
    body: { mode: "challenge", rules: { D: 25, S: 10, B: 10, H: 45, R: 10, T: 5 } },
  });
  expect(freeCustomRules.status).toBe(403);
  expect((freeCustomRules.body.error as { code: string }).code).toBe("MEMBERSHIP_REQUIRED");

  const freeRules = await api(app, "GET", "/api/family/managed-apps", { token: parentToken });
  expect(freeRules.status).toBe(200);
  expect(freeRules.body.editable).toBe(false);
  const builtinApps = freeRules.body.builtin as Array<{ packageName: string }>;
  expect(builtinApps.some((item) => item.packageName === "com.example.video")).toBe(true);

  const ticketCreate = await api(app, "POST", "/api/tv/binding-tickets", {
    key: null,
    body: {
      installationId: "inst-main-1",
      deviceName: "客厅电视",
      model: "BRAVIA",
      androidVersion: "11",
      appVersion: "0.1.0",
    },
  });
  expect(ticketCreate.status).toBe(201);
  const ticket = ticketCreate.body as {
    ticketId: string;
    pairCode: string;
    qrPayload: string;
    pollToken: string;
    expiresAt: string;
    ttlSeconds: number;
  };
  expect(ticket.pairCode).toMatch(/^\d{6}$/);
  expect(ticket.qrPayload).toContain(ticket.ticketId);
  expect(ticket.pollToken.startsWith("qpb_")).toBe(true);
  expect(ticket.ttlSeconds).toBe(600);

  const pending = await api(app, "GET", `/api/tv/binding-tickets/${ticket.ticketId}`, {
    token: ticket.pollToken,
  });
  expect(pending.status).toBe(200);
  expect(pending.body.status).toBe("pending");

  const wrongPoll = await api(app, "GET", `/api/tv/binding-tickets/${ticket.ticketId}`, {
    token: "qpb_wrong",
  });
  expect(wrongPoll.status).toBe(404);

  const resolvePair = await api(app, "POST", "/api/binding/resolve", {
    token: parentToken,
    key: null,
    body: { pairCode: ticket.pairCode },
  });
  expect(resolvePair.status).toBe(200);
  expect(resolvePair.body.ticketId).toBe(ticket.ticketId);

  const resolveQr = await api(app, "POST", "/api/binding/resolve", {
    token: parentToken,
    key: null,
    body: { qrPayload: ticket.qrPayload },
  });
  expect(resolveQr.status).toBe(200);
  expect(resolveQr.body.ticketId).toBe(ticket.ticketId);

  const claimKey = "claim-main-1";
  const claim = await api(app, "POST", "/api/binding/claim", {
    token: parentToken,
    key: claimKey,
    body: { ticketId: ticket.ticketId },
  });
  expect(claim.status).toBe(201);
  const claimedDevice = claim.body.device as {
    id: string;
    guarded: boolean;
    suspendReason: string | null;
    online: boolean;
  };
  expect(claimedDevice.guarded).toBe(true);
  expect(claimedDevice.suspendReason).toBeNull();
  expect((claim.body.family as { epoch: number }).epoch).toBe(2);
  const deviceId = claimedDevice.id;

  const claimAgain = await api(app, "POST", "/api/binding/claim", {
    token: parentToken,
    body: { ticketId: ticket.ticketId },
  });
  expect(claimAgain.status).toBe(409);
  expect((claimAgain.body.error as { code: string }).code).toBe("BINDING_TICKET_ALREADY_CLAIMED");

  const bound = await api(app, "GET", `/api/tv/binding-tickets/${ticket.ticketId}`, {
    token: ticket.pollToken,
  });
  expect(bound.status).toBe(200);
  expect(bound.body.status).toBe("bound");
  const deviceToken = bound.body.deviceToken as string;
  expect(deviceToken.startsWith("qpd_")).toBe(true);
  expect((bound.body.config as { epoch: number }).epoch).toBe(2);

  const boundAgain = await api(app, "GET", `/api/tv/binding-tickets/${ticket.ticketId}`, {
    token: ticket.pollToken,
  });
  expect(boundAgain.body.deviceToken).toBe(deviceToken);

  const config = await api(app, "GET", "/api/tv/config", { token: deviceToken });
  expect(config.status).toBe(200);
  expect(config.body.epoch).toBe(2);
  expect(config.body.mode).toBe("challenge");
  expect(config.body.rules).toEqual({ D: 20, S: 10, B: 10, H: 30, R: 10, T: 5 });
  expect(config.body.today).toBeNull();
  const bypass = config.body.bypass as { revision: number; active: boolean };
  expect(bypass.revision).toBe(0);
  expect(bypass.active).toBe(false);

  const syncUsage = await api(app, "POST", "/api/tv/sync", {
    token: deviceToken,
    key: null,
    body: {
      day,
      utcOffsetMinutes: offset,
      batchId: "batch-1",
      appliedEpoch: 2,
      usage: [{ usageId: "use-main-1", kind: "child", seconds: 600, sessionId: "ses-main-1" }],
      events: [],
      state: state({ continuousSeconds: 600, guardStatus: "watching" }),
    },
  });
  expect(syncUsage.status).toBe(200);
  const familyAfterSync = await api(app, "GET", `/api/family/devices/${deviceId}`, {
    token: parentToken,
  });
  expect((familyAfterSync.body.device as { guardStatus: string }).guardStatus).toBe("watching");
  expect((syncUsage.body.accepted as { usageIds: string[] }).usageIds).toEqual(["use-main-1"]);
  expect((syncUsage.body.duplicates as { usageIds: string[] }).usageIds).toEqual([]);
  const todayAfterUsage = (syncUsage.body.config as { today: Record<string, unknown> }).today;
  expect(todayAfterUsage.watchedSeconds).toBe(600);
  expect(todayAfterUsage.allowedSeconds).toBe(1200);
  expect(todayAfterUsage.remainingSeconds).toBe(600);

  const syncDuplicate = await api(app, "POST", "/api/tv/sync", {
    token: deviceToken,
    key: null,
    body: {
      day,
      utcOffsetMinutes: offset,
      batchId: "batch-1",
      appliedEpoch: 2,
      usage: [{ usageId: "use-main-1", kind: "child", seconds: 600, sessionId: "ses-main-1" }],
      events: [],
      state: state({ continuousSeconds: 600, guardStatus: "screen_off" }),
    },
  });
  expect(syncDuplicate.status).toBe(200);
  const familyAfterDuplicate = await api(app, "GET", `/api/family/devices/${deviceId}`, {
    token: parentToken,
  });
  expect((familyAfterDuplicate.body.device as { guardStatus: string }).guardStatus).toBe(
    "screen_off",
  );

  const invalidGuardStatus = await api(app, "POST", "/api/tv/sync", {
    token: deviceToken,
    key: null,
    body: {
      day,
      utcOffsetMinutes: offset,
      batchId: "batch-invalid-guard",
      appliedEpoch: 2,
      usage: [],
      events: [],
      state: state({ guardStatus: "sleeping" }),
    },
  });
  expect(invalidGuardStatus.status).toBe(422);
  expect((invalidGuardStatus.body.error as { code: string }).code).toBe("VALIDATION_FAILED");
  expect((syncDuplicate.body.accepted as { usageIds: string[] }).usageIds).toEqual([]);
  expect((syncDuplicate.body.duplicates as { usageIds: string[] }).usageIds).toEqual([
    "use-main-1",
  ]);
  expect(
    (syncDuplicate.body.config as { today: Record<string, unknown> }).today.watchedSeconds,
  ).toBe(600);

  const next = await api(app, "POST", "/api/quiz/next", {
    token: deviceToken,
    key: null,
    body: { day, utcOffsetMinutes: offset, level: "normal", excludeQuestionIds: [] },
  });
  expect(next.status).toBe(200);
  const question = next.body.question as {
    id: string;
    tier: string;
    level: string;
    options: Array<{ label: string; correct?: boolean }>;
  };
  expect(question.tier).toBe("3-5");
  expect(question.level).toBe("normal");
  expect(question.options.every((option) => option.correct === undefined)).toBe(true);

  const adminQuestion = await api(app, "GET", `/api/admin/questions/${question.id}`, {
    token: ADMIN_TOKEN,
  });
  expect(adminQuestion.status).toBe(200);
  const adminOptions = (adminQuestion.body.question as { options: Array<{ correct: boolean }> })
    .options;
  const correctIndex = adminOptions.findIndex((option) => option.correct);

  const syncGate = await api(app, "POST", "/api/tv/sync", {
    token: deviceToken,
    key: null,
    body: {
      day,
      utcOffsetMinutes: offset,
      batchId: "batch-gate-1",
      appliedEpoch: 2,
      usage: [],
      events: [
        {
          clientEventId: "evt-gate-1",
          type: "gate_open",
          occurredAt: new Date(nowMs).toISOString(),
          data: { gateId: "gate-1" },
        },
      ],
      state: state({ continuousSeconds: 600, gateOpen: true }),
    },
  });
  expect(syncGate.status).toBe(200);
  expect((syncGate.body.accepted as { eventIds: string[] }).eventIds).toEqual(["evt-gate-1"]);

  const answer1 = await api(app, "POST", "/api/quiz/answer", {
    token: deviceToken,
    key: null,
    body: {
      attemptId: "att-main-1",
      questionId: question.id,
      optionIndex: correctIndex,
      day,
      utcOffsetMinutes: offset,
      gateId: "gate-1",
    },
  });
  expect(answer1.status).toBe(200);
  expect(answer1.body.correct).toBe(true);
  expect(answer1.body.correctIndex).toBe(correctIndex);
  expect(typeof answer1.body.explain).toBe("string");
  expect(answer1.body.reward).toMatchObject({
    kBefore: 0,
    kAfter: 1,
    allowedBeforeSeconds: 1200,
    allowedAfterSeconds: 1800,
    gainMinutes: 10,
    gainSeconds: 600,
    truncated: false,
    hardCapMinutes: 30,
    remainingSeconds: 1200,
  });

  const answer1Replay = await api(app, "POST", "/api/quiz/answer", {
    token: deviceToken,
    key: null,
    body: {
      attemptId: "att-main-1",
      questionId: question.id,
      optionIndex: correctIndex,
      day,
      utcOffsetMinutes: offset,
      gateId: "gate-1",
    },
  });
  expect(answer1Replay.status).toBe(200);
  expect(answer1Replay.body).toEqual(answer1.body);

  const answer1Conflict = await api(app, "POST", "/api/quiz/answer", {
    token: deviceToken,
    key: null,
    body: {
      attemptId: "att-main-1",
      questionId: question.id,
      optionIndex: (correctIndex + 1) % adminOptions.length,
      day,
      utcOffsetMinutes: offset,
      gateId: "gate-1",
    },
  });
  expect(answer1Conflict.status).toBe(409);
  expect((answer1Conflict.body.error as { code: string }).code).toBe("IDEMPOTENCY_CONFLICT");

  const next2 = await api(app, "POST", "/api/quiz/next", {
    token: deviceToken,
    key: null,
    body: {
      day,
      utcOffsetMinutes: offset,
      level: "normal",
      excludeQuestionIds: [question.id],
    },
  });
  expect(next2.status).toBe(200);
  const question2 = next2.body.question as { id: string };
  expect(question2.id).not.toBe(question.id);
  const adminQuestion2 = await api(app, "GET", `/api/admin/questions/${question2.id}`, {
    token: ADMIN_TOKEN,
  });
  const options2 = (adminQuestion2.body.question as { options: Array<{ correct: boolean }> })
    .options;
  const correctIndex2 = options2.findIndex((option) => option.correct);
  const answer2 = await api(app, "POST", "/api/quiz/answer", {
    token: deviceToken,
    key: null,
    body: {
      attemptId: "att-main-2",
      questionId: question2.id,
      optionIndex: correctIndex2,
      day,
      utcOffsetMinutes: offset,
      gateId: "gate-2",
    },
  });
  expect(answer2.status).toBe(200);
  expect(answer2.body.reward).toMatchObject({
    kBefore: 1,
    kAfter: 2,
    gainMinutes: 0,
    gainSeconds: 0,
    truncated: true,
    hardCapMinutes: 30,
    remainingSeconds: 1200,
  });

  const wrongAnswer = await api(app, "POST", "/api/quiz/answer", {
    token: deviceToken,
    key: null,
    body: {
      attemptId: "att-main-wrong",
      questionId: question2.id,
      optionIndex: (correctIndex2 + 1) % options2.length,
      day,
      utcOffsetMinutes: offset,
      gateId: "gate-3",
    },
  });
  expect(wrongAnswer.status).toBe(200);
  expect(wrongAnswer.body.correct).toBe(false);
  expect(wrongAnswer.body.reward).toBeNull();

  const syncLock = await api(app, "POST", "/api/tv/sync", {
    token: deviceToken,
    key: null,
    body: {
      day,
      utcOffsetMinutes: offset,
      batchId: "batch-lock-1",
      appliedEpoch: 2,
      usage: [{ usageId: "use-main-2", kind: "child", seconds: 1200, sessionId: "ses-main-1" }],
      events: [
        {
          clientEventId: "evt-lock-1",
          type: "lock",
          occurredAt: new Date(nowMs).toISOString(),
          data: { reason: "hardcap" },
        },
      ],
      state: state({ continuousSeconds: 600, locked: true, lockReason: "hardcap" }),
    },
  });
  expect(syncLock.status).toBe(200);
  const configLocked = syncLock.body.config as {
    today: {
      watchedSeconds: number;
      allowedSeconds: number;
      remainingSeconds: number;
      locked: boolean;
      lockReason: string;
      lockEvents: number;
      attempts: number;
      correctAnswers: number;
      rewardMinutes: number;
      gateTriggers: number;
    };
  };
  expect(configLocked.today).toMatchObject({
    watchedSeconds: 1800,
    allowedSeconds: 1800,
    remainingSeconds: 0,
    locked: true,
    lockReason: "hardcap",
    lockEvents: 1,
  });

  advance(11000);
  const familyOffline = await api(app, "GET", `/api/family/devices/${deviceId}`, {
    token: parentToken,
  });
  expect(familyOffline.status).toBe(200);
  expect((familyOffline.body.device as { online: boolean }).online).toBe(false);

  const offlineUnlock = await api(app, "POST", `/api/family/devices/${deviceId}/unlocks`, {
    token: parentToken,
    body: { minutes: 30 },
  });
  expect(offlineUnlock.status).toBe(409);
  expect((offlineUnlock.body.error as { code: string }).code).toBe("DEVICE_OFFLINE");

  const backOnline = await api(app, "GET", "/api/tv/config", { token: deviceToken });
  expect(backOnline.status).toBe(200);

  const invalidDuration = await api(app, "POST", `/api/family/devices/${deviceId}/unlocks`, {
    token: parentToken,
    body: { minutes: 45 },
  });
  expect(invalidDuration.status).toBe(422);
  expect((invalidDuration.body.error as { code: string }).code).toBe("UNLOCK_DURATION_INVALID");

  const unlockCreate = await api(app, "POST", `/api/family/devices/${deviceId}/unlocks`, {
    token: parentToken,
    body: { minutes: 30 },
  });
  expect(unlockCreate.status).toBe(201);
  const unlock = unlockCreate.body.unlock as { id: string; status: string; minutes: number };
  expect(unlock.status).toBe("active");
  expect(unlock.minutes).toBe(30);

  const duplicateUnlock = await api(app, "POST", `/api/family/devices/${deviceId}/unlocks`, {
    token: parentToken,
    body: { minutes: 30 },
  });
  expect(duplicateUnlock.status).toBe(409);
  expect((duplicateUnlock.body.error as { code: string }).code).toBe("UNLOCK_ALREADY_ACTIVE");

  const configBypass = await api(app, "GET", "/api/tv/config", { token: deviceToken });
  expect(configBypass.status).toBe(200);
  expect(configBypass.body.bypass).toMatchObject({
    revision: 1,
    active: true,
    unlockId: unlock.id,
    grantedMinutes: 30,
  });
  expect((configBypass.body.bypass as { remainingSeconds: number }).remainingSeconds).toBe(1800);

  const syncParent = await api(app, "POST", "/api/tv/sync", {
    token: deviceToken,
    key: null,
    body: {
      day,
      utcOffsetMinutes: offset,
      batchId: "batch-parent-1",
      appliedEpoch: 2,
      usage: [{ usageId: "use-parent-1", kind: "parent", seconds: 60 }],
      events: [],
      state: state({ continuousSeconds: 0, locked: true, lockReason: "hardcap" }),
    },
  });
  expect(syncParent.status).toBe(200);
  expect((syncParent.body.config as { today: { parentSeconds: number } }).today.parentSeconds).toBe(
    60,
  );

  const unlockExtend = await api(
    app,
    "POST",
    `/api/family/devices/${deviceId}/unlocks/${unlock.id}/extend`,
    { token: parentToken, body: { minutes: 15 } },
  );
  expect(unlockExtend.status).toBe(200);
  expect(unlockExtend.body.unlock).toMatchObject({
    minutes: 45,
    extensionCount: 1,
    status: "active",
  });
  const configExtended = await api(app, "GET", "/api/tv/config", { token: deviceToken });
  expect(configExtended.body.bypass).toMatchObject({
    revision: 2,
    active: true,
    grantedMinutes: 45,
  });
  expect((configExtended.body.bypass as { remainingSeconds: number }).remainingSeconds).toBe(2700);

  const unlockEnd = await api(
    app,
    "POST",
    `/api/family/devices/${deviceId}/unlocks/${unlock.id}/end`,
    { token: parentToken, body: {} },
  );
  expect(unlockEnd.status).toBe(200);
  expect(unlockEnd.body.unlock).toMatchObject({ status: "ended", endedEarly: true });
  const configEnded = await api(app, "GET", "/api/tv/config", { token: deviceToken });
  expect(configEnded.body.bypass).toMatchObject({
    revision: 3,
    active: false,
    unlockId: null,
  });

  const unlockList = await api(app, "GET", `/api/family/devices/${deviceId}/unlocks`, {
    token: parentToken,
  });
  expect(unlockList.status).toBe(200);
  expect(unlockList.body.active).toBeNull();
  expect((unlockList.body.history as unknown[]).length).toBe(1);

  const unlockExpireCreate = await api(app, "POST", `/api/family/devices/${deviceId}/unlocks`, {
    token: parentToken,
    body: { minutes: 15 },
  });
  expect(unlockExpireCreate.status).toBe(201);
  advance(16 * 60 * 1000);
  const expiredList = await api(app, "GET", `/api/family/devices/${deviceId}/unlocks`, {
    token: parentToken,
  });
  expect(expiredList.status).toBe(200);
  expect(expiredList.body.active).toBeNull();
  const history = expiredList.body.history as Array<{
    status: string;
    endedAt: string | null;
    endedEarly: boolean;
  }>;
  expect(history.some((item) => item.status === "expired")).toBe(true);
  const expiredRecord = history.find((item) => item.status === "expired");
  expect(expiredRecord?.endedEarly).toBe(false);
  expect(expiredRecord?.endedAt).toBeTruthy();
  const refreshAfterAdvance = await api(app, "GET", "/api/tv/config", { token: deviceToken });
  expect(refreshAfterAdvance.status).toBe(200);

  const reportFree = await api(app, "GET", "/api/family/report/today", { token: parentToken });
  expect(reportFree.status).toBe(403);
  expect((reportFree.body.error as { code: string }).code).toBe("MEMBERSHIP_REQUIRED");

  const adminSessionBad = await api(app, "GET", "/api/admin/session", { token: "wrong" });
  expect(adminSessionBad.status).toBe(401);
  expect((adminSessionBad.body.error as { code: string }).code).toBe("ADMIN_UNAUTHORIZED");
  const adminSession = await api(app, "GET", "/api/admin/session", { token: ADMIN_TOKEN });
  expect(adminSession.status).toBe(200);
  expect(adminSession.body.ok).toBe(true);

  const memberBefore = await api(app, "GET", "/api/family", { token: parentToken });
  const epochBeforeMember = (memberBefore.body as { epoch: number }).epoch;
  const setMember = await api(app, "PATCH", `/api/admin/families/${family.id}/membership`, {
    token: ADMIN_TOKEN,
    body: { plan: "member", expiresAt: null },
  });
  expect(setMember.status).toBe(200);
  expect(
    (setMember.body.family as { membership: { active: boolean; plan: string } }).membership,
  ).toMatchObject({ plan: "member", active: true });
  expect((setMember.body.family as { epoch: number }).epoch).toBe(epochBeforeMember + 1);

  const rulesMember = await api(app, "GET", "/api/family/rules", { token: parentToken });
  expect(rulesMember.body.editable).toBe(true);
  expect(rulesMember.body.customRulesActive).toBe(true);

  const invalidRules = await api(app, "PUT", "/api/family/rules", {
    token: parentToken,
    body: { mode: "challenge", rules: { D: 20, S: 25, B: 10, H: 30, R: 10, T: 5 } },
  });
  expect(invalidRules.status).toBe(422);
  expect((invalidRules.body.error as { code: string }).code).toBe("RULE_INVALID");
  expect(
    (invalidRules.body.error as { details: { errors: string[] } }).details.errors.length,
  ).toBeGreaterThan(0);

  const updateRules = await api(app, "PUT", "/api/family/rules", {
    token: parentToken,
    body: { mode: "challenge", rules: { D: 25, S: 10, B: 10, H: 45, R: 10, T: 5 } },
  });
  expect(updateRules.status).toBe(200);
  expect(updateRules.body.epoch).toBe((memberBefore.body as { epoch: number }).epoch + 2);
  expect((updateRules.body.rules as { rules: unknown }).rules).toEqual({
    D: 25,
    S: 10,
    B: 10,
    H: 45,
    R: 10,
    T: 5,
  });
  const effects = updateRules.body.devices as Array<{ online: boolean; applied: string }>;
  expect(effects[0]?.applied).toBe("immediate");

  const warnRules = await api(app, "PUT", "/api/family/rules", {
    token: parentToken,
    body: { mode: "challenge", rules: { D: 30, S: 10, B: 10, H: 30, R: 30, T: 5 } },
  });
  expect(warnRules.status).toBe(200);
  const validation = (warnRules.body.rules as { validation: { ok: boolean; warnings: string[] } })
    .validation;
  expect(validation.ok).toBe(true);
  expect(validation.warnings.length).toBeGreaterThanOrEqual(2);

  const restoreRules = await api(app, "PUT", "/api/family/rules", {
    token: parentToken,
    body: { mode: "challenge", rules: { D: 25, S: 10, B: 10, H: 45, R: 10, T: 5 } },
  });
  expect(restoreRules.status).toBe(200);

  const managedCustom = await api(app, "PUT", "/api/family/managed-apps", {
    token: parentToken,
    body: { custom: [{ packageName: "com.example.kids", displayName: "儿童专区" }] },
  });
  expect(managedCustom.status).toBe(200);
  expect(
    (
      managedCustom.body.managedApps as { effective: Array<{ packageName: string }> }
    ).effective.some((item) => item.packageName === "com.example.kids"),
  ).toBe(true);

  const report = await api(app, "GET", `/api/family/report/today?date=${day}`, {
    token: parentToken,
  });
  expect(report.status).toBe(200);
  expect(report.body.date).toBe(day);
  const devices = report.body.devices as Array<{
    deviceId: string;
    guardedWatchSeconds: number;
    parentWatchSeconds: number;
    longestChildSessionSeconds: number;
    quiz: Record<string, number | null>;
    restCount: number;
    lockEvents: number;
    unlocks: unknown[];
  }>;
  expect(devices.length).toBe(1);
  const reportDevice = devices[0];
  expect(reportDevice?.guardedWatchSeconds).toBe(1800);
  expect(reportDevice?.parentWatchSeconds).toBe(60);
  expect(reportDevice?.longestChildSessionSeconds).toBe(1800);
  expect(reportDevice?.quiz).toMatchObject({
    gateTriggers: 3,
    completedGates: 3,
    attempts: 3,
    firstTryCorrect: 2,
    correctAnswers: 2,
    averageAttempts: 1.5,
    rewardsGranted: 1,
    rewardMinutes: 10,
  });
  expect(reportDevice?.restCount).toBe(0);
  expect(reportDevice?.lockEvents).toBe(1);
  expect(reportDevice?.unlocks.length).toBe(2);
  const totals = report.body.totals as {
    guardedWatchSeconds: number;
    parentWatchSeconds: number;
    unlockCount: number;
  };
  expect(totals.guardedWatchSeconds).toBe(1800);
  expect(totals.parentWatchSeconds).toBe(60);
  expect(totals.unlockCount).toBe(2);

  const epochBeforeNickname = (
    (await api(app, "GET", "/api/family", { token: parentToken })).body as {
      epoch: number;
    }
  ).epoch;
  const missingUpdateKey = await api(app, "PUT", "/api/family", {
    token: parentToken,
    key: null,
    body: { childNickname: "果果宝" },
  });
  expect(missingUpdateKey.status).toBe(400);
  expect((missingUpdateKey.body.error as { code: string }).code).toBe("BAD_REQUEST");
  const nicknameKey = "family-nickname-1";
  const updateNickname = await api(app, "PUT", "/api/family", {
    token: parentToken,
    key: nicknameKey,
    body: { childNickname: "果果宝" },
  });
  expect(updateNickname.status).toBe(200);
  expect((updateNickname.body as { epoch: number }).epoch).toBe(epochBeforeNickname);
  expect((updateNickname.body as { childNickname: string }).childNickname).toBe("果果宝");
  const updateNicknameReplay = await api(app, "PUT", "/api/family", {
    token: parentToken,
    key: nicknameKey,
    body: { childNickname: "果果宝" },
  });
  expect(updateNicknameReplay.status).toBe(200);
  expect(updateNicknameReplay.body).toEqual(updateNickname.body);
  const updateNicknameConflict = await api(app, "PUT", "/api/family", {
    token: parentToken,
    key: nicknameKey,
    body: { childNickname: "果果宝2" },
  });
  expect(updateNicknameConflict.status).toBe(409);
  expect((updateNicknameConflict.body.error as { code: string }).code).toBe("IDEMPOTENCY_CONFLICT");
  const updateAge = await api(app, "PUT", "/api/family", {
    token: parentToken,
    key: "family-age-1",
    body: { ageTier: "6-8" },
  });
  expect(updateAge.status).toBe(200);
  expect((updateAge.body as { epoch: number }).epoch).toBe(epochBeforeNickname + 1);
  expect((updateAge.body as { ageTier: string }).ageTier).toBe("6-8");
  const patchAlias = await api(app, "PATCH", "/api/family", {
    token: parentToken,
    key: "family-patch-alias-1",
    body: { childNickname: "果果" },
  });
  expect(patchAlias.status).toBe(200);
  expect((patchAlias.body as { childNickname: string }).childNickname).toBe("果果");
  expect((patchAlias.body as { epoch: number }).epoch).toBe(epochBeforeNickname + 1);
  const next68 = await api(app, "POST", "/api/quiz/next", {
    token: deviceToken,
    key: null,
    body: { day, utcOffsetMinutes: offset, level: "normal" },
  });
  expect((next68.body.question as { tier: string }).tier).toBe("6-8");

  const adminFamilies = await api(app, "GET", "/api/admin/families?query=果果", {
    token: ADMIN_TOKEN,
  });
  expect(adminFamilies.status).toBe(200);
  expect((adminFamilies.body.items as unknown[]).length).toBeGreaterThanOrEqual(1);
  const adminFamilyDetail = await api(app, "GET", `/api/admin/families/${family.id}`, {
    token: ADMIN_TOKEN,
  });
  expect(adminFamilyDetail.status).toBe(200);
  expect(adminFamilyDetail.body.family).toBeTruthy();
  expect(adminFamilyDetail.body.rules).toBeTruthy();
  const adminDevices = await api(app, "GET", `/api/admin/devices?familyId=${family.id}`, {
    token: ADMIN_TOKEN,
  });
  expect(adminDevices.status).toBe(200);
  expect((adminDevices.body.items as unknown[]).length).toBe(1);

  const questionCreate = await api(app, "POST", "/api/admin/questions", {
    token: ADMIN_TOKEN,
    body: {
      id: "q35-admin-1",
      tier: "3-5",
      level: "normal",
      prompt: "哪个是蓝色圆形？",
      optionStyle: "icons",
      options: [
        { label: "蓝色圆形", icon: "circleBlue", correct: true },
        { label: "红色圆形", icon: "circleRed", correct: false },
      ],
      explain: "蓝色的是这个圆圆的图形。",
    },
  });
  expect(questionCreate.status).toBe(201);
  const duplicateQuestion = await api(app, "POST", "/api/admin/questions", {
    token: ADMIN_TOKEN,
    body: {
      id: "q35-admin-1",
      tier: "3-5",
      level: "normal",
      prompt: "重复题",
      optionStyle: "text",
      options: [
        { label: "A", correct: true },
        { label: "B", correct: false },
      ],
      explain: "重复",
    },
  });
  expect(duplicateQuestion.status).toBe(409);
  const invalidQuestion = await api(app, "POST", "/api/admin/questions", {
    token: ADMIN_TOKEN,
    body: {
      id: "bad-id-1",
      tier: "3-5",
      level: "normal",
      prompt: "无效题",
      optionStyle: "icons",
      options: [{ label: "A", correct: true }],
      explain: "无效",
    },
  });
  expect(invalidQuestion.status).toBe(422);
  expect((invalidQuestion.body.error as { code: string }).code).toBe("QUESTION_INVALID");
  const questionList = await api(app, "GET", "/api/admin/questions?tier=3-5&pageSize=100", {
    token: ADMIN_TOKEN,
  });
  expect(questionList.status).toBe(200);
  expect((questionList.body.total as number).toString()).toBeTruthy();
  const questionUpdate = await api(app, "PUT", "/api/admin/questions/q35-admin-1", {
    token: ADMIN_TOKEN,
    body: {
      tier: "3-5",
      level: "normal",
      prompt: "哪个是蓝色圆形（更新）？",
      optionStyle: "icons",
      options: [
        { label: "蓝色圆形", icon: "circleBlue", correct: true },
        { label: "红色圆形", icon: "circleRed", correct: false },
      ],
      explain: "蓝色的是这个圆圆的图形。",
    },
  });
  expect(questionUpdate.status).toBe(200);
  expect((questionUpdate.body.question as { prompt: string }).prompt).toContain("更新");
  const questionDelete = await api(app, "DELETE", "/api/admin/questions/q35-admin-1", {
    token: ADMIN_TOKEN,
  });
  expect(questionDelete.status).toBe(204);
  const questionDeleteAgain = await api(app, "DELETE", "/api/admin/questions/q35-admin-1", {
    token: ADMIN_TOKEN,
  });
  expect(questionDeleteAgain.status).toBe(404);

  const adminApps = await api(app, "GET", "/api/admin/managed-apps", { token: ADMIN_TOKEN });
  expect(adminApps.status).toBe(200);
  expect(
    (adminApps.body.items as Array<{ packageName: string }>).some(
      (item) => item.packageName === "com.example.video",
    ),
  ).toBe(true);

  const epochBeforeApp = (
    (await api(app, "GET", "/api/family", { token: parentToken })).body as {
      epoch: number;
    }
  ).epoch;
  const createApp = await api(app, "POST", "/api/admin/managed-apps", {
    token: ADMIN_TOKEN,
    body: { packageName: "com.example.kids.app", displayName: "儿童视频", sortOrder: 5 },
  });
  expect(createApp.status).toBe(201);
  const appId = (createApp.body as { id: string }).id;
  const epochAfterApp = (
    (await api(app, "GET", "/api/family", { token: parentToken })).body as {
      epoch: number;
    }
  ).epoch;
  expect(epochAfterApp).toBe(epochBeforeApp + 1);
  const configAfterApp = await api(app, "GET", "/api/tv/config", { token: deviceToken });
  expect(
    (configAfterApp.body.managedApps as Array<{ packageName: string }>).some(
      (item) => item.packageName === "com.example.kids.app",
    ),
  ).toBe(true);
  const patchApp = await api(app, "PATCH", `/api/admin/managed-apps/${appId}`, {
    token: ADMIN_TOKEN,
    body: { displayName: "儿童视频精选", enabled: false },
  });
  expect(patchApp.status).toBe(200);
  expect((patchApp.body as { displayName: string }).displayName).toBe("儿童视频精选");
  const deleteApp = await api(app, "DELETE", `/api/admin/managed-apps/${appId}`, {
    token: ADMIN_TOKEN,
  });
  expect(deleteApp.status).toBe(204);
});

test("binding refresh, device limit, unbind revocation, ticket expiry and logout", async () => {
  const token = await loginParent("dev-parent-binding", "绑定测试家长");
  await createFamilyFor(token, "6-8", "团团");

  const ticket1 = await api(app, "POST", "/api/tv/binding-tickets", {
    key: null,
    body: { installationId: "inst-refresh-1", deviceName: "卧室电视" },
  });
  expect(ticket1.status).toBe(201);
  const ticket1Id = ticket1.body.ticketId as string;
  const ticket1Poll = ticket1.body.pollToken as string;
  const ticket1Code = ticket1.body.pairCode as string;

  const refreshed = await api(app, "POST", `/api/tv/binding-tickets/${ticket1Id}/refresh`, {
    token: ticket1Poll,
  });
  expect(refreshed.status).toBe(200);
  expect(refreshed.body.ticketId).not.toBe(ticket1Id);
  const oldPoll = await api(app, "GET", `/api/tv/binding-tickets/${ticket1Id}`, {
    token: ticket1Poll,
  });
  expect(oldPoll.status).toBe(404);
  const oldResolve = await api(app, "POST", "/api/binding/resolve", {
    token,
    key: null,
    body: { pairCode: ticket1Code },
  });
  expect(oldResolve.status).toBe(404);
  expect((oldResolve.body.error as { code: string }).code).toBe("BINDING_CODE_INVALID");

  const resolved = await api(app, "POST", "/api/binding/resolve", {
    token,
    body: { pairCode: refreshed.body.pairCode as string },
  });
  expect(resolved.status).toBe(200);
  const claim1 = await api(app, "POST", "/api/binding/claim", {
    token,
    body: { ticketId: refreshed.body.ticketId as string },
  });
  expect(claim1.status).toBe(201);
  const device1Id = (claim1.body.device as { id: string }).id;
  const secondTicket = await api(app, "POST", "/api/tv/binding-tickets", {
    key: null,
    body: { installationId: "inst-refresh-2", deviceName: "第二台电视" },
  });
  const secondClaim = await api(app, "POST", "/api/binding/claim", {
    token,
    body: { ticketId: secondTicket.body.ticketId as string },
  });
  expect(secondClaim.status).toBe(403);
  expect((secondClaim.body.error as { code: string }).code).toBe("DEVICE_LIMIT_REACHED");

  const bound1 = await api(
    app,
    "GET",
    `/api/tv/binding-tickets/${refreshed.body.ticketId as string}`,
    {
      token: refreshed.body.pollToken as string,
    },
  );
  const device1Token = bound1.body.deviceToken as string;
  const beforeDelete = await api(app, "GET", "/api/family", { token });
  const epochBeforeDelete = (beforeDelete.body as { epoch: number }).epoch;
  const deleted = await api(app, "DELETE", `/api/family/devices/${device1Id}`, { token });
  expect(deleted.status).toBe(200);
  expect(deleted.body.ok).toBe(true);
  const afterDelete = await api(app, "GET", "/api/family", { token });
  expect((afterDelete.body as { epoch: number }).epoch).toBe(epochBeforeDelete + 1);
  expect((afterDelete.body as { devices: unknown[] }).devices.length).toBe(0);
  const revoked = await api(app, "GET", "/api/tv/config", { token: device1Token });
  expect(revoked.status).toBe(401);
  expect((revoked.body.error as { code: string }).code).toBe("DEVICE_UNBOUND");

  const rebound = await bindDevice(token, "inst-refresh-2", "第二台电视");
  expect(rebound.deviceId).not.toBe(device1Id);

  const expiringTicket = await api(app, "POST", "/api/tv/binding-tickets", {
    key: null,
    body: { installationId: "inst-expire-1", deviceName: "过期电视" },
  });
  const expiringId = expiringTicket.body.ticketId as string;
  const expiringPoll = expiringTicket.body.pollToken as string;
  const expiringCode = expiringTicket.body.pairCode as string;
  advance(11 * 60 * 1000);
  const expiredPoll = await api(app, "GET", `/api/tv/binding-tickets/${expiringId}`, {
    token: expiringPoll,
  });
  expect(expiredPoll.status).toBe(410);
  expect((expiredPoll.body.error as { code: string }).code).toBe("BINDING_TICKET_EXPIRED");
  const expiredResolve = await api(app, "POST", "/api/binding/resolve", {
    token,
    body: { pairCode: expiringCode },
  });
  expect(expiredResolve.status).toBe(410);
  const expiredClaim = await api(app, "POST", "/api/binding/claim", {
    token,
    body: { ticketId: expiringId },
  });
  expect(expiredClaim.status).toBe(410);
  const refreshedExpired = await api(app, "POST", `/api/tv/binding-tickets/${expiringId}/refresh`, {
    token: expiringPoll,
  });
  expect(refreshedExpired.status).toBe(200);
  expect(refreshedExpired.body.ticketId).not.toBe(expiringId);

  const logout = await api(app, "POST", "/api/auth/logout", { token, key: null });
  expect(logout.status).toBe(204);
  const meAfterLogout = await api(app, "GET", "/api/me", { token });
  expect(meAfterLogout.status).toBe(401);
  const logoutAgain = await api(app, "POST", "/api/auth/logout", { token, key: null });
  expect(logoutAgain.status).toBe(204);
});

test("membership expiry, downgrade retention and multi-device suspension", async () => {
  const token = await loginParent("dev-parent-member", "会员测试家长");
  const family = await createFamilyFor(token, "3-5", "乐乐");
  const expiresAt = new Date(nowMs + 10 * 60 * 1000).toISOString();
  const setMember = await api(app, "PATCH", `/api/admin/families/${family.id}/membership`, {
    token: ADMIN_TOKEN,
    body: { plan: "member", expiresAt },
  });
  expect(setMember.status).toBe(200);
  expect((setMember.body.family as { membership: { active: boolean } }).membership.active).toBe(
    true,
  );

  const device1 = await bindDevice(token, "inst-member-1", "主电视");
  const device2 = await bindDevice(token, "inst-member-2", "次电视");

  const customRules = await api(app, "PUT", "/api/family/rules", {
    token,
    body: { mode: "challenge", rules: { D: 30, S: 15, B: 10, H: 50, R: 10, T: 15 } },
  });
  expect(customRules.status).toBe(200);
  const customApps = await api(app, "PUT", "/api/family/managed-apps", {
    token,
    body: { custom: [{ packageName: "com.example.custom", displayName: "自定义视频" }] },
  });
  expect(customApps.status).toBe(200);

  const beforeDowngrade = await api(app, "GET", "/api/family", { token });
  const epochBefore = (beforeDowngrade.body as { epoch: number }).epoch;
  const freeSwitch = await api(app, "PATCH", `/api/admin/families/${family.id}/membership`, {
    token: ADMIN_TOKEN,
    body: { plan: "free", expiresAt: null },
  });
  expect(freeSwitch.status).toBe(200);
  expect((freeSwitch.body.family as { epoch: number }).epoch).toBe(epochBefore + 1);
  const freeFamily = freeSwitch.body.family as {
    membership: { active: boolean; plan: string };
    devices: Array<{ id: string; guarded: boolean; suspendReason: string | null }>;
    rules: Record<string, number>;
  };
  expect(freeFamily.membership).toMatchObject({ plan: "free", active: false });
  expect(freeFamily.rules).toEqual({ D: 20, S: 10, B: 10, H: 30, R: 10, T: 5 });
  const firstDevice = freeFamily.devices.find((device) => device.id === device1.deviceId);
  const secondDevice = freeFamily.devices.find((device) => device.id === device2.deviceId);
  expect(firstDevice?.guarded).toBe(true);
  expect(firstDevice?.suspendReason).toBeNull();
  expect(secondDevice?.guarded).toBe(false);
  expect(secondDevice?.suspendReason).toBe("membership_expired");

  const rulesFree = await api(app, "GET", "/api/family/rules", { token });
  expect(rulesFree.body.editable).toBe(false);
  expect(rulesFree.body.customRulesActive).toBe(false);
  expect(rulesFree.body.storedRules).toEqual({ D: 30, S: 15, B: 10, H: 50, R: 10, T: 15 });
  expect(rulesFree.body.rules).toEqual({ D: 20, S: 10, B: 10, H: 30, R: 10, T: 5 });
  const appsFree = await api(app, "GET", "/api/family/managed-apps", { token });
  expect(appsFree.body.editable).toBe(false);
  expect((appsFree.body.custom as unknown[]).length).toBe(1);
  expect(
    (appsFree.body.effective as Array<{ packageName: string }>).some(
      (item) => item.packageName === "com.example.custom",
    ),
  ).toBe(false);
  const configSecond = await api(app, "GET", "/api/tv/config", { token: device2.deviceToken });
  expect(configSecond.status).toBe(200);
  expect(configSecond.body.device).toMatchObject({
    guarded: false,
    suspendReason: "membership_expired",
  });

  const renew = await api(app, "PATCH", `/api/admin/families/${family.id}/membership`, {
    token: ADMIN_TOKEN,
    body: { plan: "member", expiresAt: new Date(nowMs + 60 * 1000).toISOString() },
  });
  expect(renew.status).toBe(200);
  const configSecondRenewed = await api(app, "GET", "/api/tv/config", {
    token: device2.deviceToken,
  });
  expect(configSecondRenewed.body.device).toMatchObject({ guarded: true, suspendReason: null });
  expect(configSecondRenewed.body.rules).toEqual({ D: 30, S: 15, B: 10, H: 50, R: 10, T: 15 });
  expect(
    (configSecondRenewed.body.managedApps as Array<{ packageName: string }>).some(
      (item) => item.packageName === "com.example.custom",
    ),
  ).toBe(true);

  const beforeExpiry = await api(app, "GET", "/api/me", { token });
  const epochBeforeExpiry = (beforeExpiry.body.family as { epoch: number }).epoch;
  advance(2 * 60 * 1000);
  const afterExpiry = await api(app, "GET", "/api/me", { token });
  expect(afterExpiry.status).toBe(200);
  const expiredFamily = afterExpiry.body.family as {
    epoch: number;
    membership: { plan: string; active: boolean };
    rules: Record<string, number>;
  };
  expect(expiredFamily.membership).toMatchObject({ plan: "member", active: false });
  expect(expiredFamily.epoch).toBe(epochBeforeExpiry + 1);
  expect(expiredFamily.rules).toEqual({ D: 20, S: 10, B: 10, H: 30, R: 10, T: 5 });
  const rulesExpired = await api(app, "GET", "/api/family/rules", { token });
  expect(rulesExpired.body.storedRules).toEqual({ D: 30, S: 15, B: 10, H: 50, R: 10, T: 15 });

  const badFree = await api(app, "PATCH", `/api/admin/families/${family.id}/membership`, {
    token: ADMIN_TOKEN,
    body: { plan: "free", expiresAt: new Date().toISOString() },
  });
  expect(badFree.status).toBe(422);
});

test("gentle mode, quiz reward null and sync day validation", async () => {
  const token = await loginParent("dev-parent-gentle", "温馨测试家长");
  const family = await createFamilyFor(token, "9-10", "安安");
  const switchGentle = await api(app, "PUT", "/api/family/rules", {
    token,
    body: { mode: "gentle" },
  });
  expect(switchGentle.status).toBe(200);
  expect(switchGentle.body.epoch).toBe(family.epoch + 1);
  expect((switchGentle.body.rules as { mode: string }).mode).toBe("gentle");

  const freeCustomGentle = await api(app, "PUT", "/api/family/rules", {
    token,
    body: { mode: "gentle", rules: { D: 20, S: 10, B: 10, H: 30, R: 15, T: 5 } },
  });
  expect(freeCustomGentle.status).toBe(403);

  const device = await bindDevice(token, "inst-gentle-1");
  const config = await api(app, "GET", "/api/tv/config", { token: device.deviceToken });
  expect(config.body.mode).toBe("gentle");

  const syncRest = await api(app, "POST", "/api/tv/sync", {
    token: device.deviceToken,
    key: null,
    body: {
      day,
      utcOffsetMinutes: offset,
      batchId: "batch-gentle-1",
      appliedEpoch: config.body.epoch as number,
      usage: [{ usageId: "use-gentle-1", kind: "child", seconds: 600, sessionId: "ses-gentle-1" }],
      events: [
        {
          clientEventId: "evt-rest-1",
          type: "rest_start",
          occurredAt: new Date(nowMs).toISOString(),
          data: { minutesLabel: 10, restMinutes: 5 },
        },
      ],
      state: state({
        continuousSeconds: 600,
        restActive: true,
        restEndsAt: new Date(nowMs + 5 * 60 * 1000).toISOString(),
      }),
    },
  });
  expect(syncRest.status).toBe(200);
  const today = (syncRest.body.config as { today: Record<string, unknown> }).today;
  expect(today.reminderCount).toBe(1);
  expect(today.restActive).toBe(true);
  expect(today.allowedSeconds).toBe(1800);
  expect(today.remainingSeconds).toBe(1200);

  const next = await api(app, "POST", "/api/quiz/next", {
    token: device.deviceToken,
    key: null,
    body: { day, utcOffsetMinutes: offset, level: "normal" },
  });
  expect(next.status).toBe(200);
  const question = next.body.question as { id: string; tier: string };
  expect(question.tier).toBe("9-10");
  const adminQ = await api(app, "GET", `/api/admin/questions/${question.id}`, {
    token: ADMIN_TOKEN,
  });
  const options = (adminQ.body.question as { options: Array<{ correct: boolean }> }).options;
  const answer = await api(app, "POST", "/api/quiz/answer", {
    token: device.deviceToken,
    key: null,
    body: {
      attemptId: "att-gentle-1",
      questionId: question.id,
      optionIndex: options.findIndex((option) => option.correct),
      day,
      utcOffsetMinutes: offset,
      gateId: "gate-gentle-1",
    },
  });
  expect(answer.status).toBe(200);
  expect(answer.body.correct).toBe(true);
  expect(answer.body.reward).toBeNull();

  const outOfRange = await api(app, "POST", "/api/tv/sync", {
    token: device.deviceToken,
    key: null,
    body: {
      day: "2026-12-22",
      utcOffsetMinutes: offset,
      batchId: "batch-range-1",
      appliedEpoch: config.body.epoch as number,
      usage: [],
      events: [],
      state: state(),
    },
  });
  expect(outOfRange.status).toBe(409);
  expect((outOfRange.body.error as { code: string }).code).toBe("DAY_OUT_OF_RANGE");
  expect(outOfRange.body.serverTime).toBeTruthy();

  const backfill = await api(app, "POST", "/api/tv/sync", {
    token: device.deviceToken,
    key: null,
    body: {
      day: "2026-12-13",
      utcOffsetMinutes: offset,
      batchId: "batch-range-2",
      appliedEpoch: config.body.epoch as number,
      usage: [{ usageId: "use-backfill-1", kind: "child", seconds: 60, sessionId: "ses-backfill" }],
      events: [],
      state: state(),
    },
  });
  expect(backfill.status).toBe(200);
  const tooOld = await api(app, "POST", "/api/tv/sync", {
    token: device.deviceToken,
    key: null,
    body: {
      day: "2026-12-12",
      utcOffsetMinutes: offset,
      batchId: "batch-range-3",
      appliedEpoch: config.body.epoch as number,
      usage: [],
      events: [],
      state: state(),
    },
  });
  expect(tooOld.status).toBe(409);

  const tooMany = await api(app, "POST", "/api/tv/sync", {
    token: device.deviceToken,
    key: null,
    body: {
      day,
      utcOffsetMinutes: offset,
      batchId: "batch-too-many",
      appliedEpoch: config.body.epoch as number,
      usage: Array.from({ length: 501 }, (_, index) => ({
        usageId: `use-many-${index}`,
        kind: "child",
        seconds: 1,
      })),
      events: [],
      state: state(),
    },
  });
  expect(tooMany.status).toBe(422);

  const badEvent = await api(app, "POST", "/api/tv/sync", {
    token: device.deviceToken,
    key: null,
    body: {
      day,
      utcOffsetMinutes: offset,
      batchId: "batch-bad-event",
      appliedEpoch: config.body.epoch as number,
      usage: [],
      events: [
        {
          clientEventId: "evt-bad",
          type: "unknown_type",
          occurredAt: new Date(nowMs).toISOString(),
          data: {},
        },
      ],
      state: state(),
    },
  });
  expect(badEvent.status).toBe(422);

  const offlineAttempt = await api(app, "POST", "/api/quiz/answer", {
    token: device.deviceToken,
    key: null,
    body: {
      attemptId: "att-shared-1",
      questionId: question.id,
      optionIndex: options.findIndex((option) => option.correct),
      day,
      utcOffsetMinutes: offset,
      gateId: "gate-inline-1",
    },
  });
  expect(offlineAttempt.status).toBe(200);
  const syncShared = await api(app, "POST", "/api/tv/sync", {
    token: device.deviceToken,
    key: null,
    body: {
      day,
      utcOffsetMinutes: offset,
      batchId: "batch-shared-1",
      appliedEpoch: config.body.epoch as number,
      usage: [],
      events: [
        {
          clientEventId: "evt-shared-1",
          type: "gate_open",
          occurredAt: new Date(nowMs).toISOString(),
          data: { gateId: "gate-shared-1" },
        },
        {
          clientEventId: "evt-shared-2",
          type: "quiz_answer",
          occurredAt: new Date(nowMs).toISOString(),
          data: {
            attemptId: "att-shared-1",
            gateId: "gate-inline-1",
            questionId: question.id,
            optionIndex: options.findIndex((option) => option.correct),
            correct: true,
            wrongStreakAfter: 0,
            easyNext: false,
            reward: {
              gainMinutes: 10,
              truncated: false,
              allowedMinutes: 30,
              remainingSeconds: 1200,
              kAfter: 1,
            },
          },
        },
      ],
      state: state(),
    },
  });
  expect(syncShared.status).toBe(200);
  expect((syncShared.body.accepted as { eventIds: string[] }).eventIds).toEqual([
    "evt-shared-1",
    "evt-shared-2",
  ]);
  const sharedToday = (syncShared.body.config as { today: Record<string, unknown> }).today;
  expect(sharedToday.attempts).toBe(2);
  expect(sharedToday.rewardMinutes).toBe(0);
});

test("admin writes require idempotency keys and validation", async () => {
  const noKey = await api(app, "POST", "/api/admin/managed-apps", {
    token: ADMIN_TOKEN,
    key: null,
    body: { packageName: "com.example.nokey", displayName: "无键" },
  });
  expect(noKey.status).toBe(400);
  const badPackage = await api(app, "POST", "/api/admin/managed-apps", {
    token: ADMIN_TOKEN,
    body: { packageName: "bad name", displayName: "坏包名" },
  });
  expect(badPackage.status).toBe(422);
  const created = await api(app, "POST", "/api/admin/managed-apps", {
    token: ADMIN_TOKEN,
    key: "admin-app-idem-1",
    body: { packageName: "com.example.idem", displayName: "幂等应用" },
  });
  expect(created.status).toBe(201);
  const replayed = await api(app, "POST", "/api/admin/managed-apps", {
    token: ADMIN_TOKEN,
    key: "admin-app-idem-1",
    body: { packageName: "com.example.idem", displayName: "幂等应用" },
  });
  expect(replayed.status).toBe(201);
  expect((replayed.body as { id: string }).id).toBe((created.body as { id: string }).id);
  const appId = (created.body as { id: string }).id;
  const deleted = await api(app, "DELETE", `/api/admin/managed-apps/${appId}`, {
    token: ADMIN_TOKEN,
  });
  expect(deleted.status).toBe(204);
  const missingDelete = await api(app, "DELETE", `/api/admin/managed-apps/${appId}`, {
    token: ADMIN_TOKEN,
  });
  expect(missingDelete.status).toBe(404);

  const login = await api(app, "POST", "/api/auth/dev-login", {
    key: null,
    body: { devUserId: "dev-parent-report-free", displayName: "免费家长" },
  });
  const token = login.body.token as string;
  await createFamilyFor(token, "3-5", "小果");
  const report = await api(app, "GET", "/api/family/report/today", { token });
  expect(report.status).toBe(403);
  expect((report.body.error as { details: { feature: string } }).details.feature).toBe("report");
});

test("resetDatabase recreates the schema and reseeds with an optional demo family", async () => {
  await database.client`DELETE FROM quiz_questions`;
  const emptied = await database.client<
    Array<{ count: string }>
  >`SELECT count(*) FROM quiz_questions`;
  expect(Number(emptied[0]?.count)).toBe(0);

  await resetDatabase(database, { demo: true });
  const restored = await database.client<
    Array<{ count: string }>
  >`SELECT count(*) FROM quiz_questions`;
  expect(Number(restored[0]?.count)).toBe(QUESTIONS.length);
  const demoParents = await database.client<Array<{ count: string }>>`
    SELECT count(*) FROM parents WHERE dev_user_id = 'dev-parent-demo'
  `;
  expect(Number(demoParents[0]?.count)).toBe(1);
});

test("wx-login exchanges code for a persistent parent session", async () => {
  const wxApp = createApp({
    db: database.db,
    clock: () => nowMs,
    wx: stubWxGateway({ "code-first": "openid-a", "code-again": "openid-a" }),
  });
  const first = await api(wxApp, "POST", "/api/auth/wx-login", {
    key: null,
    body: { code: "code-first" },
  });
  expect(first.status).toBe(200);
  const firstToken = first.body.token as string;
  expect(firstToken.startsWith("qps_")).toBe(true);
  expect(first.body.tokenType).toBe("Bearer");
  expect(first.body.family).toBeNull();
  const firstParent = first.body.parent as { id: string; displayName: string };
  expect(firstParent.displayName).toBe("家长");
  expect(firstParent.id.startsWith("par_")).toBe(true);

  const me = await api(wxApp, "GET", "/api/me", { token: firstToken });
  expect(me.status).toBe(200);
  expect((me.body.parent as { id: string }).id).toBe(firstParent.id);

  const again = await api(wxApp, "POST", "/api/auth/wx-login", {
    key: null,
    body: { code: "code-again" },
  });
  expect(again.status).toBe(200);
  expect((again.body.parent as { id: string }).id).toBe(firstParent.id);
  expect((again.body.token as string) !== firstToken).toBe(true);
});

test("wx-login validates code and maps upstream failures", async () => {
  const wxApp = createApp({
    db: database.db,
    clock: () => nowMs,
    wx: stubWxGateway({}),
  });
  const missing = await api(wxApp, "POST", "/api/auth/wx-login", { key: null, body: {} });
  expect(missing.status).toBe(422);
  expect((missing.body.error as { code: string }).code).toBe("VALIDATION_FAILED");

  const empty = await api(wxApp, "POST", "/api/auth/wx-login", { key: null, body: { code: "" } });
  expect(empty.status).toBe(422);
  expect((empty.body.error as { code: string }).code).toBe("VALIDATION_FAILED");

  const invalid = await api(wxApp, "POST", "/api/auth/wx-login", {
    key: null,
    body: { code: "invalid-code" },
  });
  expect(invalid.status).toBe(401);
  expect((invalid.body.error as { code: string }).code).toBe("WX_CODE_INVALID");

  const upstream = await api(wxApp, "POST", "/api/auth/wx-login", {
    key: null,
    body: { code: "never-mapped" },
  });
  expect(upstream.status).toBe(502);
  expect((upstream.body.error as { code: string }).code).toBe("WX_UPSTREAM_ERROR");
});

test("dev-login is disabled when not allowed while wx-login keeps working", async () => {
  const gated = createApp({
    db: database.db,
    clock: () => nowMs,
    allowDevLogin: false,
    wx: stubWxGateway({ "code-gated": "openid-gated" }),
  });
  const dev = await api(gated, "POST", "/api/auth/dev-login", {
    key: null,
    body: { devUserId: "dev-parent-gated" },
  });
  expect(dev.status).toBe(404);
  expect((dev.body.error as { code: string }).code).toBe("NOT_FOUND");

  const wxLogin = await api(gated, "POST", "/api/auth/wx-login", {
    key: null,
    body: { code: "code-gated" },
  });
  expect(wxLogin.status).toBe(200);
  const wxToken = wxLogin.body.token as string;
  const me = await api(gated, "GET", "/api/me", { token: wxToken });
  expect(me.status).toBe(200);
});

test("strict full-screen lock toggle and immediate lock override temporary unlock", async () => {
  const token = await loginParent("dev-parent-lock", "锁定测试家长");
  const family = await createFamilyFor(token, "3-5", "锁锁");
  const bound = await bindDevice(token, "install-lock-device", "客厅电视");
  const deviceId = bound.deviceId;

  const initialConfig = await api(app, "GET", "/api/tv/config", { token: bound.deviceToken });
  expect(initialConfig.status).toBe(200);
  expect((initialConfig.body.device as { strictLockEnabled: boolean }).strictLockEnabled).toBe(
    false,
  );
  expect((initialConfig.body.forceLock as { active: boolean }).active).toBe(false);

  const unlock = await api(app, "POST", `/api/family/devices/${deviceId}/unlocks`, {
    token,
    body: { minutes: 30 },
  });
  expect(unlock.status).toBe(201);

  const invalidStrict = await api(app, "PUT", `/api/family/devices/${deviceId}/strict-lock`, {
    token,
    body: { enabled: "yes" },
  });
  expect(invalidStrict.status).toBe(422);

  const strict = await api(app, "PUT", `/api/family/devices/${deviceId}/strict-lock`, {
    token,
    body: { enabled: true },
  });
  expect(strict.status).toBe(200);
  expect((strict.body.device as { strictLockEnabled: boolean }).strictLockEnabled).toBe(true);
  const familyAfterStrict = await api(app, "GET", "/api/family", { token });
  expect(familyAfterStrict.body.epoch as number).toBeGreaterThan(family.epoch);
  const strictAgain = await api(app, "PUT", `/api/family/devices/${deviceId}/strict-lock`, {
    token,
    body: { enabled: true },
  });
  expect(strictAgain.status).toBe(200);
  const familyAfterStrictAgain = await api(app, "GET", "/api/family", { token });
  expect(familyAfterStrictAgain.body.epoch as number).toBe(familyAfterStrict.body.epoch as number);

  const force = await api(app, "POST", `/api/family/devices/${deviceId}/force-lock`, {
    token,
    body: {},
  });
  expect(force.status).toBe(200);
  expect((force.body.forceLock as { active: boolean }).active).toBe(true);
  expect((force.body.device as { forceLock: { active: boolean } }).forceLock.active).toBe(true);
  expect((force.body.device as { activeUnlock: unknown }).activeUnlock).toBeNull();

  const forceAgain = await api(app, "POST", `/api/family/devices/${deviceId}/force-lock`, {
    token,
    body: {},
  });
  expect(forceAgain.status).toBe(200);
  expect((forceAgain.body.forceLock as { revision: number }).revision).toBe(
    (force.body.forceLock as { revision: number }).revision,
  );
  const blockedUnlock = await api(app, "POST", `/api/family/devices/${deviceId}/unlocks`, {
    token,
    body: { minutes: 15 },
  });
  expect(blockedUnlock.status).toBe(409);
  expect((blockedUnlock.body.error as { code: string }).code).toBe("CONFLICT");

  const lockedConfig = await api(app, "GET", "/api/tv/config", { token: bound.deviceToken });
  expect(lockedConfig.status).toBe(200);
  expect((lockedConfig.body.device as { strictLockEnabled: boolean }).strictLockEnabled).toBe(true);
  expect((lockedConfig.body.forceLock as { active: boolean }).active).toBe(true);
  expect((lockedConfig.body.bypass as { active: boolean }).active).toBe(false);

  const release = await api(app, "DELETE", `/api/family/devices/${deviceId}/force-lock`, {
    token,
    body: {},
  });
  expect(release.status).toBe(200);
  expect((release.body.forceLock as { active: boolean }).active).toBe(false);
  const releaseAgain = await api(app, "DELETE", `/api/family/devices/${deviceId}/force-lock`, {
    token,
    body: {},
  });
  expect(releaseAgain.status).toBe(200);
  expect((releaseAgain.body.forceLock as { revision: number }).revision).toBe(
    (release.body.forceLock as { revision: number }).revision,
  );

  const unlockedConfig = await api(app, "GET", "/api/tv/config", { token: bound.deviceToken });
  expect((unlockedConfig.body.forceLock as { active: boolean }).active).toBe(false);
  expect((unlockedConfig.body.device as { strictLockEnabled: boolean }).strictLockEnabled).toBe(
    true,
  );
});

test("tv SSE stream requires device auth and delivers parent invalidation events", async () => {
  const token = await loginParent("dev-parent-sse", "SSE 测试家长");
  await createFamilyFor(token, "3-5", "流流");
  const bound = await bindDevice(token, "install-sse-device", "客厅电视");
  const events = createEventHub("");
  const sseApp = createApp({
    db: database.db,
    clock: () => nowMs,
    allowDevLogin: true,
    events,
  });

  const unauthorized = await sseApp.request(new Request("http://localhost/api/tv/events"));
  expect(unauthorized.status).toBe(401);

  const response = await sseApp.request(
    new Request("http://localhost/api/tv/events", {
      headers: { Authorization: `Bearer ${bound.deviceToken}` },
    }),
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("SSE response body missing");
  const decoder = new TextDecoder();
  let buffer = "";
  const readUntil = async (target: string): Promise<void> => {
    const deadline = Date.now() + 3000;
    while (!buffer.includes(target)) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error(`timed out waiting for SSE ${target}`);
      const chunk = await Promise.race([
        reader.read().then((result) => ({ result })),
        Bun.sleep(remaining).then(() => null),
      ]);
      if (chunk === null) continue;
      if (chunk.result.done) throw new Error(`SSE stream ended before ${target}`);
      buffer += decoder.decode(chunk.result.value, { stream: true });
    }
  };

  try {
    await readUntil("event: ready");
    const force = await api(sseApp, "POST", `/api/family/devices/${bound.deviceId}/force-lock`, {
      token,
      body: {},
    });
    expect(force.status).toBe(200);
    await readUntil("event: change");
  } finally {
    await reader.cancel();
    events.close();
  }
});

test("device rename validates ownership, input, epoch, config sync and invalidation", async () => {
  const token = await loginParent("dev-parent-rename", "重命名测试家长");
  const family = await createFamilyFor(token, "3-5", "豆豆");
  const bound = await bindDevice(token, "install-rename-1", "客厅电视");
  const before = await api(app, "GET", "/api/tv/config", { token: bound.deviceToken });
  expect(before.status).toBe(200);
  expect((before.body.device as { name: string }).name).toBe("客厅电视");
  const epochBefore = before.body.epoch as number;

  const published: Array<{ deviceId: string; reason: string }> = [];
  const events: TvEventHub = {
    publish(deviceId, reason) {
      published.push({ deviceId, reason });
    },
    subscribe() {
      return () => {};
    },
    close() {},
  };
  const renameApp = createApp({
    db: database.db,
    clock: () => nowMs,
    allowDevLogin: true,
    events,
  });
  const path = `/api/family/devices/${bound.deviceId}/name`;

  const noAuth = await api(renameApp, "PUT", path, { key: null, body: { name: "卧室电视" } });
  expect(noAuth.status).toBe(401);
  expect((noAuth.body.error as { code: string }).code).toBe("UNAUTHORIZED");

  const deviceAuth = await api(renameApp, "PUT", path, {
    token: bound.deviceToken,
    body: { name: "卧室电视" },
  });
  expect(deviceAuth.status).toBe(401);
  expect((deviceAuth.body.error as { code: string }).code).toBe("UNAUTHORIZED");

  const empty = await api(renameApp, "PUT", path, { token, body: { name: "   " } });
  expect(empty.status).toBe(422);
  expect((empty.body.error as { code: string }).code).toBe("VALIDATION_FAILED");
  const tooLong = await api(renameApp, "PUT", path, {
    token,
    body: { name: "a".repeat(21) },
  });
  expect(tooLong.status).toBe(422);
  expect((tooLong.body.error as { code: string }).code).toBe("VALIDATION_FAILED");
  const missing = await api(renameApp, "PUT", path, { token, body: {} });
  expect(missing.status).toBe(422);

  const otherToken = await loginParent("dev-parent-rename-other", "别家家长");
  await createFamilyFor(otherToken, "6-8", "别人家");
  const foreign = await api(renameApp, "PUT", path, {
    token: otherToken,
    body: { name: "别人家电视" },
  });
  expect(foreign.status).toBe(404);
  expect((foreign.body.error as { code: string }).code).toBe("NOT_FOUND");
  const afterRejected = await api(app, "GET", "/api/tv/config", { token: bound.deviceToken });
  expect((afterRejected.body.device as { name: string }).name).toBe("客厅电视");
  expect(afterRejected.body.epoch).toBe(epochBefore);
  expect(published).toEqual([]);

  const renameKey = "rename-device-1";
  const renamed = await api(renameApp, "PUT", path, {
    token,
    key: renameKey,
    body: { name: " 卧室电视 " },
  });
  expect(renamed.status).toBe(200);
  expect((renamed.body.device as { name: string }).name).toBe("卧室电视");
  expect(published).toEqual([{ deviceId: bound.deviceId, reason: "rename" }]);

  const renamedReplay = await api(renameApp, "PUT", path, {
    token,
    key: renameKey,
    body: { name: " 卧室电视 " },
  });
  expect(renamedReplay.status).toBe(200);
  expect(renamedReplay.body).toEqual(renamed.body);
  expect(published.length).toBe(1);

  const renameConflict = await api(renameApp, "PUT", path, {
    token,
    key: renameKey,
    body: { name: "书房电视" },
  });
  expect(renameConflict.status).toBe(409);
  expect((renameConflict.body.error as { code: string }).code).toBe("IDEMPOTENCY_CONFLICT");

  const configAfter = await api(app, "GET", "/api/tv/config", { token: bound.deviceToken });
  expect(configAfter.status).toBe(200);
  expect((configAfter.body.device as { name: string }).name).toBe("卧室电视");
  expect(configAfter.body.epoch).toBe(epochBefore + 1);

  const sync = await api(app, "POST", "/api/tv/sync", {
    token: bound.deviceToken,
    key: null,
    body: {
      day,
      utcOffsetMinutes: offset,
      batchId: "batch-rename-1",
      appliedEpoch: configAfter.body.epoch as number,
      usage: [],
      events: [],
      state: state(),
    },
  });
  expect(sync.status).toBe(200);
  expect((sync.body.config as { device: { name: string } }).device.name).toBe("卧室电视");

  const sameName = await api(renameApp, "PUT", path, {
    token,
    key: "rename-device-same",
    body: { name: "卧室电视" },
  });
  expect(sameName.status).toBe(200);
  expect((sameName.body.device as { name: string }).name).toBe("卧室电视");
  expect(published.length).toBe(1);
  const familyAfterSame = await api(app, "GET", "/api/family", { token });
  expect(familyAfterSame.body.epoch).toBe(epochBefore + 1);

  const unbound = await api(app, "DELETE", `/api/family/devices/${bound.deviceId}`, { token });
  expect(unbound.status).toBe(200);
  const afterUnbind = await api(renameApp, "PUT", path, {
    token,
    body: { name: "重新命名" },
  });
  expect(afterUnbind.status).toBe(404);
  expect((afterUnbind.body.error as { code: string }).code).toBe("NOT_FOUND");
  expect(family.id).toBeTruthy();
});
