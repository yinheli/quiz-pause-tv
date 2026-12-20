import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  applyVectorAction,
  currentVectorState,
  initialStateForVector,
  type VectorFile,
} from "../src";

const vectorDirectory = resolve(import.meta.dir, "../vectors");

function expectClose(actual: unknown, expected: unknown, tolerance: number, path: string): void {
  if (typeof expected === "number") {
    expect(typeof actual).toBe("number");
    if (typeof actual !== "number") return;
    const diff = Math.abs(actual - expected);
    if (diff > tolerance) {
      throw new Error(
        `${path}: expected ${expected}, received ${actual} (diff ${diff} > ${tolerance})`,
      );
    }
    return;
  }
  if (expected === null || typeof expected !== "object") {
    expect(actual).toEqual(expected);
    return;
  }
  if (Array.isArray(expected)) {
    expect(Array.isArray(actual)).toBe(true);
    if (!Array.isArray(actual)) return;
    expect(actual.length).toBe(expected.length);
    for (let index = 0; index < expected.length; index += 1) {
      expectClose(actual[index], expected[index], tolerance, `${path}[${index}]`);
    }
    return;
  }
  expect(actual !== null && typeof actual === "object" && !Array.isArray(actual)).toBe(true);
  if (actual === null || typeof actual !== "object" || Array.isArray(actual)) return;
  const actualRecord = actual as Record<string, unknown>;
  for (const [key, value] of Object.entries(expected)) {
    if (!(key in actualRecord)) {
      throw new Error(`${path}.${key}: missing in actual state`);
    }
    expectClose(actualRecord[key], value, tolerance, `${path}.${key}`);
  }
}

const files = readdirSync(vectorDirectory)
  .filter((name) => name.endsWith(".json"))
  .sort();

describe("exported JSON consistency vectors", () => {
  test("vector directory contains challenge, gentle, bypass, and config suites", () => {
    expect(files).toEqual(["bypass.json", "challenge.json", "config.json", "gentle.json"]);
  });

  for (const file of files) {
    const parsed = JSON.parse(readFileSync(resolve(vectorDirectory, file), "utf8")) as VectorFile;
    test(`${file} declares version 1 and tolerance`, () => {
      expect(parsed.version).toBe(1);
      expect(parsed.tolerance).toBe(1e-6);
      expect(parsed.cases.length).toBeGreaterThan(0);
    });

    for (const vectorCase of parsed.cases) {
      test(`${file} :: ${vectorCase.id}`, () => {
        const state = initialStateForVector(vectorCase.initial);
        for (let index = 0; index < vectorCase.steps.length; index += 1) {
          const step = vectorCase.steps[index];
          if (!step) continue;
          const outcome = applyVectorAction(state, step.action);
          const actualResult = JSON.parse(
            JSON.stringify(outcome.result === undefined ? null : outcome.result),
          );
          expectClose(actualResult, step.expect?.result, parsed.tolerance, `step[${index}].result`);
          expectClose(
            currentVectorState(state),
            step.expect?.state,
            parsed.tolerance,
            `step[${index}].state`,
          );
        }
      });
    }
  }
});
