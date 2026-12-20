import { describe, expect, test } from "bun:test";

import {
  activateBypass,
  advance,
  answerCorrect,
  answerWrong,
  applyConfig,
  chooseRest,
  clean,
  createState,
  type EngineEvent,
  type EngineState,
  endBypass,
  enterVideo,
  FACTORY_RULES,
  leaveVideo,
  lockState,
  MINUTE_MS,
  maxAllowedMinutes,
  type RuleParams,
  reevaluate,
  remainingMinutes,
  resetDay,
  validateRules,
} from "../src";

function approx(actual: number, expected: number, tolerance = 1e-3): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

function watch(state: EngineState, minutes: number): EngineEvent[] {
  return advance(state, minutes, { watching: true });
}

function lastEvent(events: EngineEvent[]): EngineEvent | undefined {
  return events[events.length - 1];
}

describe("rest countdown across HOME and boundaries", () => {
  test("rest countdown keeps running while video is left and resumes on re-entry", () => {
    const state = createState({ clockMs: 0, mode: "gentle" });
    watch(state, 10);
    expect(state.restActive).toBe(true);
    const endsAt = 15 * MINUTE_MS;
    approx(state.restEndsAt ?? 0, endsAt);

    leaveVideo(state);
    advance(state, 2, { watching: false });
    expect(state.restActive).toBe(true);
    approx(state.restEndsAt ?? 0, endsAt);

    const reenter = enterVideo(state);
    expect(reenter).toEqual([]);
    expect(state.restActive).toBe(true);

    const ended = advance(state, 3, { watching: true });
    expect(lastEvent(ended)?.type).toBe("rest-end");
    approx(state.clockMs, endsAt);
    expect(state.restActive).toBe(false);
    expect(state.restEndsAt).toBeNull();
    expect(state.continuousMin).toBe(0);
    approx(state.watchedMin, 10);
  });

  test("rest expires while away and child can watch after returning", () => {
    const state = createState({ clockMs: 0, mode: "gentle" });
    watch(state, 10);
    leaveVideo(state);
    const ended = advance(state, 6, { watching: false });
    expect(lastEvent(ended)?.type).toBe("rest-end");
    approx(state.clockMs, 15 * MINUTE_MS);
    expect(state.restActive).toBe(false);
    expect(state.continuousMin).toBe(0);
    enterVideo(state);
    expect(state.restActive).toBe(false);

    const next = watch(state, 5);
    expect(next).toEqual([]);
    approx(state.continuousMin, 5);
    approx(state.watchedMin, 15);
  });

  test("gentle hard cap wins when the cap falls on a rest interval boundary", () => {
    const state = createState({
      clockMs: 0,
      mode: "gentle",
      rules: { ...FACTORY_RULES, R: 5, T: 5, H: 10 },
    });
    const rest = watch(state, 5);
    expect(lastEvent(rest)?.type).toBe("rest-start");
    advance(state, 5, { watching: false });
    expect(state.restActive).toBe(false);

    const locked = watch(state, 5);
    expect(lastEvent(locked)?.type).toBe("lock");
    expect(state.locked).toBe(true);
    expect(state.stats.reminderCount).toBe(1);
  });

  test("gentle R >= H warns but locks at H before any reminder", () => {
    const rules: RuleParams = { D: 10, S: 5, B: 5, H: 15, R: 15, T: 5 };
    const validation = validateRules(rules);
    expect(validation.ok).toBe(true);
    expect(validation.warnings.join("")).toMatch(/提醒间隔/);

    const state = createState({ clockMs: 0, mode: "gentle", rules });
    const events = watch(state, 15);
    expect(lastEvent(events)?.type).toBe("lock");
    expect(state.stats.reminderCount).toBe(0);
    expect(state.locked).toBe(true);
  });
});

