#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmdirSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const composeDir = resolve(root, "docker");
const composeFile = resolve(composeDir, "docker-compose.yml");

function resolveValkeyDataDir(): string {
  const configured = process.env.QP_VALKEY_DATA?.trim() || "../.data/valkey";
  const dataDir = isAbsolute(configured) ? resolve(configured) : resolve(composeDir, configured);
  const forbidden = new Set([resolve("/"), root, composeDir]);
  if (forbidden.has(dataDir)) {
    throw new Error(`Refusing to use ${dataDir} as QP_VALKEY_DATA`);
  }
  return dataDir;
}

function resolveDataDir(): string {
  const configured = process.env.QP_PG_DATA?.trim() || "../.data/pg";
  const dataDir = isAbsolute(configured) ? resolve(configured) : resolve(composeDir, configured);
  const forbidden = new Set([resolve("/"), root, composeDir]);
  if (forbidden.has(dataDir)) {
    throw new Error(`Refusing to use ${dataDir} as QP_PG_DATA`);
  }
  return dataDir;
}

interface Container {
  Service?: string;
  Name?: string;
  State?: string;
  Health?: string;
}

function compose(args: string[]): string {
  const result = spawnSync("docker", ["compose", "-f", composeFile, ...args], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const output = `${result.stderr ?? ""}${result.stdout ?? ""}`.trim();
    throw new Error(output || `docker compose ${args[0] ?? ""} failed`);
  }
  return (result.stdout ?? "").trim();
}

function composeInherit(args: string[]): void {
  const result = spawnSync("docker", ["compose", "-f", composeFile, ...args], {
    cwd: root,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`docker compose ${args[0] ?? ""} failed`);
}

function parseContainers(raw: string): Container[] {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return [];
  if (trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? (parsed as Container[]) : [parsed as Container];
  }
  return trimmed
    .split(/\r?\n/u)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as Container);
}

function status(): void {
  const containers = parseContainers(compose(["ps", "--all", "--format", "json"]));
  if (containers.length === 0) {
    console.log("postgres/valkey: stopped");
    return;
  }
  for (const container of containers) {
    const name = container.Service ?? container.Name ?? "container";
    const state = (container.State ?? "unknown").toLowerCase();
    const health = container.Health ? ` (${container.Health.toLowerCase()})` : "";
    console.log(`${name}: ${state}${health}`);
  }
}

function up(): void {
  const dataDir = resolveDataDir();
  const valkeyDir = resolveValkeyDataDir();
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(valkeyDir, { recursive: true });
  compose(["up", "-d", "--wait", "postgres", "valkey"]);
  console.log(`[infra] data dirs: ${dataDir}, ${valkeyDir}`);
  status();
}

function down(): void {
  compose(["down", "--remove-orphans"]);
  console.log("[infra] containers removed; data directory kept");
}

function stop(): void {
  compose(["stop", "postgres", "valkey"]);
  console.log("[infra] postgres and valkey stopped");
}

function clearDataDir(dataDir: string): void {
  if (!existsSync(dataDir)) return;
  const result = spawnSync(
    "docker",
    [
      "run",
      "--rm",
      "--user",
      "0",
      "--entrypoint",
      "sh",
      "-v",
      `${dataDir}:/qp-data`,
      "postgres:18",
      "-c",
      "rm -rf /qp-data/* /qp-data/.[!.]* /qp-data/..?*",
    ],
    { cwd: root, encoding: "utf8" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error((result.stderr ?? result.stdout ?? "failed to clear data dir").trim());
  }
  try {
    rmdirSync(dataDir);
  } catch {}
}

function reset(): void {
  const dataDir = resolveDataDir();
  compose(["down", "-v", "--remove-orphans"]);
  clearDataDir(dataDir);
  up();
  console.log(`[infra] local postgres data reset (${dataDir})`);
}

function logs(args: string[]): void {
  if (args.length > 0) {
    composeInherit(["logs", ...args]);
  } else {
    composeInherit(["logs", "--tail", "200", "-f", "postgres", "valkey"]);
  }
}

const [command, ...args] = process.argv.slice(2);

try {
  switch (command) {
    case "up":
      up();
      break;
    case "down":
      down();
      break;
    case "stop":
      stop();
      break;
    case "status":
      status();
      break;
    case "reset":
      reset();
      break;
    case "logs":
      logs(args);
      break;
    default:
      console.log("Usage: infra <up|down|stop|status|reset|logs>");
      if (command) process.exitCode = 1;
  }
} catch (error) {
  console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
