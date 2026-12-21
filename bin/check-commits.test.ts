import { describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  bodyErrors,
  findErrors,
  messageErrors,
  parseArgs,
  parseLog,
  subjectError,
} from "./check-commits";

const script = resolve(import.meta.dir, "check-commits.ts");

describe("commit subject rules", () => {
  test("accepts valid conventional subjects and exemptions", () => {
    for (const subject of [
      "feat(repo): scaffold moon workspace",
      "fix(tv,api)!: align sync epoch",
      "docs: explain deployment defaults",
      "chore(deps): bump typescript",
      "revert: drop legacy timer",
      "Merge branch 'main'",
      'Revert "feat(repo): old scaffold"',
      "Initial commit",
    ]) {
      expect(subjectError(subject)).toBeNull();
    }
  });

  test("rejects wrong type, case, punctuation, scope, and spacing", () => {
    for (const subject of [
      "",
      "feature(repo): add scaffold",
      "feat(repo): Add scaffold",
      "feat(repo): add scaffold.",
      "feat(repo): add scaffold。",
      "feat:add scaffold",
      "feat(repo):  scaffold",
      "feat(unknown): add scaffold",
      "feat(TV): add scaffold",
      "feat(tv, api): add scaffold",
      "feat(): add scaffold",
      "add scaffold",
    ]) {
      expect(subjectError(subject)).not.toBeNull();
    }
  });
});

describe("commit body rules", () => {
  test("accepts body lines up to 100 characters and exempts merge commits", () => {
    const line = "x".repeat(100);
    expect(bodyErrors(`feat(repo): add scaffold\n\n${line}`)).toEqual([]);
    expect(bodyErrors(`Merge branch 'main'\n\n${"x".repeat(120)}`)).toEqual([]);
  });

  test("rejects body lines wider than 100 characters", () => {
    const message = `feat(repo): add scaffold\n\n${"x".repeat(101)}`;
    expect(bodyErrors(message)).toEqual(["body line 2 is 101 characters; wrap at 100"]);
    expect(messageErrors(message)).toEqual(["body line 2 is 101 characters; wrap at 100"]);
  });
});

describe("message and range parsing", () => {
  test("parses explicit options and rejects conflicting usage", () => {
    expect(parseArgs(["--message", "feat: add scaffold"])).toEqual({
      message: "feat: add scaffold",
    });
    expect(parseArgs(["--range=main..HEAD"])).toEqual({ range: "main..HEAD" });
    expect(() => parseArgs(["--message", "feat: x", "--range", "main..HEAD"])).toThrow();
    expect(() => parseArgs(["--unknown"])).toThrow();
  });

  test("extracts human messages and skips bot commits", () => {
    const raw =
      "Alice\0Alice\0feat(repo): add scaffold\n\nBody text\n\0" +
      "dependabot[bot]\0Alice\0chore(deps): bump dependency\n\0" +
      "Bob\0github[bot]\0chore(ci): automated update\n\0" +
      "Bob\0Bob\0fix(api): keep epochs numeric\n\0";
    expect(parseLog(raw)).toEqual([
      "feat(repo): add scaffold\n\nBody text",
      "fix(api): keep epochs numeric",
    ]);
  });

  test("reports all invalid messages", () => {
    expect(findErrors(["feat(repo): add scaffold", "bad subject"])).toHaveLength(1);
  });
});

describe("command line modes", () => {
  test("--message validates a message file and literal text", () => {
    const directory = mkdtempSync(join(tmpdir(), "qp-commit-msg-"));
    try {
      const file = join(directory, "COMMIT_EDITMSG");
      writeFileSync(file, "feat(repo): add scaffold\n");
      const validFile = spawnSync(process.execPath, [script, "--message", file], {
        encoding: "utf8",
      });
      expect(validFile.status).toBe(0);
      const validLiteral = spawnSync(process.execPath, [script, "--message", "docs: add notes"], {
        encoding: "utf8",
      });
      expect(validLiteral.status).toBe(0);
      const invalid = spawnSync(process.execPath, [script, "--message", "feat(repo): Bad."], {
        encoding: "utf8",
      });
      expect(invalid.status).toBe(1);
      writeFileSync(file, `feat(repo): add scaffold\n\n${"x".repeat(101)}\n`);
      const wideBody = spawnSync(process.execPath, [script, "--message", file], {
        encoding: "utf8",
      });
      expect(wideBody.status).toBe(1);
      expect(wideBody.stderr).toContain("wrap at 100");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  test("--range checks every non-merge commit in the range", () => {
    const directory = mkdtempSync(join(tmpdir(), "qp-commit-range-"));
    try {
      execFileSync("git", ["init", "-q", "-b", "main"], { cwd: directory });
      execFileSync(
        "git",
        [
          "-c",
          "user.name=Test",
          "-c",
          "user.email=test@example.com",
          "commit",
          "-q",
          "--allow-empty",
          "-m",
          "feat(repo): add scaffold",
        ],
        { cwd: directory },
      );
      const clean = spawnSync(process.execPath, [script, "--range", "HEAD"], {
        cwd: directory,
        encoding: "utf8",
      });
      expect(clean.status).toBe(0);
      execFileSync(
        "git",
        [
          "-c",
          "user.name=Test",
          "-c",
          "user.email=test@example.com",
          "commit",
          "-q",
          "--allow-empty",
          "-m",
          "bad subject",
        ],
        { cwd: directory },
      );
      const invalid = spawnSync(process.execPath, [script, "--range", "HEAD~1..HEAD"], {
        cwd: directory,
        encoding: "utf8",
      });
      expect(invalid.status).toBe(1);
      const missing = spawnSync(process.execPath, [script, "--range", "does-not-exist..HEAD"], {
        cwd: directory,
        encoding: "utf8",
      });
      expect(missing.status).toBe(1);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
