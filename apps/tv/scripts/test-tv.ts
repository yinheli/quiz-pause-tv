#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { adbBinary, broadcast, loadLocalEnv, resolveSerial, runAdb, sleep } from "./debug-tv";

const SCRIPT_DIR = import.meta.dir;
const TV_DIR = join(SCRIPT_DIR, "..");
const REPO_ROOT = join(TV_DIR, "..", "..");
const ASSETS_DIR = join(TV_DIR, "app", "src", "main", "assets");
const DATA_DIR = join(REPO_ROOT, ".data");
const RUNS_DIR = join(DATA_DIR, "tv-test-runs");

interface RuleParams {
  D: number;
  S: number;
  B: number;
  H: number;
  R: number;
  T: number;
}

interface TodaySummary {
  day: string;
  watchedSeconds: number;
  parentSeconds: number;
  gateTriggers: number;
  attempts: number;
  correctAnswers: number;
  lockEvents: number;
}

interface UnlockDto {
  id: string;
  minutes: number;
  endsAt: string;
}

interface ForceLockDto {
  revision: number;
  active: boolean;
  lockId: string | null;
  startedAt: string | null;
}

interface DeviceSummary {
  id: string;
  name: string;
  online: boolean;
  guarded: boolean;
  appliedEpoch: number | null;
  strictLockEnabled: boolean;
  forceLock: ForceLockDto;
  today: TodaySummary | null;
  activeUnlock: UnlockDto | null;
}

interface FamilyDto {
  id: string;
  ageTier: string;
  mode: string;
  rules: RuleParams;
  epoch: number;
  devices: DeviceSummary[];
}

interface LoginResponse {
  token: string;
  family: FamilyDto | null;
}

interface ClaimResponse {
  device: DeviceSummary;
}

interface UnlockResponse {
  unlock: UnlockDto;
}

interface DeviceLockResponse {
  device: DeviceSummary;
  forceLock?: ForceLockDto;
  serverTime: string;
}

interface QuestionAsset {
  id: string;
  tier: string;
  level: string;
  options: Array<{ label: string; correct?: boolean }>;
}

interface TvState {
  bound: boolean;
  online: boolean;
  mode: string;
  watchedMin: number;
  allowedMin: number;
  remainingMin: number;
  continuousMin: number;
  parentMin: number;
  k: number;
  locked: boolean;
  lockReason: string | null;
  gateOpen: boolean;
  gateSuspended: boolean;
  restActive: boolean;
  restEndsAt: number | null;
  rules: RuleParams;
  wrongStreak: number;
  bypassActive: boolean;
  bypassEndsAt: number | null;
  inVideo: boolean;
  foreground: string | null;
  questionId: string | null;
  overlayKind: string;
  overlayError: string | null;
  queueUsage: number;
  queueEvents: number;
  lastTriggerEvent: string;
  lastTriggerSource: string;
  lastTriggerReason: string;
  debugOffline: boolean;
  strictLockEnabled: boolean;
  forceLockActive: boolean;
  forceLockRevision: number;
}

interface TestContext {
  serial: string;
  apiBaseUrl: string;
  devUserId: string;
  parentToken: string;
  familyId: string;
  deviceId: string;
}

interface CliOptions {
  command: string;
  args: string[];
  serial?: string;
  timeoutSec?: number;
}

const TEST_USER_DEFAULT = "tv-test-parent";
const VIDEO_PACKAGE_DEFAULT = "com.android.tv.settings";
const questions: QuestionAsset[] = JSON.parse(
  readFileSync(join(ASSETS_DIR, "questions.json"), "utf8"),
) as QuestionAsset[];

export function usage(): string {
  return [
    "End-to-end TV test harness for a debug build (com.quizpause.tv).",
    "",
    "Usage:",
    "  moon run tv:test -- <command> [options]",
    "",
    "Commands:",
    "  setup                Reset the TV app, bind it to the local test family and save context",
    "  full                 Reset + bind, then run the accelerated full flow with assertions",
    "  real-smoke           Wait for a real timer_tick gate while a real video app is playing",
    "  status               Print TV engine state and saved test context",
    "  unlock [minutes]     Parent creates a temporary unlock (default 30)",
    "  end-unlock [id]      Parent ends the active temporary unlock",
    "  mode <mode>          Parent switches mode (challenge|gentle)",
    "  tier <tier>          Parent switches age tier (3-5|6-8|9-10)",
    "  strict-lock <on|off> Toggle full-screen lock at hard cap",
    "  force-lock           Immediately lock the TV until released",
    "  release-lock         Release the immediate lock",
    "  help                 Show this help",
    "",
    "Options:",
    "  -s, --serial <id>    ADB serial (default from TV_SERIAL in apps/tv/.env.local)",
    "  --timeout <seconds>  Timeout for real-smoke (default 90)",
    "",
    "Local env (apps/tv/.env.local, gitignored):",
    "  TV_SERIAL                Default ADB device serial",
    "  QUIZPAUSE_API_BASE_URL   Local API base URL",
    "  TV_TEST_DEV_USER_ID      Test parent dev user id (default tv-test-parent)",
    "  TV_TEST_VIDEO_PACKAGE    Package used for simulated foreground",
  ].join("\n");
}

