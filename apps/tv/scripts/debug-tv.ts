#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const PACKAGE = "com.quizpause.tv";
const RECEIVER = `${PACKAGE}/.DebugReceiver`;
const ACTION_PREFIX = "com.quizpause.tv.DEBUG_";
const DEFAULT_PACKAGE = "com.android.tv.settings";
const PROJECT_ROOT = join(import.meta.dir, "..");
const REPO_ROOT = join(PROJECT_ROOT, "..", "..");
const KEY_ALIASES: Record<string, string> = {
  ok: "DPAD_CENTER",
  up: "DPAD_UP",
  down: "DPAD_DOWN",
  left: "DPAD_LEFT",
  right: "DPAD_RIGHT",
  back: "BACK",
  home: "HOME",
};

export function usage(): string {
  return [
    "TV debug helper for the installed debug build (com.quizpause.tv).",
    "",
    "Usage:",
    "  moon run tv:debug -- <command> [options]",
    "",
    "Commands:",
    "  quiz [minutes]       Simulate a managed video, then advance minutes (default 10) to open the quiz",
    "  simulate [pkg]       Simulate a managed video in foreground (default com.android.tv.settings)",
    "  stop-sim             Stop the simulated foreground",
    "  advance [minutes]    Advance watched minutes (default 10)",
    "  correct              Answer the current question correctly",
    "  wrong                Answer the current question incorrectly",
    "  dump                 Print the current engine state JSON from the TV",
    "  offline <on|off>     Simulate TV network offline/online",
    "  key <key>            Send a remote key (DPAD_CENTER/ok, up, down, left, right, back, home, or any KEYCODE_*)",
    "  launch               Open the QuizPause TV activity",
    "  help                 Show this help",
    "",
    "Options:",
    "  -s, --serial <id>    ADB device serial (default: TV_SERIAL/ANDROID_SERIAL, or the only physical device)",
    "  -p, --pkg <pkg>      Foreground package used by simulate/quiz",
    "",
    "Local env (apps/tv/.env.local is gitignored):",
    "  TV_SERIAL                Default ADB device serial",
    "  QUIZPAUSE_API_BASE_URL   API base URL used by debug builds",
    "",
    "Examples:",
    "  moon run tv:debug -- quiz",
    "  moon run tv:debug -- advance 10",
    "  moon run tv:debug -- correct",
    "  moon run tv:debug -- dump",
    "  moon run tv:debug -- key down",
  ].join("\n");
}

interface ParsedArgs {
  command: string;
  args: string[];
  serial?: string;
  pkg?: string;
  help: boolean;
}