describe("challenge mode branches", () => {
  test("quota exhaustion triggers a gate before continuous watch limit is reached", () => {
    const state = createState({
      clockMs: 0,
      rules: { D: 5, S: 10, B: 5, H: 20 },
    });
    const first = watch(state, 5);
    expect(lastEvent(first)?.type).toBe("gate-open");
    const correct = answerCorrect(state);
    expect(correct?.allowed).toBe(10);
    expect(state.continuousMin).toBe(0);

    const second = watch(state, 5);
    expect(lastEvent(second)?.type).toBe("gate-open");
    expect(state.continuousMin).toBeLessThan(10);
    approx(state.watchedMin, 10);
  });

  test("hard cap below D is rejected by validation before it can be applied", () => {
    const rules: RuleParams = { D: 40, S: 10, B: 10, H: 30, R: 10, T: 5 };
    const result = validateRules(rules);
    expect(result.ok).toBe(false);
    expect(result.errors.join("")).toMatch(/每日基础额度不能大于每日绝对硬上限/);
  });

  test("choosing rest clears wrong streak and keep gate suspended until re-entry", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 10);
    answerWrong(state);
    expect(state.wrongStreak).toBe(1);
    expect(chooseRest(state)).toEqual({ type: "gate-suspended" });
    expect(state.wrongStreak).toBe(0);
    expect(answerCorrect(state)).toBeNull();
    expect(answerWrong(state)).toBeNull();

    const resumed = enterVideo(state);
    expect(resumed).toEqual([{ type: "gate-open" }]);
    expect(state.gateOpen).toBe(true);
    expect(state.stats.gateTriggers).toBe(1);
  });

  test("re-entering while gate already open reports gate-open without extra trigger", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 10);
    const events = enterVideo(state);
    expect(events).toEqual([{ type: "gate-open" }]);
    expect(state.stats.gateTriggers).toBe(1);
  });

  test("answers and rest choice are rejected when no gate is open", () => {
    const state = createState({ clockMs: 0 });
    expect(answerCorrect(state)).toBeNull();
    expect(answerWrong(state)).toBeNull();
    expect(chooseRest(state)).toBeNull();
    expect(state.stats.answerAttempts).toBe(0);
  });

  test("allowance helpers clamp to hard cap and remaining never goes negative", () => {
    const state = createState({ clockMs: 0, rules: { D: 10, B: 10, H: 20 } });
    state.k = 5;
    expect(maxAllowedMinutes(state)).toBe(20);
    expect(remainingMinutes(state)).toBe(20);
    state.watchedMin = 25;
    expect(remainingMinutes(state)).toBe(0);

    const gentle = createState({ clockMs: 0, mode: "gentle", rules: { H: 30 } });
    expect(maxAllowedMinutes(gentle)).toBe(30);
  });

  test("manual lock state counts once and does not double count repeated calls", () => {
    const state = createState({ clockMs: 0 });
    lockState(state);
    expect(state.stats.lockEvents).toBe(1);
    lockState(state, "bypass");
    expect(state.stats.lockEvents).toBe(1);
    expect(state.lockReason).toBe("bypass");
  });
});

describe("authorization expiry boundaries and extension", () => {
  test("expiry occurs at the exact endsAt boundary and records full parent watch time", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 5);
    const started = activateBypass(state, 10);
    expect(started.extended).toBe(false);
    expect(started.log.minutes).toBe(10);
    const endsAt = started.endsAt;
    expect(endsAt).toBe(15 * MINUTE_MS);

    const beforeEnd = advance(state, 9.9, { watching: true });
    expect(beforeEnd).toEqual([]);
    expect(state.bypass?.active).toBe(true);
    approx(state.parentMin, 9.9);

    const expired = advance(state, 0.2, { watching: true });
    expect(lastEvent(expired)?.type).toBe("bypass-expired");
    expect(state.clockMs).toBe(endsAt);
    expect(state.bypass).toBeNull();
    expect(state.unlockLogs[0]?.endClock).toBe(endsAt);
    approx(state.parentMin, 10, 0.01);
    approx(state.watchedMin, 5, 0.01);
  });

  test("bypass expires exactly when advance reaches endsAt", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 5);
    const started = activateBypass(state, 10);
    const expired = advance(state, 10, { watching: true });
    expect(lastEvent(expired)?.type).toBe("bypass-expired");
    approx(state.clockMs, started.endsAt);
    approx(state.parentMin, 10, 0.01);
    expect(state.bypass).toBeNull();
    expect(state.unlockLogs[0]?.endedEarly).toBe(false);
  });

  test("extending bypass adds to the same unlock log and total duration", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 5);
    const first = activateBypass(state, 10);
    advance(state, 4, { watching: true });
    const extended = activateBypass(state, 5);
    expect(extended.extended).toBe(true);
    expect(extended.log.id).toBe(first.log.id);
    expect(extended.log.minutes).toBe(15);
    expect(extended.endsAt).toBe(first.endsAt + 5 * MINUTE_MS);
    expect(state.bypass?.minutes).toBe(15);
    expect(state.unlockLogs.length).toBe(1);

    advance(state, 10, { watching: true });
    expect(state.bypass?.active).toBe(true);
    const expired = advance(state, 1.5, { watching: true });
    expect(lastEvent(expired)?.type).toBe("bypass-expired");
    expect(state.unlockLogs[0]?.minutes).toBe(15);
    expect(state.unlockLogs[0]?.endedEarly).toBe(false);
    approx(state.parentMin, 15, 0.02);
  });

  test("ending bypass when none is active returns null", () => {
    const state = createState({ clockMs: 0 });
    expect(endBypass(state)).toBeNull();
  });

  test("bypass expiry while away locks a quota-exhausted child only visible on re-entry", () => {
    const state = createState({
      clockMs: 0,
      rules: { D: 5, S: 10, B: 5, H: 20 },
    });
    watch(state, 5);
    expect(state.gateOpen).toBe(true);
    activateBypass(state, 10);
    leaveVideo(state);

    const expired = advance(state, 10, { watching: false });
    expect(lastEvent(expired)?.type).toBe("bypass-expired");
    expect(state.bypass).toBeNull();
    expect(state.locked).toBe(true);
    expect(state.lockReason).toBe("bypass");
    expect(state.parentMin).toBe(0);

    const reenter = enterVideo(state);
    expect(reenter).toEqual([{ type: "locked" }]);
  });

  test("early end inside one second of endsAt is not marked ended early", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 5);
    const started = activateBypass(state, 10);
    state.clockMs = started.endsAt - 500;
    const ended = endBypass(state);
    expect(ended?.locked).toBe(false);
    expect(state.unlockLogs[0]?.endedEarly).toBe(false);
  });
});

