#!/usr/bin/env bun
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const GROUPS = ["repo", "shared", "api", "tv", "wx", "site", "console"] as const;
export type Group = (typeof GROUPS)[number];

const ROOT = resolve(import.meta.dir, "..");
const DEFAULT_DATABASE_URL = "postgres://quizpause:quizpause_local@127.0.0.1:5439/quizpause";

export interface VerifyOptions {
  groups: Group[];
  list: boolean;
}

export function usage(): string {
  return [
    "Usage: verify.ts [--only <group>[,<group>...]] [--list]",
    `Groups: ${GROUPS.join(", ")}`,
  ].join("\n");
}

export function parseArgs(argv: string[]): VerifyOptions {
  const selected: Group[] = [];
  let list = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined) continue;
    if (arg === "--list") {
      list = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      throw new Error(usage());
    }
    const equals = arg.indexOf("=");
    const name = equals === -1 ? arg : arg.slice(0, equals);
    const inline = equals === -1 ? undefined : arg.slice(equals + 1);
    if (name !== "--only") {
      throw new Error(`Unknown argument: ${arg}\n${usage()}`);
    }
    const value = inline ?? argv[index + 1];
    if (inline === undefined) index += 1;
    if (value === undefined || value.length === 0) {
      throw new Error(`Missing value for --only\n${usage()}`);
    }
    for (const part of value.split(",")) {
      const candidate = part.trim();
      if (!GROUPS.includes(candidate as Group)) {
        throw new Error(`Unknown group: ${candidate}\n${usage()}`);
      }
      const group = candidate as Group;
      if (!selected.includes(group)) selected.push(group);
    }
  }
  const groups =
    selected.length > 0 ? GROUPS.filter((group) => selected.includes(group)) : [...GROUPS];
  return { groups, list };
}

export function parseJavaMajor(output: string): number | null {
  const match = /version "(\d+)(?:\.(\d+))?/u.exec(output);
  if (!match) return null;
  const first = Number(match[1]);
  return first === 1 ? Number(match[2]) : first;
}

function javaMajor(executable: string): number | null {
  const result = spawnSync(executable, ["-version"], { encoding: "utf8" });
  if (result.error) return null;
  return parseJavaMajor(`${result.stdout ?? ""}${result.stderr ?? ""}`);
}

export function resolveJavaHome(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const candidates: string[] = [];
  if (env.JAVA_HOME) candidates.push(env.JAVA_HOME);
  const sdkman = resolve(homedir(), ".sdkman/candidates/java");
  if (existsSync(sdkman)) {
    for (const name of readdirSync(sdkman).sort()) {
      if (name.startsWith("17")) candidates.push(join(sdkman, name));
    }
  }
  for (const home of candidates) {
    if (javaMajor(join(home, "bin/java")) === 17) return home;
  }
  return env.JAVA_HOME;
}

export function resolveAndroidHome(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const configured = env.ANDROID_HOME?.trim() || env.ANDROID_SDK_ROOT?.trim();
  if (configured) return configured;
  const fallback = resolve(homedir(), "Android/Sdk");
  return existsSync(fallback) ? fallback : undefined;
}

export function databaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return env.DATABASE_URL?.trim() || DEFAULT_DATABASE_URL;
}

export function tcpReachable(host: string, port: number): Promise<boolean> {
  return new Promise((resolvePromise) => {
    const socket = createConnection({ host, port });
    const finish = (ok: boolean) => {
      socket.removeAllListeners();
      socket.destroy();
      resolvePromise(ok);
    };
    socket.setTimeout(1500, () => finish(false));
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
  });
}

export async function databaseReachable(env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const url = new URL(databaseUrl(env));
  const port = url.port ? Number(url.port) : 5432;
  return tcpReachable(url.hostname, port);
}

function run(
  label: string,
  command: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): void {
  console.log(`\n[verify] ${label}: ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? ROOT,
    env: options.env ?? process.env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${label} failed with exit code ${result.status}`);
  }
}

async function ensureDatabase(): Promise<void> {
  if (await databaseReachable()) return;
  if (process.env.CI !== "true" && process.env.CI !== "1") {
    console.log("[verify] local PostgreSQL not reachable; starting it with bin/infra.ts up");
    run("infra up", "bun", ["bin/infra.ts", "up"]);
    if (await databaseReachable()) return;
  }
  throw new Error(
    `PostgreSQL is not reachable at ${databaseUrl()}; run "moon run root:doctor" for hints`,
  );
}

