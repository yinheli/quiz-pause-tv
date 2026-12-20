import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { GROUPS, parseArgs, parseJavaMajor } from "./verify";

const ROOT = resolve(import.meta.dir, "..");

describe("verify arguments", () => {
  test("defaults to every group in canonical order", () => {
    expect(parseArgs([])).toEqual({ groups: [...GROUPS], list: false });
  });

  test("selects comma-separated and repeated groups in canonical order", () => {
    expect(parseArgs(["--only", "wx,api"]).groups).toEqual(["api", "wx"]);
    expect(parseArgs(["--only=repo", "--only", "site,api"]).groups).toEqual([
      "repo",
      "api",
      "site",
    ]);
  });

  test("supports --list", () => {
    expect(parseArgs(["--list"])).toEqual({ groups: [...GROUPS], list: true });
  });

  test("rejects unknown arguments and groups", () => {
    expect(() => parseArgs(["--bogus"])).toThrow(/Unknown argument/u);
    expect(() => parseArgs(["--only", "unknown"])).toThrow(/Unknown group/u);
    expect(() => parseArgs(["--only"])).toThrow(/Missing value/u);
  });
});

describe("java version parsing", () => {
  test("reads modern and legacy version strings", () => {
    expect(parseJavaMajor('openjdk version "17.0.18" 2026-01-20')).toBe(17);
    expect(parseJavaMajor('java version "1.8.0_402"')).toBe(8);
    expect(parseJavaMajor('openjdk version "25.0.2" 2026-01-20')).toBe(25);
    expect(parseJavaMajor("no version here")).toBeNull();
  });
});

describe("repository toolchain", () => {
  test("root lint and format scripts run Oxc", () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.lint).toBe("oxlint --deny-warnings && oxfmt --check .");
    expect(pkg.scripts.format).toBe("oxfmt --write .");
  });

  test("Oxc config files are present and valid JSON", () => {
    for (const name of [".oxlintrc.json", ".oxfmtrc.json"]) {
      const path = resolve(ROOT, name);
      expect(existsSync(path)).toBe(true);
      expect(() => JSON.parse(readFileSync(path, "utf8"))).not.toThrow();
    }
  });

  test("repo verification group runs the Oxc lint script", () => {
    const source = readFileSync(resolve(ROOT, "bin/verify.ts"), "utf8");
    expect(source).toContain('run("lint", "bun", ["run", "lint"])');
  });
});
