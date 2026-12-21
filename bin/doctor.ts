#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createConnection } from "node:net";
import { join, resolve } from "node:path";

import {
  databaseReachable,
  databaseUrl,
  parseJavaMajor,
  resolveAndroidHome,
  resolveJavaHome,
} from "./verify";

function tcpReachable(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port });
    const finish = (ok: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(1000, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

async function valkeyReachable(env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const raw = env.VALKEY_URL?.trim() || "redis://127.0.0.1:6380";
  try {
    const url = new URL(raw);
    const port = url.port ? Number(url.port) : 6379;
    return await tcpReachable(url.hostname || "127.0.0.1", port);
  } catch {
    return false;
  }
}

const ROOT = resolve(import.meta.dir, "..");

type Level = "ok" | "warn" | "fail";

export interface CheckResult {
  name: string;
  level: Level;
  detail: string;
  fix?: string;
}

export function commandOutput(command: string, args: string[]): string | null {
  const result = spawnSync(command, args, { encoding: "utf8" });
  if (result.error || result.status !== 0) return null;
  return `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
}

function pinnedMoonVersion(): string | null {
  const path = resolve(ROOT, ".prototools");
  if (!existsSync(path)) return null;
  const match = /^moon\s*=\s*"([^"]+)"/mu.exec(readFileSync(path, "utf8"));
  return match?.[1] ?? null;
}

function javaCheck(): CheckResult {
  const javaHome = resolveJavaHome();
  const executable = javaHome ? join(javaHome, "bin/java") : "java";
  const result = spawnSync(executable, ["-version"], { encoding: "utf8" });
  if (result.error) {
    return {
      name: "java",
      level: "warn",
      detail: "java not found (only needed for the TV build)",
      fix: "Install JDK 17 (for example via sdkman) and set JAVA_HOME",
    };
  }
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  const major = parseJavaMajor(output);
  if (major === 17) {
    return {
      name: "java",
      level: "ok",
      detail: `17${javaHome ? ` (${javaHome})` : ""}`,
    };
  }
  return {
    name: "java",
    level: "warn",
    detail: `found Java ${major ?? "unknown"}${javaHome ? ` at ${javaHome}` : ""}, need 17 for the TV build`,
    fix: "Install JDK 17 (for example via sdkman) and set JAVA_HOME",
  };
}

function androidCheck(): CheckResult {
  const androidHome = resolveAndroidHome();
  if (!androidHome) {
    return {
      name: "android sdk",
      level: "warn",
      detail:
        "ANDROID_HOME is not set and ~/Android/Sdk does not exist (only needed for the TV build)",
      fix: 'Install the Android SDK and set ANDROID_HOME; run sdkmanager "platforms;android-35" "build-tools;35.0.0" "platform-tools"',
    };
  }
  if (!existsSync(androidHome)) {
    return {
      name: "android sdk",
      level: "warn",
      detail: `${androidHome} does not exist (only needed for the TV build)`,
      fix: "Point ANDROID_HOME at an installed Android SDK",
    };
  }
  const required = ["platforms/android-35", "build-tools/35.0.0", "platform-tools/adb"];
  const missing = required.filter((entry) => !existsSync(join(androidHome, entry)));
  if (missing.length > 0) {
    return {
      name: "android sdk",
      level: "warn",
      detail: `${androidHome} is missing ${missing.join(", ")} (only needed for the TV build)`,
      fix: 'sdkmanager "platforms;android-35" "build-tools;35.0.0" "platform-tools"',
    };
  }
  return { name: "android sdk", level: "ok", detail: androidHome };
}

async function runChecks(): Promise<CheckResult[]> {
  const results: CheckResult[] = [];

  const bunVersion = Bun.version;
  const [bunMajor = 0, bunMinor = 0, bunPatch = 0] = bunVersion.split(".").map(Number);
  const bunSupported =
    bunMajor > 1 || (bunMajor === 1 && (bunMinor > 4 || (bunMinor === 4 && bunPatch >= 4)));
  results.push(
    bunSupported
      ? { name: "bun", level: "ok", detail: bunVersion }
      : {
          name: "bun",
          level: "fail",
          detail: `${bunVersion}, need 1.4.4+`,
          fix: "Upgrade Bun to 1.4.4 or newer",
        },
  );

  const moonVersion = commandOutput("moon", ["--version"]);
  const pinned = pinnedMoonVersion();
  if (!moonVersion) {
    results.push({
      name: "moon",
      level: "fail",
      detail: "moon not found",
      fix: `Install moon ${pinned ?? "2.6.8"} (pinned in .prototools)`,
    });
  } else if (pinned && !moonVersion.includes(pinned)) {
    results.push({
      name: "moon",
      level: "fail",
      detail: `${moonVersion}, expected ${pinned} from .prototools`,
      fix: "Install the pinned moon version (for example with proto)",
    });
  } else {
    results.push({ name: "moon", level: "ok", detail: moonVersion });
  }

  const gitVersion = commandOutput("git", ["--version"]);
  results.push(
    gitVersion
      ? { name: "git", level: "ok", detail: gitVersion }
      : { name: "git", level: "fail", detail: "git not found", fix: "Install git" },
  );

  const typosVersion = commandOutput("typos", ["--version"]);
  results.push(
    typosVersion
      ? { name: "typos", level: "ok", detail: typosVersion }
      : {
          name: "typos",
          level: "fail",
          detail: "typos not found",
          fix: "Install typos-cli (for example cargo install typos-cli)",
        },
  );

  const composeVersion = commandOutput("docker", ["compose", "version"]);
  results.push(
    composeVersion
      ? { name: "docker compose", level: "ok", detail: composeVersion }
      : {
          name: "docker compose",
          level: "fail",
          detail: "docker compose not found",
          fix: "Install Docker Engine with the Compose v2 plugin",
        },
  );

  if (await databaseReachable()) {
    results.push({ name: "postgres", level: "ok", detail: databaseUrl() });
  } else {
    results.push({
      name: "postgres",
      level: "warn",
      detail: `${databaseUrl()} is not reachable`,
      fix: "Run moon run root:infra-up (verify starts it automatically when Docker is available)",
    });
  }

  const valkeyUrl = process.env.VALKEY_URL?.trim() || "redis://127.0.0.1:6380";
  if (await valkeyReachable()) {
    results.push({ name: "valkey", level: "ok", detail: valkeyUrl });
  } else {
    results.push({
      name: "valkey",
      level: "warn",
      detail: `${valkeyUrl} is not reachable (SSE falls back to local wakeups and 3s polling)`,
      fix: "Run moon run root:infra-up (starts PostgreSQL and Valkey)",
    });
  }

  results.push(javaCheck());
  results.push(androidCheck());
  return results;
}

if (import.meta.main) {
  const results = await runChecks();
  for (const result of results) {
    console.log(`[${result.level}] ${result.name}: ${result.detail}`);
    if (result.fix) console.log(`       fix: ${result.fix}`);
  }
  if (results.some((result) => result.level === "fail")) {
    process.exitCode = 1;
  }
}