export function parseArgs(argv: string[]): ParsedArgs {
  let serial: string | undefined;
  let pkg: string | undefined;
  let help = false;
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined) continue;
    if (arg === "--") continue;
    if (arg === "-h" || arg === "--help") {
      help = true;
      continue;
    }
    if (arg === "-s" || arg === "--serial") {
      serial = argv[index + 1];
      if (serial === undefined) throw new Error(`Missing value for ${arg}\n\n${usage()}`);
      index += 1;
      continue;
    }
    if (arg.startsWith("--serial=")) {
      serial = arg.slice("--serial=".length);
      continue;
    }
    if (arg === "-p" || arg === "--pkg") {
      pkg = argv[index + 1];
      if (pkg === undefined) throw new Error(`Missing value for ${arg}\n\n${usage()}`);
      index += 1;
      continue;
    }
    if (arg.startsWith("--pkg=")) {
      pkg = arg.slice("--pkg=".length);
      continue;
    }
    if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}\n\n${usage()}`);
    positional.push(arg);
  }
  const command = positional[0] ?? "help";
  return { command, args: positional.slice(1), serial, pkg, help: help || command === "help" };
}

export function parseEnv(content: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of content.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    const normalized = trimmed.startsWith("export ")
      ? trimmed.slice("export ".length).trim()
      : trimmed;
    const separator = normalized.indexOf("=");
    if (separator <= 0) continue;
    const key = normalized.slice(0, separator).trim();
    const value = normalized
      .slice(separator + 1)
      .trim()
      .replace(/^(['"])(.*)\1$/u, "$2");
    values[key] = value;
  }
  return values;
}

export function loadLocalEnv(): void {
  const values: Record<string, string> = {};
  const files = [
    join(REPO_ROOT, ".env"),
    join(REPO_ROOT, ".env.local"),
    join(PROJECT_ROOT, ".env"),
    join(PROJECT_ROOT, ".env.local"),
  ];
  for (const file of files) {
    if (!existsSync(file)) continue;
    Object.assign(values, parseEnv(readFileSync(file, "utf8")));
  }
  for (const [key, value] of Object.entries(values)) {
    if (!process.env[key]?.trim()) process.env[key] = value;
  }
}

export function adbBinary(env: NodeJS.ProcessEnv = process.env): string {
  if (env.ADB?.trim()) return env.ADB.trim();
  const sdkCandidate = join(
    env.ANDROID_HOME ?? join(homedir(), "Android/Sdk"),
    "platform-tools/adb",
  );
  if (existsSync(sdkCandidate)) return sdkCandidate;
  return "adb";
}

export function runAdb(serial: string, args: string[]): string {
  const result = spawnSync(adbBinary(), ["-s", serial, ...args], { encoding: "utf8" });
  if (result.error) throw new Error(`Failed to run adb: ${result.error.message}`);
  if (result.status !== 0) {
    const detail = `${result.stderr ?? ""}${result.stdout ?? ""}`.trim();
    throw new Error(detail || `adb exited with status ${result.status}`);
  }
  return `${result.stdout ?? ""}`.trim();
}

export function listDevices(output: string): string[] {
  return output
    .split(/\r?\n/u)
    .slice(1)
    .map((line) => line.trim().split(/\s+/u))
    .filter((parts) => parts.length >= 2 && parts[1] === "device")
    .map((parts) => parts[0] as string);
}

export function resolveSerial(configured?: string): string {
  const explicit =
    configured ?? process.env.TV_SERIAL?.trim() ?? process.env.ANDROID_SERIAL?.trim();
  if (explicit) return explicit;
  const result = spawnSync(adbBinary(), ["devices"], { encoding: "utf8" });
  if (result.error) throw new Error(`Failed to run adb: ${result.error.message}`);
  const devices = listDevices(result.stdout ?? "");
  if (devices.length === 0)
    throw new Error("No online adb device found. Connect the TV or start an emulator.");
  if (devices.length === 1) return devices[0] as string;
  const physical = devices.filter((device) => !device.startsWith("emulator-"));
  if (physical.length === 1) return physical[0] as string;
  throw new Error(
    `Multiple devices found; pass --serial <id>:\n${devices.map((device) => `  - ${device}`).join("\n")}`,
  );
}

export function broadcast(serial: string, action: string, extra: string[] = []): void {
  runAdb(serial, [
    "shell",
    "am",
    "broadcast",
    "-n",
    RECEIVER,
    "-a",
    `${ACTION_PREFIX}${action}`,
    ...extra,
  ]);
}

function parseMinutes(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`Invalid minutes: ${raw}`);
  return value;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function printState(serial: string): void {
  runAdb(serial, ["logcat", "-c"]);
  broadcast(serial, "DUMP");
  const output = runAdb(serial, ["logcat", "-d", "-s", "QuizPause:I"]);
  const lines = output.split(/\r?\n/u).filter((line) => line.includes("STATE_JSON "));
  const last = lines.at(-1);
  if (last === undefined) {
    throw new Error("No STATE_JSON received. Is the debug build bound and running?");
  }
  const raw = last.slice(last.indexOf("STATE_JSON ") + "STATE_JSON ".length);
  try {
    console.log(JSON.stringify(JSON.parse(raw), null, 2));
  } catch {
    console.log(raw);
  }
}

async function main(): Promise<void> {
  loadLocalEnv();
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.help) {
    console.log(usage());
    return;
  }
  const serial = resolveSerial(parsed.serial);
  const pkg = parsed.pkg ?? DEFAULT_PACKAGE;
  switch (parsed.command) {
    case "quiz": {
      const minutes = parseMinutes(parsed.args[0], 10);
      broadcast(serial, "SIMULATE", ["--es", "pkg", pkg]);
      await sleep(350);
      broadcast(serial, "ADVANCE", ["--es", "minutes", String(minutes)]);
      console.log(`Simulated ${pkg} and advanced ${minutes} minute(s) on ${serial}.`);
      break;
    }
    case "simulate": {
      const target = parsed.args[0] ?? pkg;
      broadcast(serial, "SIMULATE", ["--es", "pkg", target]);
      console.log(`Simulated foreground ${target} on ${serial}.`);
      break;
    }
    case "stop-sim": {
      broadcast(serial, "SIMULATE");
      console.log(`Stopped simulated foreground on ${serial}.`);
      break;
    }
    case "advance": {
      const minutes = parseMinutes(parsed.args[0], 10);
      broadcast(serial, "ADVANCE", ["--es", "minutes", String(minutes)]);
      console.log(`Advanced ${minutes} minute(s) on ${serial}.`);
      break;
    }
    case "correct":
    case "wrong": {
      broadcast(serial, "ANSWER", [
        "--ez",
        "correct",
        parsed.command === "correct" ? "true" : "false",
      ]);
      console.log(`Answered ${parsed.command} on ${serial}.`);
      break;
    }
    case "dump": {
      printState(serial);
      break;
    }
    case "offline": {
      const raw = parsed.args[0]?.toLowerCase();
      if (raw !== "on" && raw !== "off" && raw !== "true" && raw !== "false") {
        throw new Error("offline requires `on` or `off`.");
      }
      const offline = raw === "on" || raw === "true";
      broadcast(serial, "OFFLINE", ["--ez", "on", offline ? "true" : "false"]);
      console.log(`Simulated network ${offline ? "offline" : "online"} on ${serial}.`);
      break;
    }
    case "key": {
      const raw = parsed.args[0];
      if (raw === undefined)
        throw new Error("Missing key. Use e.g. `key down` or `key DPAD_CENTER`.");
      const key = KEY_ALIASES[raw.toLowerCase()] ?? raw.toUpperCase();
      runAdb(serial, ["shell", "input", "keyevent", key]);
      console.log(`Sent ${key} to ${serial}.`);
      break;
    }
    case "launch": {
      runAdb(serial, ["shell", "am", "start", "-n", `${PACKAGE}/.MainActivity`]);
      console.log(`Launched ${PACKAGE} on ${serial}.`);
      break;
    }
    default:
      throw new Error(`Unknown command: ${parsed.command}\n\n${usage()}`);
  }
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
