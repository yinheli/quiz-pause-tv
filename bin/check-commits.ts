#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

export const ALLOWED_TYPES = [
  "feat",
  "fix",
  "docs",
  "style",
  "refactor",
  "perf",
  "test",
  "build",
  "ci",
  "chore",
  "revert",
] as const;

export const ALLOWED_SCOPES = [
  "site",
  "api",
  "console",
  "wx",
  "tv",
  "shared",
  "rules",
  "quiz-bank",
  "ci",
  "docs",
  "deploy",
  "repo",
  "deps",
] as const;

const SCOPE_SET = new Set<string>(ALLOWED_SCOPES);
const SUBJECT_PATTERN =
  /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(?:\(([^()\r\n]+)\))?(!)?: (.+)$/u;
const EXEMPT_PATTERN = /^(?:merge\b|revert\s+".*"|initial\s+commit\b|init\b)/iu;
const MAX_BODY_LINE_LENGTH = 100;
const LOG_FORMAT = "--format=%an%x00%cn%x00%B%x00";

export interface Options {
  message?: string;
  range?: string;
}

export function parseArgs(argv: string[]): Options {
  const options: Options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === undefined) continue;
    if (arg === "--help" || arg === "-h") {
      throw new Error(usage());
    }
    const equals = arg.indexOf("=");
    const name = equals === -1 ? arg : arg.slice(0, equals);
    const inlineValue = equals === -1 ? undefined : arg.slice(equals + 1);
    if (name !== "--message" && name !== "--range") {
      throw new Error(`Unknown argument: ${arg}\n${usage()}`);
    }
    const value = inlineValue ?? argv[index + 1];
    if (value === undefined || value.length === 0) {
      throw new Error(`Missing value for ${name}\n${usage()}`);
    }
    if (inlineValue === undefined) index += 1;
    if (name === "--message") {
      if (options.message !== undefined) throw new Error("Duplicate --message option");
      options.message = value;
    } else {
      if (options.range !== undefined) throw new Error("Duplicate --range option");
      options.range = value;
    }
  }
  if (options.message !== undefined && options.range !== undefined) {
    throw new Error(`Use either --message or --range, not both\n${usage()}`);
  }
  return options;
}

function usage(): string {
  return "Usage: check-commits.ts [--message <file|text>] [--range <git-rev-range>]";
}

export function subjectError(subject: string): string | null {
  const line = subject.split(/\r?\n/u, 1)[0]?.trim() ?? "";
  if (EXEMPT_PATTERN.test(line)) return null;
  if (line.length === 0) return "empty commit subject";
  const match = SUBJECT_PATTERN.exec(line);
  if (!match) {
    return `invalid subject "${line}": expected <type>(<scope>)!: <description>`;
  }
  const [, , scope, , description] = match;
  if (scope !== undefined) {
    for (const token of scope.split(",")) {
      if (!/^[a-z0-9-]+$/u.test(token) || !SCOPE_SET.has(token)) {
        return `invalid scope "${scope}" in "${line}": allowed scopes are ${ALLOWED_SCOPES.join(", ")}`;
      }
    }
  }
  if (description === undefined) return `missing description in "${line}"`;
  if (!/^[a-z]/u.test(description)) {
    return `description must start with a lowercase English letter in "${line}"`;
  }
  if (/[.。]$/u.test(description)) {
    return `description must not end with a period in "${line}"`;
  }
  return null;
}

export function bodyErrors(message: string): string[] {
  const lines = message.split(/\r?\n/u);
  const subject = lines[0]?.trim() ?? "";
  if (EXEMPT_PATTERN.test(subject)) return [];
  const errors: string[] = [];
  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    if (line.length > MAX_BODY_LINE_LENGTH) {
      errors.push(
        `body line ${index} is ${line.length} characters; wrap at ${MAX_BODY_LINE_LENGTH}`,
      );
    }
  }
  return errors;
}

export function messageErrors(message: string): string[] {
  const subject = message.split(/\r?\n/u, 1)[0] ?? "";
  const subjectIssue = subjectError(subject);
  if (subjectIssue !== null) return [subjectIssue];
  return bodyErrors(message);
}

export function parseLog(raw: string): string[] {
  const fields = raw.split("\0");
  const messages: string[] = [];
  for (let index = 0; index + 2 < fields.length; index += 3) {
    const author = fields[index]?.trim() ?? "";
    const committer = fields[index + 1]?.trim() ?? "";
    if (author.includes("[bot]") || committer.includes("[bot]")) continue;
    messages.push((fields[index + 2] ?? "").trim());
  }
  return messages;
}

export function findErrors(messages: string[]): string[] {
  const errors: string[] = [];
  for (const message of messages) {
    errors.push(...messageErrors(message));
  }
  return errors;
}

function runGit(args: string[]): { status: number; stdout: string; stderr: string } {
  const result = spawnSync("git", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function collectMessages(range: string | undefined): { messages: string[]; label: string } {
  if (range !== undefined) {
    const result = runGit(["log", "--no-merges", LOG_FORMAT, range, "--"]);
    if (result.status !== 0) {
      throw new Error(result.stderr.trim() || `git log failed for range ${range}`);
    }
    return { messages: parseLog(result.stdout), label: range };
  }
  const head = runGit(["rev-parse", "--verify", "HEAD"]);
  if (head.status !== 0) return { messages: [], label: "empty repository" };
  const result = runGit(["log", "--no-merges", LOG_FORMAT, "-n", "1", "HEAD", "--"]);
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || "git log failed for HEAD");
  }
  return { messages: parseLog(result.stdout), label: "HEAD" };
}

function loadMessage(value: string): string {
  if (value === "-") return readFileSync(0, "utf8");
  if (existsSync(value)) return readFileSync(value, "utf8");
  return value;
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  if (options.message !== undefined) {
    const errors = findErrors([loadMessage(options.message)]);
    if (errors.length > 0) {
      console.error(`Invalid commit message:\n${errors.join("\n")}`);
      process.exitCode = 1;
      return;
    }
    console.log("Commit subject format passed.");
    return;
  }
  const { messages, label } = collectMessages(options.range);
  if (messages.length === 0) {
    console.log(`No commits to check (${label}).`);
    return;
  }
  const errors = findErrors(messages);
  if (errors.length > 0) {
    console.error(`Invalid commit message(s):\n${errors.join("\n")}`);
    process.exitCode = 1;
    return;
  }
  console.log(`Commit format passed (${messages.length} commit(s) in ${label}).`);
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
