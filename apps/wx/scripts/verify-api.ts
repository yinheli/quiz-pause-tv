import { API_BASE } from "../src/utils/api-base.generated";

const BASE = (process.env.WX_VERIFY_API_BASE ?? API_BASE).replace(/\/+$/, "");
const ADMIN_TOKEN = process.env.CONSOLE_ADMIN_TOKEN ?? "dev-console-admin-token";
const OFFSET = 480;

let passed = 0;
let failed = 0;

function check(name: string, condition: unknown, detail?: unknown): void {
  if (condition) {
    passed += 1;
    console.log(`PASS ${name}`);
    return;
  }
  failed += 1;
  console.log(`FAIL ${name}${detail === undefined ? "" : `: ${JSON.stringify(detail)}`}`);
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function num(value: unknown): number {
  return typeof value === "number" ? value : Number.NaN;
}

function uuid(): string {
  return crypto.randomUUID();
}

interface ApiResult {
  status: number;
  body: Record<string, unknown>;
  rawText: string;
  serverTimeHeader: string;
}

async function call(
  method: string,
  path: string,
  options: { token?: string; body?: unknown; idem?: boolean } = {},
): Promise<ApiResult> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.idem !== false && ["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    headers["Idempotency-Key"] = headers["Idempotency-Key"] ?? uuid();
  }
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const rawText = await response.text();
  let body: Record<string, unknown> = {};
  if (rawText.length > 0) {
    try {
      body = asRecord(JSON.parse(rawText));
    } catch {
      body = {};
    }
  }
  return {
    status: response.status,
    body,
    rawText,
    serverTimeHeader: response.headers.get("x-server-time") ?? "",
  };
}

function errorOf(result: ApiResult): Record<string, unknown> {
  return asRecord(result.body.error);
}

function errorDetails(result: ApiResult): Record<string, unknown> {
  return asRecord(errorOf(result).details);
}

function localDayFrom(serverTime: string): string {
  const ms = Date.parse(serverTime);
  const safeMs = Number.isFinite(ms) ? ms : Date.now();
  return new Date(safeMs + OFFSET * 60000).toISOString().slice(0, 10);
}