describe("rule config epoch and re-evaluation", () => {
  test("applyConfig applies newer epoch, ignores duplicate/stale/conflict, rejects invalid rules", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 10);
    expect(state.gateOpen).toBe(true);

    const gentleRules: RuleParams = { D: 20, S: 10, B: 10, H: 30, R: 10, T: 5 };
    const applied = applyConfig(
      state,
      { epoch: 1, mode: "gentle", rules: gentleRules },
      { inVideo: true },
    );
    expect(applied.applied).toBe(true);
    expect(applied.reason).toBe("applied");
    expect(applied.epoch).toBe(1);
    expect(applied.events.some((event) => event.type === "gate-closed")).toBe(true);
    expect(state.mode).toBe("gentle");
    expect(state.gateOpen).toBe(false);

    const duplicate = applyConfig(state, {
      epoch: 1,
      mode: "gentle",
      rules: gentleRules,
    });
    expect(duplicate.applied).toBe(false);
    expect(duplicate.reason).toBe("duplicate");

    const conflict = applyConfig(state, {
      epoch: 1,
      mode: "challenge",
      rules: gentleRules,
    });
    expect(conflict.applied).toBe(false);
    expect(conflict.reason).toBe("conflict");
    expect(state.mode).toBe("gentle");

    const stale = applyConfig(state, {
      epoch: 0,
      mode: "challenge",
      rules: gentleRules,
    });
    expect(stale.applied).toBe(false);
    expect(stale.reason).toBe("stale");
    expect(state.mode).toBe("gentle");

    const invalid = applyConfig(state, {
      epoch: 2,
      mode: "challenge",
      rules: { ...gentleRules, D: 22 },
    });
    expect(invalid.applied).toBe(false);
    expect(invalid.reason).toBe("invalid");
    expect(invalid.validation.ok).toBe(false);
    expect(state.configEpoch).toBe(1);
    expect(state.mode).toBe("gentle");

    const lockedRules: RuleParams = { D: 10, S: 10, B: 5, H: 10, R: 10, T: 5 };
    const tightened = applyConfig(
      state,
      { epoch: 2, mode: "challenge", rules: lockedRules },
      { inVideo: true },
    );
    expect(tightened.applied).toBe(true);
    expect(tightened.validation.warnings.join("")).toMatch(/硬上限等于基础额度/);
    expect(tightened.events.some((event) => event.type === "lock")).toBe(true);
    expect(state.configEpoch).toBe(2);
    expect(state.mode).toBe("challenge");
    expect(state.locked).toBe(true);
  });

  test("applyConfig with newer epoch and identical config only advances epoch", () => {
    const state = createState({ clockMs: 0, configEpoch: 1 });
    watch(state, 10);
    expect(state.gateOpen).toBe(true);
    const result = applyConfig(state, { epoch: 2, mode: "challenge", rules: { ...FACTORY_RULES } });
    expect(result.applied).toBe(true);
    expect(result.events).toEqual([]);
    expect(state.configEpoch).toBe(2);
    expect(state.gateOpen).toBe(true);
  });

  test("rule unlock resets continuous watch to zero and does not immediately re-gate", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 10);
    answerCorrect(state);
    watch(state, 10);
    answerCorrect(state);
    watch(state, 10);
    expect(state.locked).toBe(true);
    expect(state.continuousMin).toBeGreaterThan(9);

    const result = applyConfig(
      state,
      { epoch: 1, mode: "challenge", rules: { ...FACTORY_RULES, H: 40 } },
      { inVideo: true },
    );
    expect(result.events.some((event) => event.type === "unlocked-by-rules")).toBe(true);
    expect(result.events.some((event) => event.type === "gate-open")).toBe(false);
    expect(state.locked).toBe(false);
    expect(state.continuousMin).toBe(0);

    const after = watch(state, 5);
    expect(after).toEqual([]);
    expect(state.gateOpen).toBe(false);
    approx(state.continuousMin, 5);
  });

  test("reevaluate outside video marks pending gate instead of opening it", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 5);
    const events = applyConfig(
      state,
      { epoch: 1, mode: "challenge", rules: { D: 5, S: 5, B: 5, H: 30, R: 10, T: 5 } },
      { inVideo: false },
    );
    expect(events.events).toEqual([{ type: "gate-pending" }]);
    expect(state.gateOpen).toBe(false);
    expect(state.gateSuspended).toBe(true);
    expect(state.stats.gateTriggers).toBe(0);

    const resumed = enterVideo(state);
    expect(resumed).toEqual([{ type: "gate-open" }]);
    expect(state.gateOpen).toBe(true);
    expect(state.stats.gateTriggers).toBe(0);
  });
});