export function parseCli(argv: string[]): CliOptions {
  let serial: string | undefined;
  let timeoutSec: number | undefined;
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined) continue;
    if (arg === "--") continue;
    if (arg === "-h" || arg === "--help") {
      positional.unshift("help");
      continue;
    }
    if (arg === "-s" || arg === "--serial") {
      serial = argv[index + 1];
      if (serial === undefined) throw new Error(`Missing value for ${arg}`);
      index += 1;
      continue;
    }
    if (arg.startsWith("--serial=")) {
      serial = arg.slice("--serial=".length);
      continue;
    }
    if (arg === "--timeout") {
      const raw = argv[index + 1];
      if (raw === undefined) throw new Error("Missing value for --timeout");
      timeoutSec = Number(raw);
      index += 1;
      continue;
    }
    if (arg.startsWith("--timeout=")) {
      timeoutSec = Number(arg.slice("--timeout=".length));
      continue;
    }
    if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}\n\n${usage()}`);
    positional.push(arg);
  }
  return {
    command: positional[0] ?? "help",
    args: positional.slice(1),
    serial,
    timeoutSec,
  };
}

function apiBaseUrl(): string {
  return (process.env.QUIZPAUSE_API_BASE_URL?.trim() || "http://127.0.0.1:8789").replace(
    /\/+$/u,
    "",
  );
}

function contextPath(serial: string): string {
  const safe = serial.replace(/[^A-Za-z0-9]+/gu, "_");
  return join(DATA_DIR, `tv-test-state-${safe}.json`);
}

function loadContext(serial: string): TestContext | null {
  const path = contextPath(serial);
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf8")) as TestContext;
}

function saveContext(context: TestContext): void {
  const path = contextPath(context.serial);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(context, null, 2)}\n`);
}

async function api<T>(
  baseUrl: string,
  token: string | null,
  method: string,
  path: string,
  body?: unknown,
  idempotent = true,
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (idempotent && method !== "GET") headers["Idempotency-Key"] = crypto.randomUUID();
  if (body !== undefined) headers["Content-Type"] = "application/json; charset=utf-8";
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const parsed = text.length > 0 ? (JSON.parse(text) as unknown) : null;
  if (!response.ok) {
    const error = (parsed as { error?: { code?: string; message?: string } } | null)?.error;
    throw new Error(
      `${method} ${path} failed: ${response.status} ${error?.code ?? ""} ${error?.message ?? text}`,
    );
  }
  return parsed as T;
}

function clearLog(serial: string): void {
  runAdb(serial, ["logcat", "-c"]);
}

function readAppLog(serial: string): string {
  return runAdb(serial, ["logcat", "-d", "-s", "QuizPause:I"]);
}

async function waitLog(
  serial: string,
  pattern: RegExp,
  timeoutMs: number,
  label: string,
): Promise<RegExpExecArray> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const output = readAppLog(serial);
    const match = pattern.exec(output);
    if (match) return match;
    await sleep(250);
  }
  const tail = readAppLog(serial).split(/\r?\n/u).slice(-30).join("\n");
  throw new Error(`Timed out waiting for ${label}\n${tail}`);
}

async function dumpState(serial: string): Promise<TvState> {
  clearLog(serial);
  broadcast(serial, "DUMP");
  const match = await waitLog(serial, /STATE_JSON (\{.*\})/u, 5000, "state dump");
  return JSON.parse(match[1] ?? "{}") as TvState;
}

async function waitState(
  serial: string,
  predicate: (state: TvState) => boolean,
  label: string,
  timeoutMs = 10000,
): Promise<TvState> {
  const start = Date.now();
  let last: TvState | null = null;
  while (Date.now() - start < timeoutMs) {
    last = await dumpState(serial);
    if (predicate(last)) return last;
    await sleep(300);
  }
  throw new Error(`Timed out waiting for TV state: ${label}\n${JSON.stringify(last, null, 2)}`);
}

async function getFamily(context: TestContext): Promise<FamilyDto> {
  return api<FamilyDto>(
    context.apiBaseUrl,
    context.parentToken,
    "GET",
    "/api/family",
    undefined,
    false,
  );
}