async function main(): Promise<void> {
  const health = await call("GET", "/health", { idem: false });
  check("health 200 + db true", health.status === 200 && health.body.db === true, health);
  check("health X-Server-Time header", health.serverTimeHeader.length > 0);
  const serverTime = str(health.body.serverTime);
  check("health serverTime is ISO", Number.isFinite(Date.parse(serverTime)), serverTime);

  const devUserId = `wx-verify-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const login = await call("POST", "/api/auth/dev-login", {
    idem: false,
    body: { devUserId, displayName: "验证家长" },
  });
  check("dev-login 200", login.status === 200, login.status);
  const parentToken = str(login.body.token);
  check("dev-login token qps_", parentToken.startsWith("qps_"));
  check("dev-login tokenType Bearer", login.body.tokenType === "Bearer");
  check("dev-login family null for new dev user", login.body.family === null);
  check(
    "dev-login parent displayName",
    str(asRecord(login.body.parent).displayName) === "验证家长",
  );
  check("dev-login expiresAt ISO", Number.isFinite(Date.parse(str(login.body.expiresAt))));

  const wxEmpty = await call("POST", "/api/auth/wx-login", {
    idem: false,
    body: { code: "" },
  });
  check("wx-login empty code 422", wxEmpty.status === 422, wxEmpty.status);
  check(
    "wx-login empty code VALIDATION_FAILED",
    str(asRecord(wxEmpty.body.error).code) === "VALIDATION_FAILED",
    wxEmpty.body,
  );
  const wxUnknown = await call("POST", "/api/auth/wx-login", {
    idem: false,
    body: { code: `wx-verify-invalid-${Date.now()}` },
  });
  check(
    "wx-login unknown code 401 or 503",
    wxUnknown.status === 401 || wxUnknown.status === 503,
    wxUnknown.status,
  );
  const wxUnknownCode = str(asRecord(wxUnknown.body.error).code);
  check(
    "wx-login unknown code error code",
    wxUnknownCode === "WX_CODE_INVALID" || wxUnknownCode === "WX_NOT_CONFIGURED",
    wxUnknown.body,
  );

  const meBefore = await call("GET", "/api/me", { token: parentToken });
  check(
    "me 200 family null",
    meBefore.status === 200 && meBefore.body.family === null,
    meBefore.status,
  );

  const createKey = uuid();
  const familyBody = { childNickname: "果果", ageTier: "3-5" };
  const create = await call("POST", "/api/family", {
    token: parentToken,
    body: familyBody,
    idem: false,
  });
  check("family POST without Idempotency-Key rejected 400", create.status === 400);
  const createWithBody = await fetch(`${BASE}/api/family`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${parentToken}`,
      "Idempotency-Key": createKey,
    },
    body: JSON.stringify(familyBody),
  });
  const createdBody = asRecord(await createWithBody.json());
  check("family create 201", createWithBody.status === 201, createWithBody.status);
  const familyId = str(createdBody.id);
  check("family id fam_", familyId.startsWith("fam_"));
  const membership = asRecord(createdBody.membership);
  check(
    "family free inactive membership",
    membership.plan === "free" && membership.active === false,
  );
  check("family mode challenge", createdBody.mode === "challenge");
  check(
    "family rules preset",
    JSON.stringify(createdBody.rules) ===
      JSON.stringify({ D: 20, S: 10, B: 10, H: 30, R: 10, T: 5 }),
  );
  check("family ageTier", createdBody.ageTier === "3-5");
  check("family devices empty", asArray(createdBody.devices).length === 0);
  const createdEpoch = num(createdBody.epoch);
  check("family epoch >= 1", createdEpoch >= 1, createdEpoch);

  const replay = await fetch(`${BASE}/api/family`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${parentToken}`,
      "Idempotency-Key": createKey,
    },
    body: JSON.stringify(familyBody),
  });
  const replayBody = asRecord(await replay.json());
  check(
    "family create idempotent replay",
    replay.status === 201 && str(replayBody.id) === familyId,
    replay.status,
  );

  const rulesFree = await call("GET", "/api/family/rules", { token: parentToken });
  check("rules free 200", rulesFree.status === 200);
  check("rules editable false", rulesFree.body.editable === false);
  check("rules customRulesActive false", rulesFree.body.customRulesActive === false);
  check(
    "rules presets both modes",
    JSON.stringify(rulesFree.body.presets) ===
      JSON.stringify({
        challenge: { D: 20, S: 10, B: 10, H: 30, R: 10, T: 5 },
        gentle: { D: 20, S: 10, B: 10, H: 30, R: 10, T: 5 },
      }),
  );
  check("rules validation ok", asRecord(rulesFree.body.validation).ok === true);

  const freeCustom = await call("PUT", "/api/family/rules", {
    token: parentToken,
    body: { rules: { D: 25, S: 10, B: 10, H: 45, R: 10, T: 5 } },
  });
  check(
    "free custom rules 403 MEMBERSHIP_REQUIRED",
    freeCustom.status === 403 && errorOf(freeCustom).code === "MEMBERSHIP_REQUIRED",
    freeCustom.status,
  );
  check("free custom rules details.feature", errorDetails(freeCustom).feature === "custom-rules");

  const freeSwitch = await call("PUT", "/api/family/rules", {
    token: parentToken,
    body: { mode: "gentle" },
  });
  check("free mode switch 200", freeSwitch.status === 200);
  const switchedRules = asRecord(freeSwitch.body.rules);
  check("free mode switch mode gentle", switchedRules.mode === "gentle");
  check("free mode switch epoch increments", num(freeSwitch.body.epoch) > createdEpoch);
  check("free mode switch devices is array", Array.isArray(freeSwitch.body.devices));
  check(
    "free gentle rules preset",
    JSON.stringify(switchedRules.rules) ===
      JSON.stringify({ D: 20, S: 10, B: 10, H: 30, R: 10, T: 5 }),
  );
  const backToChallenge = await call("PUT", "/api/family/rules", {
    token: parentToken,
    body: { mode: "challenge" },
  });
  check("free mode switch back 200", backToChallenge.status === 200);

  const invalidResolve = await call("POST", "/api/binding/resolve", {
    token: parentToken,
    body: { qrPayload: "not-a-quizpause-binding" },
  });
  check(
    "resolve invalid qr 404 BINDING_CODE_INVALID",
    invalidResolve.status === 404 && errorOf(invalidResolve).code === "BINDING_CODE_INVALID",
    invalidResolve.status,
  );

  const ticket = await call("POST", "/api/tv/binding-tickets", {
    body: {
      installationId: uuid(),
      deviceName: "客厅电视",
      model: "VERIFY",
      androidVersion: "11",
      appVersion: "0.1.0",
    },
  });
  check("binding ticket 201", ticket.status === 201, ticket.status);
  const ticketId = str(ticket.body.ticketId);
  const pairCode = str(ticket.body.pairCode);
  const pollToken = str(ticket.body.pollToken);
  const qrPayload = str(ticket.body.qrPayload);
  check("binding ticket pairCode 6 digits", /^\d{6}$/.test(pairCode), pairCode);
  check("binding ticket pollToken qpb_", pollToken.startsWith("qpb_"));
  check(
    "binding ticket qrPayload contains ticket and code",
    qrPayload.includes(ticketId) && qrPayload.includes(pairCode),
  );
  check("binding ticket ttlSeconds 600", ticket.body.ttlSeconds === 600);

  const resolved = await call("POST", "/api/binding/resolve", {
    token: parentToken,
    body: { pairCode },
  });
  check("resolve pairCode 200", resolved.status === 200);
  check(
    "resolve fields align",
    resolved.body.ticketId === ticketId &&
      resolved.body.deviceName === "客厅电视" &&
      resolved.body.pairCode === pairCode,
  );
  check("resolve expiresAt ISO", Number.isFinite(Date.parse(str(resolved.body.expiresAt))));

  const claim = await call("POST", "/api/binding/claim", {
    token: parentToken,
    body: { ticketId },
  });
  check("claim 201", claim.status === 201, claim.status);
  const device = asRecord(claim.body.device);
  const deviceId = str(device.id);
  check("claim device id dev_", deviceId.startsWith("dev_"));
  check("claim device name", device.name === "客厅电视");
  check(
    "claim family devices includes device",
    asArray(asRecord(claim.body.family).devices).length === 1,
  );
  check("claim device offline before TV poll", device.online === false, device.online);

  const offlineUnlock = await call("POST", `/api/family/devices/${deviceId}/unlocks`, {
    token: parentToken,
    body: { minutes: 15 },
  });
  check(
    "offline unlock 409 DEVICE_OFFLINE",
    offlineUnlock.status === 409 && errorOf(offlineUnlock).code === "DEVICE_OFFLINE",
    offlineUnlock.status,
  );
  check("offline unlock message", str(errorOf(offlineUnlock).message).includes("离线"));

  const poll = await call("GET", `/api/tv/binding-tickets/${ticketId}`, {
    token: pollToken,
    idem: false,
  });
  check("TV poll bound 200", poll.status === 200 && poll.body.status === "bound", poll.status);
  const deviceToken = str(poll.body.deviceToken);
  const tvConfigSnapshot = asRecord(poll.body.config);
  check("TV poll deviceToken qpd_", deviceToken.startsWith("qpd_"));
  check("TV poll config epoch", num(tvConfigSnapshot.epoch) > 0);
  check("TV poll config bypass inactive", asRecord(tvConfigSnapshot.bypass).active === false);
  check("TV poll config managedApps array", Array.isArray(tvConfigSnapshot.managedApps));

  const tvConfig = await call("GET", "/api/tv/config", { token: deviceToken, idem: false });
  check("TV config 200", tvConfig.status === 200);
  check("TV config device guarded", asRecord(tvConfig.body.device).guarded === true);
  const configEpoch = num(tvConfig.body.epoch);
  check("TV config epoch numeric", configEpoch >= 1);

  const meOnline = await call("GET", "/api/me", { token: parentToken });
  const onlineDevice = asRecord(asArray(asRecord(meOnline.body.family).devices)[0]);
  check("device online after TV config poll", onlineDevice.online === true, onlineDevice.online);
  check("device lastSeenAt present", Number.isFinite(Date.parse(str(onlineDevice.lastSeenAt))));
  check("device today null before sync", onlineDevice.today === null);

  const durationInvalid = await call("POST", `/api/family/devices/${deviceId}/unlocks`, {
    token: parentToken,
    body: { minutes: 45 },
  });
  check(
    "free unlock 45 422 UNLOCK_DURATION_INVALID",
    durationInvalid.status === 422 && errorOf(durationInvalid).code === "UNLOCK_DURATION_INVALID",
    durationInvalid.status,
  );
  check("unlock duration errors array", asArray(errorDetails(durationInvalid).errors).length > 0);

  const unlockCreate = await call("POST", `/api/family/devices/${deviceId}/unlocks`, {
    token: parentToken,
    body: { minutes: 15 },
  });
  check("unlock create 201", unlockCreate.status === 201, unlockCreate.status);
  const createdUnlock = asRecord(unlockCreate.body.unlock);
  const unlockId = str(createdUnlock.id);
  check(
    "unlock fields align",
    unlockId.startsWith("unl_") &&
      createdUnlock.status === "active" &&
      createdUnlock.minutes === 15 &&
      createdUnlock.endedAt === null &&
      createdUnlock.endedEarly === false &&
      createdUnlock.extensionCount === 0,
  );
  const firstStart = Date.parse(str(createdUnlock.startedAt));
  const firstEnd = Date.parse(str(createdUnlock.endsAt));
  check("unlock end is start + 15m", firstEnd - firstStart === 15 * 60000);

  const duplicateUnlock = await call("POST", `/api/family/devices/${deviceId}/unlocks`, {
    token: parentToken,
    body: { minutes: 15 },
  });
  check(
    "second unlock 409 UNLOCK_ALREADY_ACTIVE",
    duplicateUnlock.status === 409 && errorOf(duplicateUnlock).code === "UNLOCK_ALREADY_ACTIVE",
    duplicateUnlock.status,
  );

  const extended = await call(
    "POST",
    `/api/family/devices/${deviceId}/unlocks/${unlockId}/extend`,
    {
      token: parentToken,
      body: { minutes: 30 },
    },
  );
  check("unlock extend 200", extended.status === 200);
  const extendedUnlock = asRecord(extended.body.unlock);
  check(
    "unlock extend fields",
    extendedUnlock.minutes === 45 &&
      extendedUnlock.extensionCount === 1 &&
      Date.parse(str(extendedUnlock.endsAt)) === firstEnd + 30 * 60000,
  );

  const unlockState = await call("GET", `/api/family/devices/${deviceId}/unlocks`, {
    token: parentToken,
  });
  check("unlock state 200", unlockState.status === 200);
  check("unlock state active id", str(asRecord(unlockState.body.active).id) === unlockId);
  check("unlock state history array", asArray(unlockState.body.history).length >= 1);

  const ended = await call("POST", `/api/family/devices/${deviceId}/unlocks/${unlockId}/end`, {
    token: parentToken,
    body: {},
  });
  check("unlock end 200", ended.status === 200);
  const endedUnlock = asRecord(ended.body.unlock);
  check(
    "unlock ended fields",
    endedUnlock.status === "ended" &&
      endedUnlock.endedEarly === true &&
      Number.isFinite(Date.parse(str(endedUnlock.endedAt))),
  );

  const freeReport = await call("GET", "/api/family/report/today", { token: parentToken });
  check(
    "free report 403 MEMBERSHIP_REQUIRED",
    freeReport.status === 403 && errorOf(freeReport).code === "MEMBERSHIP_REQUIRED",
    freeReport.status,
  );
  check("free report details.feature report", errorDetails(freeReport).feature === "report");

  const adminMembership = await call("PATCH", `/api/admin/families/${familyId}/membership`, {
    token: ADMIN_TOKEN,
    body: { plan: "member", expiresAt: null },
  });
  check("admin membership 200", adminMembership.status === 200, adminMembership.status);
  check(
    "membership active true",
    asRecord(asRecord(adminMembership.body.family).membership).active === true,
  );

  const memberRules = await call("GET", "/api/family/rules", { token: parentToken });
  check(
    "member rules editable true",
    memberRules.body.editable === true && memberRules.body.customRulesActive === true,
  );

  const customRules = await call("PUT", "/api/family/rules", {
    token: parentToken,
    body: { rules: { D: 25, S: 10, B: 10, H: 45, R: 10, T: 5 } },
  });
  check("member custom rules 200", customRules.status === 200, customRules.status);
  const customRulesDto = asRecord(customRules.body.rules);
  check(
    "member custom rules applied",
    JSON.stringify(customRulesDto.rules) ===
      JSON.stringify({ D: 25, S: 10, B: 10, H: 45, R: 10, T: 5 }) &&
      customRulesDto.editable === true,
  );
  const effects = asArray(customRules.body.devices);
  check(
    "member custom rules devices effect fields",
    effects.length === 1 &&
      typeof asRecord(effects[0]).pendingSync === "boolean" &&
      typeof asRecord(effects[0]).applied === "string",
  );

  const invalidRules = await call("PUT", "/api/family/rules", {
    token: parentToken,
    body: { rules: { D: 20, S: 25, B: 10, H: 30, R: 10, T: 5 } },
  });
  check(
    "invalid rules 422 RULE_INVALID",
    invalidRules.status === 422 && errorOf(invalidRules).code === "RULE_INVALID",
    invalidRules.status,
  );
  check(
    "invalid rules details errors",
    asArray(errorDetails(invalidRules).errors).includes("单次连续观看上限不能大于每日基础额度"),
  );

  const warningRules = await call("PUT", "/api/family/rules", {
    token: parentToken,
    body: { rules: { D: 20, S: 10, B: 10, H: 20, R: 20, T: 5 } },
  });
  check("D=H and R>=H warning rules saved 200", warningRules.status === 200, warningRules.status);
  const warnings = asArray(asRecord(asRecord(warningRules.body.rules).validation).warnings);
  check("warning rules include D=H and R>=H warnings", warnings.length >= 2, warnings);

  const restoredRules = await call("PUT", "/api/family/rules", {
    token: parentToken,
    body: { rules: { D: 25, S: 10, B: 10, H: 45, R: 10, T: 5 } },
  });
  check("restore member custom rules 200", restoredRules.status === 200);

  const tvConfigAgain = await call("GET", "/api/tv/config", { token: deviceToken, idem: false });
  const syncEpoch = num(tvConfigAgain.body.epoch);
  const day = localDayFrom(str(tvConfigAgain.body.serverTime));
  const batchId = uuid();
  const occurredAt = new Date().toISOString();
  const syncBody = {
    day,
    utcOffsetMinutes: OFFSET,
    batchId,
    appliedEpoch: syncEpoch,
    usage: [{ usageId: `use_${uuid()}`, kind: "child", seconds: 120, sessionId: `ses_${uuid()}` }],
    events: [
      {
        clientEventId: `evt_${uuid()}`,
        type: "rest_start",
        occurredAt,
        data: { minutesLabel: 10, restMinutes: 5 },
      },
      { clientEventId: `evt_${uuid()}`, type: "lock", occurredAt, data: { reason: "hardcap" } },
      {
        clientEventId: `evt_${uuid()}`,
        type: "gate_open",
        occurredAt,
        data: { gateId: "gate_verify_1" },
      },
    ],
    state: {
      continuousSeconds: 0,
      wrongStreak: 0,
      gateOpen: false,
      gateSuspended: false,
      restActive: false,
      restEndsAt: null,
      locked: false,
      lockReason: null,
    },
  };
  const sync = await call("POST", "/api/tv/sync", { token: deviceToken, body: syncBody });
  check("TV sync 200", sync.status === 200, sync.status);
  const accepted = asRecord(sync.body.accepted);
  check(
    "TV sync accepted usage/events",
    asArray(accepted.usageIds).length === 1 && asArray(accepted.eventIds).length === 3,
  );
  const replaySync = await call("POST", "/api/tv/sync", {
    token: deviceToken,
    body: syncBody,
    idem: false,
  });
  check(
    "TV sync replay duplicates",
    replaySync.status === 200 &&
      asArray(asRecord(replaySync.body.duplicates).usageIds).length === 1 &&
      asArray(asRecord(replaySync.body.duplicates).eventIds).length === 3,
  );

  const nextQuestion = await call("POST", "/api/quiz/next", {
    token: deviceToken,
    body: { day, utcOffsetMinutes: OFFSET, level: "normal" },
  });
  check("quiz next 200", nextQuestion.status === 200, nextQuestion.status);
  const question = asRecord(nextQuestion.body.question);
  check(
    "quiz next public question hides correct",
    question.id !== undefined && question.options !== undefined && !("correct" in question),
  );
  const answer = await call("POST", "/api/quiz/answer", {
    token: deviceToken,
    body: {
      attemptId: `att_${uuid()}`,
      questionId: str(question.id),
      optionIndex: 0,
      day,
      utcOffsetMinutes: OFFSET,
      gateId: "gate_verify_1",
    },
  });
  check("quiz answer 200", answer.status === 200, answer.status);
  check(
    "quiz answer fields",
    typeof answer.body.correct === "boolean" &&
      typeof answer.body.correctIndex === "number" &&
      typeof answer.body.explain === "string" &&
      "reward" in answer.body,
  );

  const report = await call("GET", "/api/family/report/today", { token: parentToken });
  check("member report 200", report.status === 200, report.status);
  check("report date", /^\d{4}-\d{2}-\d{2}$/.test(str(report.body.date)));
  check("report membership active", asRecord(report.body.membership).active === true);
  const reportDevices = asArray(report.body.devices);
  check("report devices length 1", reportDevices.length === 1);
  const reportDevice = asRecord(reportDevices[0]);
  check(
    "report device fields",
    reportDevice.deviceId === deviceId &&
      reportDevice.deviceName === "客厅电视" &&
      reportDevice.online === true,
  );
  check(
    "report guardedWatchSeconds >= 120",
    num(reportDevice.guardedWatchSeconds) >= 120,
    reportDevice.guardedWatchSeconds,
  );
  check("report parentWatchSeconds numeric", typeof reportDevice.parentWatchSeconds === "number");
  check(
    "report longestChildSessionSeconds >= 120",
    num(reportDevice.longestChildSessionSeconds) >= 120,
  );
  const reportQuiz = asRecord(reportDevice.quiz);
  check(
    "report quiz fields present",
    [
      "gateTriggers",
      "completedGates",
      "attempts",
      "completionRate",
      "firstTryCorrect",
      "firstTryCorrectRate",
      "correctAnswers",
      "averageAttempts",
      "rewardsGranted",
      "rewardMinutes",
    ].every((key) => key in reportQuiz),
  );
  check(
    "report restCount/lockEvents",
    reportDevice.restCount === 1 && reportDevice.lockEvents === 1,
  );
  const reportUnlocks = asArray(reportDevice.unlocks);
  check(
    "report unlocks record fields",
    reportUnlocks.length === 1 &&
      asRecord(reportUnlocks[0]).unlockId === unlockId &&
      asRecord(reportUnlocks[0]).endedEarly === true &&
      asRecord(reportUnlocks[0]).initiatorParentId !== undefined,
  );
  const totals = asRecord(report.body.totals);
  check(
    "report totals fields",
    num(totals.guardedWatchSeconds) >= 120 &&
      totals.restCount === 1 &&
      totals.lockEvents === 1 &&
      totals.unlockCount === 1 &&
      asRecord(totals.quiz).gateTriggers !== undefined,
  );

  const unbind = await call("DELETE", `/api/family/devices/${deviceId}`, { token: parentToken });
  check(
    "unbind 200",
    unbind.status === 200 && unbind.body.ok === true && unbind.body.deviceId === deviceId,
  );
  const meAfterUnbind = await call("GET", "/api/me", { token: parentToken });
  check(
    "device list empty after unbind",
    asArray(asRecord(meAfterUnbind.body.family).devices).length === 0,
  );
  const tvAfterUnbind = await call("GET", "/api/tv/config", { token: deviceToken, idem: false });
  check(
    "unbound TV config 401 DEVICE_UNBOUND",
    tvAfterUnbind.status === 401 && errorOf(tvAfterUnbind).code === "DEVICE_UNBOUND",
    tvAfterUnbind.status,
  );

  const logout = await call("POST", "/api/auth/logout", {
    token: parentToken,
    body: {},
    idem: false,
  });
  check("logout 204", logout.status === 204, logout.status);
  const meAfterLogout = await call("GET", "/api/me", { token: parentToken });
  check(
    "me after logout 401 UNAUTHORIZED",
    meAfterLogout.status === 401 && errorOf(meAfterLogout).code === "UNAUTHORIZED",
    meAfterLogout.status,
  );

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