describe("cross-day reset and epoch retention", () => {
  test("active bypass survives midnight, parent watch resets per day, and expires at its own end", () => {
    const state = createState({ clockMs: 0, configEpoch: 7 });
    const watchStart = 23 * 60 * MINUTE_MS + 40 * MINUTE_MS;
    state.clockMs = watchStart;
    watch(state, 10);
    expect(state.gateOpen).toBe(true);
    const bypassStart = state.clockMs;
    const started = activateBypass(state, 30);
    approx(started.endsAt, bypassStart + 30 * MINUTE_MS);

    const midnight = 24 * 60 * MINUTE_MS;
    resetDay(state, midnight);
    expect(state.clockMs).toBe(midnight);
    expect(state.configEpoch).toBe(7);
    expect(state.bypass?.active).toBe(true);
    expect(state.watchedMin).toBe(0);
    expect(state.k).toBe(0);
    expect(state.stats.gateTriggers).toBe(0);
    expect(state.unlockLogs.length).toBe(1);
    expect(state.parentMin).toBe(0);

    watch(state, 10);
    approx(state.parentMin, 10);
    expect(state.bypass?.active).toBe(true);
    const expired = watch(state, 10);
    expect(lastEvent(expired)?.type).toBe("bypass-expired");
    approx(state.clockMs, bypassStart + 30 * MINUTE_MS);
    approx(state.parentMin, 20, 0.02);
    expect(state.bypass).toBeNull();
    expect(state.locked).toBe(false);
    expect(state.unlockLogs.length).toBe(1);
    approx(state.unlockLogs[0]?.endClock ?? 0, bypassStart + 30 * MINUTE_MS);
  });

  test("resetDay without active bypass clears unlock logs but keeps configEpoch", () => {
    const state = createState({ clockMs: 0, configEpoch: 5 });
    watch(state, 10);
    answerCorrect(state);
    activateBypass(state, 10);
    watch(state, 2);
    endBypass(state);
    expect(state.unlockLogs.length).toBe(1);
    resetDay(state, 24 * 60 * MINUTE_MS);
    expect(state.unlockLogs.length).toBe(0);
    expect(state.configEpoch).toBe(5);
    expect(state.bypass).toBeNull();
    expect(clean(state.watchedMin)).toBe(0);
  });
});

describe("shared validation branches", () => {
  test("validation accepts boundary values and rejects missing or non-finite fields", () => {
    expect(validateRules({ D: 5, S: 5, B: 5, H: 10, R: 5, T: 5 }).ok).toBe(true);
    expect(validateRules({ D: 120, S: 60, B: 60, H: 180, R: 60, T: 60 }).ok).toBe(true);
    expect(validateRules({ D: 120, S: 60, B: 60, H: 180, R: 60, T: 65 }).ok).toBe(false);
    expect(validateRules({ ...FACTORY_RULES, H: 185 }).ok).toBe(false);
    expect(validateRules({ ...FACTORY_RULES, D: 0 }).ok).toBe(false);
    expect(validateRules({ ...FACTORY_RULES, S: 65 }).ok).toBe(false);

    const missing = validateRules({});
    expect(missing.ok).toBe(false);
    expect(missing.errors.length).toBe(6);

    const nan = validateRules({ ...FACTORY_RULES, R: Number.NaN });
    expect(nan.ok).toBe(false);
    expect(nan.errors.join("")).toMatch(/温馨提醒间隔需要一个数字/);

    const infinite = validateRules({ ...FACTORY_RULES, B: Number.POSITIVE_INFINITY });
    expect(infinite.ok).toBe(false);
    expect(infinite.errors.join("")).toMatch(/答对奖励需要一个数字/);
  });

  test("reevaluate is a no-op while bypass is active", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 10);
    activateBypass(state, 30);
    state.rules = { ...state.rules, H: 10 };
    const events = reevaluate(state, { inVideo: true });
    expect(events).toEqual([]);
    expect(state.locked).toBe(false);
    expect(state.bypass?.active).toBe(true);
  });
});