async function waitDevice(
  context: TestContext,
  predicate: (device: DeviceSummary) => boolean,
  label: string,
  timeoutMs = 15000,
): Promise<DeviceSummary> {
  const start = Date.now();
  let last: DeviceSummary | null = null;
  while (Date.now() - start < timeoutMs) {
    const family = await getFamily(context);
    const device = family.devices.find((item) => item.id === context.deviceId) ?? null;
    last = device;
    if (device && predicate(device)) return device;
    await sleep(400);
  }
  throw new Error(`Timed out waiting for parent API: ${label}\n${JSON.stringify(last, null, 2)}`);
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

async function pressKeys(serial: string, keys: string[]): Promise<void> {
  await sleep(220);
  for (const key of keys) {
    runAdb(serial, ["shell", "input", "keyevent", key]);
    await sleep(160);
  }
}

function questionById(id: string): QuestionAsset {
  const question = questions.find((item) => item.id === id);
  if (!question) throw new Error(`Question not found in asset bank: ${id}`);
  return question;
}

function optionKeySequence(targetIndex: number, optionCount: number): string[] {
  const keys: string[] = [];
  if (optionCount === 4) {
    if (targetIndex === 1) keys.push("KEYCODE_DPAD_RIGHT");
    else if (targetIndex === 2) keys.push("KEYCODE_DPAD_DOWN");
    else if (targetIndex === 3) keys.push("KEYCODE_DPAD_DOWN", "KEYCODE_DPAD_RIGHT");
  } else {
    for (let index = 0; index < targetIndex; index += 1) keys.push("KEYCODE_DPAD_RIGHT");
  }
  keys.push("KEYCODE_DPAD_CENTER");
  return keys;
}

async function waitQuestion(
  serial: string,
  timeoutMs = 15000,
): Promise<{ id: string; tier: string; level: string; online: boolean }> {
  const match = await waitLog(
    serial,
    /question shown id=([a-z0-9-]+) tier=([0-9-]+) level=([a-z]+) online=(true|false)/u,
    timeoutMs,
    "question shown",
  );
  return {
    id: match[1] ?? "",
    tier: match[2] ?? "",
    level: match[3] ?? "",
    online: match[4] === "true",
  };
}

async function answerByUi(
  serial: string,
  questionId: string,
  correct: boolean,
): Promise<RegExpExecArray> {
  const question = questionById(questionId);
  const correctIndex = question.options.findIndex((option) => option.correct === true);
  if (correctIndex < 0) throw new Error(`Question has no correct option: ${questionId}`);
  const target = correct ? correctIndex : (correctIndex + 1) % question.options.length;
  clearLog(serial);
  await pressKeys(serial, optionKeySequence(target, question.options.length));
  return waitLog(
    serial,
    correct
      ? new RegExp(`answer correct (?:online|local) id=${questionId} gain=`, "u")
      : new RegExp(`answer wrong (?:online|local) id=${questionId} streak=(\\d+)`, "u"),
    10000,
    correct ? "answer correct" : "answer wrong",
  );
}

function screenshot(serial: string, runDir: string, name: string): void {
  const result = spawnSync(adbBinary(), ["-s", serial, "exec-out", "screencap", "-p"], {
    maxBuffer: 30 * 1024 * 1024,
  });
  if (result.status !== 0) return;
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(runDir, name), result.stdout);
}