async function smokeHealth(): Promise<void> {
  const probe = Bun.serve({ port: 0, fetch: () => new Response("ok") });
  const port = probe.port;
  probe.stop(true);
  const child = spawn("bun", ["run", "--cwd", "apps/api", "start"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout?.on("data", (chunk) => {
    output += String(chunk);
  });
  child.stderr?.on("data", (chunk) => {
    output += String(chunk);
  });
  try {
    let body: unknown = null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      if (child.exitCode !== null) {
        throw new Error(`API exited early with code ${child.exitCode}\n${output}`);
      }
      try {
        const response = await fetch(`http://127.0.0.1:${port}/health`);
        if (response.ok) {
          body = await response.json();
          break;
        }
      } catch {}
      await Bun.sleep(250);
    }
    const health = body as { ok?: unknown; db?: unknown } | null;
    if (health?.ok !== true || health?.db !== true) {
      throw new Error(`health smoke failed: ${JSON.stringify(body)}\n${output}`);
    }
    console.log(`[verify] health ok on port ${port}: ${JSON.stringify(body)}`);
  } finally {
    child.kill("SIGTERM");
    await Promise.race([
      new Promise<void>((resolvePromise) => {
        child.once("exit", () => resolvePromise());
      }),
      Bun.sleep(2000),
    ]);
    if (child.exitCode === null) child.kill("SIGKILL");
  }
}

function tvEnvironment(): NodeJS.ProcessEnv {
  const androidHome = resolveAndroidHome();
  if (!androidHome) {
    throw new Error('Android SDK not found. Set ANDROID_HOME; run "moon run root:doctor"');
  }
  const javaHome = resolveJavaHome();
  const executable = javaHome ? join(javaHome, "bin/java") : "java";
  const major = javaMajor(executable);
  if (major !== 17) {
    throw new Error(
      `Java 17 is required for the TV build (found ${major ?? "none"}); run "moon run root:doctor"`,
    );
  }
  return {
    ...process.env,
    ANDROID_HOME: androidHome,
    ANDROID_SDK_ROOT: androidHome,
    ...(javaHome ? { JAVA_HOME: javaHome } : {}),
  };
}

async function runGroup(group: Group): Promise<void> {
  switch (group) {
    case "repo":
      run("lint", "bun", ["run", "lint"]);
      run("typos", "typos", ["--hidden", "--config", "typos.toml"]);
      run("script tests", "bun", ["test", "bin/"]);
      run("commit check", "bun", ["bin/check-commits.ts"]);
      return;
    case "shared":
      run("shared check", "bun", ["run", "--cwd", "packages/shared", "check"]);
      run("shared test", "bun", ["run", "--cwd", "packages/shared", "test"]);
      run("rules check", "bun", ["run", "--cwd", "packages/rules", "check"]);
      run("rules test", "bun", ["run", "--cwd", "packages/rules", "test"]);
      run("quiz-bank check", "bun", ["run", "--cwd", "packages/quiz-bank", "check"]);
      run("quiz-bank test", "bun", ["run", "--cwd", "packages/quiz-bank", "test"]);
      return;
    case "api":
      await ensureDatabase();
      run("api check", "bun", ["run", "--cwd", "apps/api", "check"]);
      run("api db:check", "bun", ["run", "--cwd", "apps/api", "db:check"]);
      run("api migrate", "bun", ["run", "--cwd", "apps/api", "migrate"]);
      run("api seed", "bun", ["run", "--cwd", "apps/api", "seed"]);
      run("api test", "bun", ["run", "--cwd", "apps/api", "test"]);
      run("api build", "bun", ["run", "--cwd", "apps/api", "build"]);
      await smokeHealth();
      return;
    case "tv":
      run("tv check", "./gradlew", ["assembleDebug", "testDebugUnitTest", "--console=plain"], {
        cwd: resolve(ROOT, "apps/tv"),
        env: tvEnvironment(),
      });
      return;
    case "wx":
      run("wx check", "bun", ["run", "--cwd", "apps/wx", "check"]);
      run("wx test", "bun", ["run", "--cwd", "apps/wx", "test"]);
      return;
    case "site":
      run("site check", "bun", ["run", "--cwd", "apps/site", "check"]);
      run("site build", "bun", ["run", "--cwd", "apps/site", "build"]);
      return;
    case "console":
      run("console check", "bun", ["run", "--cwd", "apps/console", "check"]);
      run("console build", "bun", ["run", "--cwd", "apps/console", "build"]);
      return;
  }
}

if (import.meta.main) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.list) {
      console.log(GROUPS.join("\n"));
    } else {
      const started = Date.now();
      for (const group of options.groups) {
        console.log(`\n== verify: ${group} ==`);
        await runGroup(group);
      }
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      console.log(`\nverify passed: ${options.groups.join(", ")} (${seconds}s)`);
    }
  } catch (error) {
    console.error(`\nverify failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