async function setup(serial: string, baseUrl: string): Promise<TestContext> {
  console.log("\n▶ 重置 TV 并绑定独立测试家庭");
  const devUserId = process.env.TV_TEST_DEV_USER_ID?.trim() || TEST_USER_DEFAULT;
  const login = await api<LoginResponse>(
    baseUrl,
    null,
    "POST",
    "/api/auth/dev-login",
    { devUserId, displayName: "TV 测试家长" },
    false,
  );
  const token = login.token;
  if (!login.family) {
    await api(baseUrl, token, "POST", "/api/family", {
      childNickname: "测试宝宝",
      ageTier: "3-5",
    });
  }
  const context: TestContext = {
    serial,
    apiBaseUrl: baseUrl,
    devUserId,
    parentToken: token,
    familyId: "",
    deviceId: "",
  };
  let family = await getFamily(context);
  context.familyId = family.id;
  for (const device of family.devices ?? []) {
    await api(baseUrl, token, "DELETE", `/api/family/devices/${device.id}`);
  }
  if (family.ageTier !== "3-5") {
    await api(baseUrl, token, "PUT", "/api/family", { ageTier: "3-5" });
  }
  if (family.mode !== "challenge") {
    await api(baseUrl, token, "PUT", "/api/family/rules", { mode: "challenge" });
  }
  runAdb(serial, ["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
  runAdb(serial, ["shell", "am", "force-stop", "com.quizpause.tv"]);
  runAdb(serial, ["shell", "pm", "clear", "com.quizpause.tv"]);
  for (const op of ["SYSTEM_ALERT_WINDOW", "GET_USAGE_STATS"]) {
    runAdb(serial, ["shell", "appops", "set", "com.quizpause.tv", op, "allow"]);
  }
  clearLog(serial);
  runAdb(serial, ["shell", "am", "start", "-n", "com.quizpause.tv/.MainActivity"]);
  const ticketMatch = await waitLog(
    serial,
    /binding ticket created id=(\S+) pairCode=(\d{6})/u,
    25000,
    "binding ticket created",
  );
  const ticketId = ticketMatch[1];
  if (!ticketId) throw new Error("Missing binding ticket id");
  const claim = await api<ClaimResponse>(baseUrl, token, "POST", "/api/binding/claim", {
    ticketId,
  });
  context.deviceId = claim.device.id;
  saveContext(context);
  await waitLog(serial, /screen home/u, 25000, "TV home after binding");
  family = await getFamily(context);
  if (family.mode !== "challenge") {
    await api(baseUrl, token, "PUT", "/api/family/rules", { mode: "challenge" });
  }
  await waitDevice(context, (device) => device.online, "TV online on server");
  const state = await waitState(serial, (item) => item.bound && item.rules.S > 0, "bound state");
  console.log(
    `  ✓ 已绑定设备 ${context.deviceId}；TV 当前 S=${state.rules.S} R=${state.rules.R} H=${state.rules.H}`,
  );
  return context;
}

async function parentUnlock(context: TestContext, minutes: number): Promise<UnlockDto> {
  await waitDevice(context, (device) => device.online, "TV online before unlock");
  const response = await api<UnlockResponse>(
    context.apiBaseUrl,
    context.parentToken,
    "POST",
    `/api/family/devices/${context.deviceId}/unlocks`,
    { minutes },
  );
  return response.unlock;
}

async function parentEndUnlock(context: TestContext, unlockId: string): Promise<void> {
  await api(
    context.apiBaseUrl,
    context.parentToken,
    "POST",
    `/api/family/devices/${context.deviceId}/unlocks/${unlockId}/end`,
    {},
  );
}

async function updateRules(context: TestContext, body: Record<string, unknown>): Promise<void> {
  await api(context.apiBaseUrl, context.parentToken, "PUT", "/api/family/rules", body);
}

async function updateFamily(context: TestContext, body: Record<string, unknown>): Promise<void> {
  await api(context.apiBaseUrl, context.parentToken, "PUT", "/api/family", body);
}

async function setStrictLock(context: TestContext, enabled: boolean): Promise<DeviceLockResponse> {
  return api<DeviceLockResponse>(
    context.apiBaseUrl,
    context.parentToken,
    "PUT",
    `/api/family/devices/${context.deviceId}/strict-lock`,
    { enabled },
  );
}

async function forceLock(context: TestContext): Promise<DeviceLockResponse> {
  await waitDevice(context, (device) => device.online, "TV online before force lock");
  return api<DeviceLockResponse>(
    context.apiBaseUrl,
    context.parentToken,
    "POST",
    `/api/family/devices/${context.deviceId}/force-lock`,
    {},
  );
}

async function releaseForceLock(context: TestContext): Promise<DeviceLockResponse> {
  return api<DeviceLockResponse>(
    context.apiBaseUrl,
    context.parentToken,
    "DELETE",
    `/api/family/devices/${context.deviceId}/force-lock`,
    {},
  );
}

async function scenarioFull(context: TestContext): Promise<void> {
  const serial = context.serial;
  const videoPackage = process.env.TV_TEST_VIDEO_PACKAGE?.trim() || VIDEO_PACKAGE_DEFAULT;
  const runDir = join(RUNS_DIR, `full-${Date.now()}`);
  const initial = await dumpState(serial);
  assert(initial.bound, "TV should be bound before full flow");
  assert(initial.rules.S > 0 && initial.rules.R > 0, "TV should report rule params");
  const sMinutes = initial.rules.S;
  const rMinutes = initial.rules.R;
  const tMinutes = initial.rules.T;
  const hardCap = initial.rules.H;
  console.log(
    `\n▶ 全流程加速测试（TV 规则覆盖：S=${sMinutes} R=${rMinutes} T=${tMinutes} H=${hardCap}）`,
  );

  console.log("1) 模拟受管视频前台并触发 1 次答题门禁");
  broadcast(serial, "SIMULATE", ["--es", "pkg", videoPackage]);
  await waitState(
    serial,
    (state) => state.inVideo && state.foreground === videoPackage,
    "simulated video",
  );
  clearLog(serial);
  broadcast(serial, "ADVANCE", ["--es", "minutes", String(sMinutes)]);
  const gateTrigger = await waitLog(
    serial,
    /TRIGGER event=gate_open reason=(\S+) source=(\S+) watchedMin=([\d.]+) continuousMin=([\d.]+) S=(\d+)/u,
    15000,
    "gate_open trigger",
  );
  assert(
    gateTrigger[2] === "debug_advance",
    "gate trigger should come from TV engine debug advance",
  );
  const q1 = await waitQuestion(serial);
  assert(q1.tier === "3-5", "first question should use age tier 3-5");
  await waitState(
    serial,
    (state) => state.overlayKind === "QUESTION" && state.gateOpen && state.questionId === q1.id,
    "question overlay shown",
  );
  screenshot(serial, runDir, "01-question.png");
  await waitDevice(context, (device) => (device.today?.gateTriggers ?? 0) >= 1, "gate_open synced");
  console.log(`  ✓ TV 引擎事件触发 gate_open（source=${gateTrigger[2]}），服务端已收到`);

  console.log("2) 遥控器操作：连续答错 2 次降难度，再答对");
  let current = q1;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const wrong = await answerByUi(serial, current.id, false);
    assert(wrong[1] === String(attempt), `wrong streak should be ${attempt}`);
    await waitLog(serial, /overlay shown kind=WRONG/u, 8000, "wrong feedback shown");
    clearLog(serial);
    await pressKeys(serial, ["KEYCODE_DPAD_CENTER"]);
    current = await waitQuestion(serial);
    if (attempt === 2) {
      assert(current.level === "easy", "after two wrong answers next question should be easy");
    }
  }
  screenshot(serial, runDir, "02-easy-question.png");
  await answerByUi(serial, current.id, true);
  await waitLog(serial, /overlay shown kind=CORRECT/u, 8000, "correct feedback shown");
  await waitLog(serial, /quiz dismissed after correct answer/u, 10000, "quiz dismissed");
  const afterCorrect = await waitState(
    serial,
    (state) => state.overlayKind === "NONE" && state.k >= 1,
    "correct reward applied",
  );
  assert(afterCorrect.locked === false, "correct answer should keep device unlocked");
  console.log("  ✓ 答错降难度、答对奖励与遮罩关闭均走 TV 引擎路径");

  console.log("3) 先休息一下 → 重新进入视频恢复待答题");
  clearLog(serial);
  broadcast(serial, "ADVANCE", ["--es", "minutes", String(sMinutes)]);
  await waitLog(serial, /TRIGGER event=gate_open .*source=debug_advance/u, 15000, "second gate");
  await waitQuestion(serial);
  clearLog(serial);
  await pressKeys(serial, ["KEYCODE_DPAD_DOWN", "KEYCODE_DPAD_CENTER"]);
  await waitLog(serial, /rest confirm shown/u, 10000, "rest confirm");
  await waitLog(serial, /overlay shown kind=REST_CONFIRM/u, 8000, "rest confirm overlay");
  clearLog(serial);
  await pressKeys(serial, ["KEYCODE_DPAD_RIGHT", "KEYCODE_DPAD_CENTER"]);
  await waitLog(serial, /child chose rest; gate suspended/u, 10000, "child chose rest");
  await waitState(serial, (state) => state.gateSuspended, "gate suspended");
  broadcast(serial, "SIMULATE");
  await sleep(400);
  clearLog(serial);
  broadcast(serial, "SIMULATE", ["--es", "pkg", videoPackage]);
  const restored = await waitQuestion(serial);
  await answerByUi(serial, restored.id, true);
  await waitLog(serial, /overlay shown kind=CORRECT/u, 8000, "resumed correct overlay");
  await waitLog(serial, /quiz dismissed after correct answer/u, 10000, "resumed correct dismissed");
  console.log("  ✓ 休息挂起与重新进入视频恢复答题正常");

  console.log("4) 家长端临时解除：API 创建、延长授权期间计时、提前结束");
  clearLog(serial);
  const unlock = await parentUnlock(context, 30);
  await waitLog(serial, /bypass activated until=/u, 12000, "bypass activated");
  const bypassState = await waitState(serial, (state) => state.bypassActive, "bypass active state");
  const beforeParent = await dumpState(serial);
  clearLog(serial);
  broadcast(serial, "ADVANCE", ["--es", "minutes", "2"]);
  await waitLog(serial, /debugAdvance:/u, 5000, "bypass advance log");
  const afterParent = await waitState(
    serial,
    (state) => state.parentMin > beforeParent.parentMin,
    "parent auth minutes increased",
  );
  assert(
    afterParent.watchedMin <= bypassState.watchedMin + 0.1,
    "parent auth minutes must not count into child watched minutes",
  );
  clearLog(serial);
  await parentEndUnlock(context, unlock.id);
  await waitLog(serial, /bypass ended/u, 12000, "bypass ended");
  const ended = await waitState(serial, (state) => !state.bypassActive, "bypass inactive");
  assert(ended.locked === false, "ending bypass before hard cap should not lock");
  console.log("  ✓ 家长临时解除和独立计时已验证");

  console.log("5) 家长切换年龄档 → 下一题使用新年龄档");
  clearLog(serial);
  await updateFamily(context, { ageTier: "6-8" });
  await waitLog(serial, /config applied epoch=/u, 15000, "age tier config applied");
  screenshot(serial, runDir, "03-age-tier-6-8.png");
  clearLog(serial);
  broadcast(serial, "ADVANCE", ["--es", "minutes", String(sMinutes)]);
  await waitLog(serial, /TRIGGER event=gate_open .*source=debug_advance/u, 15000, "tier gate");
  const q68 = await waitQuestion(serial);
  assert(q68.tier === "6-8", "next question should use new age tier 6-8");
  await answerByUi(serial, q68.id, true);
  await waitLog(serial, /overlay shown kind=CORRECT/u, 8000, "tier correct overlay");
  await waitLog(serial, /quiz dismissed after correct answer/u, 10000, "tier correct dismissed");
  console.log("  ✓ 年龄档变更由家长 API 下发、TV 配置 epoch 应用");

  console.log("6) 立即锁定 / 解除，以及到点强制全屏锁定开关（SSE 即时下发）");
  clearLog(serial);
  const forceStarted = Date.now();
  await forceLock(context);
  await waitLog(serial, /force lock activated/u, 5000, "force lock activated");
  await waitLog(serial, /lock overlay shown reason=force_lock/u, 5000, "force lock overlay");
  const forceState = await waitState(
    serial,
    (state) => state.forceLockActive && state.overlayKind === "LOCK",
    "force lock state",
  );
  assert(forceState.locked === false, "immediate lock should not change rule lock state");
  assert(Date.now() - forceStarted < 3000, "force lock should reach TV quickly via SSE");
  screenshot(serial, runDir, "04-force-lock.png");
  clearLog(serial);
  const releaseStarted = Date.now();
  await releaseForceLock(context);
  await waitLog(serial, /force lock ended/u, 5000, "force lock ended");
  await waitState(
    serial,
    (state) => !state.forceLockActive && state.overlayKind === "NONE",
    "force lock released",
  );
  assert(Date.now() - releaseStarted < 3000, "force unlock should reach TV quickly via SSE");

  clearLog(serial);
  const strictStarted = Date.now();
  await setStrictLock(context, true);
  await waitLog(serial, /config applied epoch=/u, 5000, "strict lock config applied");
  const strictState = await waitState(
    serial,
    (state) => state.strictLockEnabled,
    "strict lock enabled state",
  );
  assert(Date.now() - strictStarted < 3000, "strict lock toggle should reach TV quickly via SSE");
  console.log(
    `  ✓ 立即锁定/解除与强制锁屏开关即时生效（force=${Date.now() - forceStarted}ms，strict=${Date.now() - strictStarted}ms，strict=${strictState.strictLockEnabled}）`,
  );

  console.log("7) 离线模拟：本地弹题/作答入队，恢复网络后补报");
  clearLog(serial);
  broadcast(serial, "OFFLINE", ["--ez", "on", "true"]);
  await waitLog(serial, /debug offline on/u, 5000, "offline on");
  await waitState(serial, (state) => state.debugOffline && !state.online, "offline state");
  const beforeOffline = await waitDevice(
    context,
    (device) => device.today !== null,
    "device today before offline",
  );
  const beforeGateCount = beforeOffline.today?.gateTriggers ?? 0;
  const beforeCorrectCount = beforeOffline.today?.correctAnswers ?? 0;
  clearLog(serial);
  broadcast(serial, "ADVANCE", ["--es", "minutes", String(sMinutes)]);
  await waitLog(serial, /TRIGGER event=gate_open .*source=debug_advance/u, 12000, "offline gate");
  const offlineQuestion = await waitQuestion(serial);
  assert(offlineQuestion.online === false, "offline question should come from local bank");
  await answerByUi(serial, offlineQuestion.id, true);
  await waitLog(serial, /overlay shown kind=CORRECT/u, 8000, "offline correct");
  await waitLog(serial, /quiz dismissed after correct answer/u, 10000, "offline dismissed");
  const queued = await waitState(
    serial,
    (state) => !state.online && state.queueEvents > 0,
    "offline events queued",
  );
  assert(queued.queueEvents > 0, "offline events should be queued");
  clearLog(serial);
  broadcast(serial, "OFFLINE", ["--ez", "on", "false"]);
  await waitLog(serial, /debug offline off/u, 5000, "offline off");
  await waitLog(serial, /sync ok/u, 15000, "sync after offline");
  await waitState(
    serial,
    (state) => state.online && state.queueEvents === 0 && state.queueUsage === 0,
    "offline queues flushed",
  );
  await waitDevice(
    context,
    (device) =>
      (device.today?.gateTriggers ?? 0) > beforeGateCount &&
      (device.today?.correctAnswers ?? 0) > beforeCorrectCount,
    "offline events accepted by server",
  );
  console.log("  ✓ 离线队列与联网补报已被服务端接受");

  console.log("8) 温馨提醒模式：休息倒计时、自动恢复、硬上限锁定、家长解除与到期重锁");
  clearLog(serial);
  await updateRules(context, { mode: "gentle" });
  await waitLog(serial, /config applied epoch=.*mode=gentle/u, 15000, "gentle config applied");
  const gentleState = await waitState(
    serial,
    (state) => state.mode === "gentle" && state.rules.R === rMinutes,
    "gentle mode state",
  );
  clearLog(serial);
  broadcast(serial, "ADVANCE", ["--es", "minutes", String(rMinutes)]);
  await waitLog(
    serial,
    /TRIGGER event=rest_start reason=interval source=debug_advance/u,
    15000,
    "rest_start trigger",
  );
  await waitLog(serial, /overlay shown kind=REST_COUNTDOWN/u, 10000, "rest overlay");
  await waitState(serial, (state) => state.restActive, "rest active state");
  screenshot(serial, runDir, "04-gentle-rest.png");
  clearLog(serial);
  broadcast(serial, "ADVANCE", ["--es", "minutes", String(gentleState.rules.T)]);
  await waitLog(serial, /overlay removed/u, 12000, "rest overlay removed");
  await waitState(serial, (state) => !state.restActive, "rest ended state");

  let lockedByHardcap = false;
  for (let round = 0; round < 40 && !lockedByHardcap; round += 1) {
    const currentState = await waitState(
      serial,
      (state) => state.mode === "gentle",
      "gentle state",
    );
    if (currentState.locked) {
      lockedByHardcap = true;
      break;
    }
    const remaining = Math.max(0.1, hardCap - currentState.watchedMin);
    const step = Math.min(rMinutes, remaining);
    clearLog(serial);
    broadcast(serial, "ADVANCE", ["--es", "minutes", String(step)]);
    const trigger = await waitLog(
      serial,
      /TRIGGER event=(rest_start|lock) reason=(interval|hardcap) source=debug_advance/u,
      15000,
      "gentle watch trigger",
    );
    if (trigger[1] === "lock") {
      await waitLog(serial, /lock overlay shown reason=hardcap/u, 10000, "lock overlay");
      await waitState(
        serial,
        (state) => state.locked && state.lockReason === "hardcap" && state.overlayKind === "LOCK",
        "locked state",
      );
      lockedByHardcap = true;
      break;
    }
    await waitLog(serial, /overlay shown kind=REST_COUNTDOWN/u, 12000, "rest overlay loop");
    clearLog(serial);
    broadcast(serial, "ADVANCE", ["--es", "minutes", String(gentleState.rules.T)]);
    await waitLog(serial, /overlay removed/u, 12000, "rest overlay removed loop");
  }
  assert(lockedByHardcap, "expected gentle mode to reach hard cap lock");
  screenshot(serial, runDir, "05-lock.png");

  clearLog(serial);
  const lockUnlock = await parentUnlock(context, 60);
  await waitLog(serial, /bypass activated until=/u, 12000, "lock bypass activated");
  const lockBypassState = await waitState(
    serial,
    (state) => state.bypassActive && !state.locked,
    "bypass clears lock",
  );
  clearLog(serial);
  broadcast(serial, "ADVANCE", ["--es", "minutes", "5"]);
  await waitLog(serial, /debugAdvance:/u, 5000, "bypass advance");
  await waitState(
    serial,
    (state) => state.parentMin >= lockBypassState.parentMin + 4.9,
    "parent minutes tracked",
  );
  clearLog(serial);
  await parentEndUnlock(context, lockUnlock.id);
  await waitLog(serial, /bypass ended locked=true reason=bypass/u, 12000, "bypass expiry lock");
  await waitLog(serial, /lock overlay shown reason=bypass/u, 10000, "bypass lock overlay");
  const finalState = await waitState(
    serial,
    (state) => state.locked && state.lockReason === "bypass" && state.overlayKind === "LOCK",
    "bypass expiry lock state",
  );
  screenshot(serial, runDir, "06-lock-bypass.png");
  await waitDevice(context, (device) => (device.today?.lockEvents ?? 0) >= 1, "lock event synced");
  console.log(`  ✓ 锁定状态：locked=${finalState.locked} reason=${finalState.lockReason}`);

  clearLog(serial);
  broadcast(serial, "SIMULATE");
  await waitState(
    serial,
    (state) => !state.inVideo && state.locked && state.overlayKind === "LOCK",
    "strict fullscreen lock persists outside video",
  );
  screenshot(serial, runDir, "07-strict-fullscreen-lock.png");
  clearLog(serial);
  await setStrictLock(context, false);
  await waitLog(serial, /config applied epoch=/u, 5000, "strict lock off applied");
  await waitState(
    serial,
    (state) =>
      !state.strictLockEnabled && !state.inVideo && state.locked && state.overlayKind === "NONE",
    "strict lock off hides overlay outside video",
  );
  console.log("  ✓ 强制锁屏开启时离开视频仍全屏锁定；关闭后恢复仅在受管视频内锁屏");

  clearLog(serial);
  await forceLock(context);
  await waitLog(serial, /force lock activated/u, 5000, "outside-video force lock");
  await waitLog(
    serial,
    /lock overlay shown reason=force_lock/u,
    5000,
    "outside-video lock overlay",
  );
  await waitState(
    serial,
    (state) => !state.inVideo && state.forceLockActive && state.overlayKind === "LOCK",
    "force lock works outside video",
  );
  screenshot(serial, runDir, "08-force-lock-outside-video.png");
  clearLog(serial);
  await releaseForceLock(context);
  await waitLog(serial, /force lock ended/u, 5000, "outside-video force unlock");
  await waitState(
    serial,
    (state) => !state.forceLockActive && !state.inVideo && state.overlayKind === "NONE",
    "force unlock outside video",
  );
  console.log("  ✓ 立即锁定在非视频前台同样生效并可按原规则解除");
  console.log(`\nFULL FLOW PASSED\nScreenshots: ${runDir}`);
}

async function scenarioRealSmoke(serial: string, timeoutSec: number): Promise<void> {
  const startedAt = Date.now();
  const state = await dumpState(serial);
  assert(state.bound, "TV must be bound before real-smoke");
  assert(state.overlayKind === "NONE", "real-smoke requires no active overlay before start");
  assert(!state.gateOpen, "real-smoke requires the quiz gate to be closed before start");
  if (!state.inVideo) {
    throw new Error(
      "当前受管视频不在前台。请先在电视上打开真实的受管视频 App 并播放，再运行 real-smoke。",
    );
  }
  console.log(
    `\n▶ 真实计时冒烟：不模拟前台、不快进、不注入按键（前台 ${state.foreground}，S=${state.rules.S} 分钟，最长等待 ${timeoutSec}s）`,
  );
  clearLog(serial);
  const waited = Date.now();
  const trigger = await waitLog(
    serial,
    /TRIGGER event=gate_open reason=(\S+) source=(\S+) watchedMin=([\d.]+) continuousMin=([\d.]+) S=(\d+)/u,
    timeoutSec * 1000,
    "real timer gate_open",
  );
  assert(trigger[2] === "timer_tick", `expected timer_tick source, got ${trigger[2]}`);
  const logs = readAppLog(serial);
  assert(!logs.includes("debug_advance"), "real-smoke log must not contain debug_advance");
  const question = await waitLog(
    serial,
    /question shown id=([a-z0-9-]+) tier=([0-9-]+) level=([a-z]+) online=(true|false)/u,
    10000,
    "real question shown",
  );
  const elapsed = ((Date.now() - waited) / 1000).toFixed(1);
  const runDir = join(RUNS_DIR, `real-smoke-${Date.now()}`);
  screenshot(serial, runDir, "real-smoke.png");
  console.log(
    `  ✓ 真实计时触发：source=${trigger[2]} watchedMin=${trigger[3]} continuousMin=${trigger[4]} S=${trigger[5]} question=${question[1]} 用时=${elapsed}s`,
  );
  console.log(`\nREAL SMOKE PASSED\nScreenshot: ${runDir}`);
  console.log(`(started ${new Date(startedAt).toISOString()})`);
}

async function printStatus(serial: string): Promise<void> {
  const context = loadContext(serial);
  if (context) {
    console.log(
      `context: device=${context.deviceId} family=${context.familyId} devUserId=${context.devUserId} api=${context.apiBaseUrl}`,
    );
  } else {
    console.log("context: (none; run `moon run tv:test -- setup`)");
  }
  const state = await dumpState(serial);
  console.log(JSON.stringify(state, null, 2));
}

async function main(): Promise<void> {
  loadLocalEnv();
  const options = parseCli(process.argv.slice(2));
  if (options.command === "help") {
    console.log(usage());
    return;
  }
  const serial = resolveSerial(options.serial);
  const baseUrl = apiBaseUrl();
  switch (options.command) {
    case "setup": {
      await setup(serial, baseUrl);
      break;
    }
    case "full": {
      const context = await setup(serial, baseUrl);
      await scenarioFull(context);
      break;
    }
    case "real-smoke": {
      const timeout = options.timeoutSec ?? 90;
      if (!Number.isFinite(timeout) || timeout <= 0) throw new Error("Invalid --timeout value");
      await scenarioRealSmoke(serial, timeout);
      break;
    }
    case "status": {
      await printStatus(serial);
      break;
    }
    case "unlock":
    case "end-unlock":
    case "mode":
    case "tier":
    case "strict-lock":
    case "force-lock":
    case "release-lock": {
      const context = loadContext(serial);
      if (!context) {
        throw new Error("No saved test context. Run `moon run tv:test -- setup` first.");
      }
      if (options.command === "unlock") {
        const minutes = Number(options.args[0] ?? "30");
        if (!Number.isFinite(minutes) || minutes <= 0) throw new Error("Invalid minutes");
        const unlock = await parentUnlock(context, minutes);
        console.log(
          `unlock created: ${unlock.id} minutes=${unlock.minutes} endsAt=${unlock.endsAt}`,
        );
      } else if (options.command === "end-unlock") {
        let unlockId: string | undefined = options.args[0];
        if (!unlockId) {
          const family = await getFamily(context);
          const device = family.devices.find((item) => item.id === context.deviceId);
          unlockId = device?.activeUnlock?.id;
        }
        if (!unlockId) throw new Error("No active unlock found");
        await parentEndUnlock(context, unlockId);
        console.log(`unlock ended: ${unlockId}`);
      } else if (options.command === "mode") {
        const mode = options.args[0];
        if (mode !== "challenge" && mode !== "gentle") {
          throw new Error("mode must be challenge or gentle");
        }
        await updateRules(context, { mode });
        console.log(`mode switched to ${mode}`);
      } else if (options.command === "strict-lock") {
        const raw = options.args[0];
        if (raw !== "on" && raw !== "off") throw new Error("strict-lock requires on or off");
        const response = await setStrictLock(context, raw === "on");
        console.log(`strict lock ${raw}; device=${response.device.id}`);
      } else if (options.command === "force-lock") {
        const response = await forceLock(context);
        console.log(`force lock active=${response.forceLock?.active}`);
      } else if (options.command === "release-lock") {
        const response = await releaseForceLock(context);
        console.log(`force lock active=${response.forceLock?.active}`);
      } else {
        const tier = options.args[0];
        if (tier !== "3-5" && tier !== "6-8" && tier !== "9-10") {
          throw new Error("tier must be 3-5, 6-8 or 9-10");
        }
        await updateFamily(context, { ageTier: tier });
        console.log(`age tier switched to ${tier}`);
      }
      break;
    }
    default:
      throw new Error(`Unknown command: ${options.command}\n\n${usage()}`);
  }
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
