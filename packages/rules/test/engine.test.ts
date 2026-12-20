import { describe, expect, test } from "bun:test";

import {
  activateBypass,
  advance,
  answerCorrect,
  answerWrong,
  chooseRest,
  createState,
  type EngineEvent,
  type EngineState,
  endBypass,
  enterVideo,
  FACTORY_RULES,
  leaveVideo,
  MINUTE_MS,
  reevaluate,
  resetDay,
  validateRules,
} from "../src";

function approx(actual: number, expected: number, tolerance = 1e-4): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

function watch(state: EngineState, minutes: number): EngineEvent[] {
  return advance(state, minutes, { watching: true });
}

function lastEvent(events: EngineEvent[]): EngineEvent | undefined {
  return events[events.length - 1];
}

describe("rules engine ported from prototype", () => {
  test("default challenge mode runs 10 / 20 / 30 minute main loop", () => {
    const state = createState({ clockMs: 0 });
    const firstEvents = watch(state, 10);
    expect(lastEvent(firstEvents)?.type).toBe("gate-open");
    expect(state.gateOpen).toBe(true);
    expect(state.stats.gateTriggers).toBe(1);
    approx(state.watchedMin, 10);

    const firstCorrect = answerCorrect(state);
    expect(firstCorrect).toEqual({ gain: 10, truncated: false, remaining: 20, allowed: 30 });
    expect(state.continuousMin).toBe(0);
    expect(state.gateOpen).toBe(false);

    const secondEvents = watch(state, 10);
    expect(lastEvent(secondEvents)?.type).toBe("gate-open");
    expect(state.stats.gateTriggers).toBe(2);
    approx(state.watchedMin, 20);

    const secondCorrect = answerCorrect(state);
    expect(secondCorrect).toEqual({ gain: 0, truncated: true, remaining: 10, allowed: 30 });

    const lastEvents = watch(state, 10);
    expect(lastEvent(lastEvents)?.type).toBe("lock");
    expect(state.locked).toBe(true);
    expect(state.lockReason).toBe("hardcap");
    expect(state.gateOpen).toBe(false);
    approx(state.watchedMin, 30);
    expect(state.stats.rewardMinutes).toBe(10);
    expect(state.stats.answerAttempts).toBe(2);
    expect(state.stats.firstTryCorrect).toBe(2);
    expect(state.stats.reminderCount).toBe(0);
  });

  test("wrong answers never punish; two misses ease next question; later correct still rewards", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 10);
    const firstWrong = answerWrong(state);
    expect(firstWrong).toEqual({ wrongStreak: 1, easyNext: false });
    const before = state.watchedMin;
    const secondWrong = answerWrong(state);
    expect(secondWrong).toEqual({ wrongStreak: 2, easyNext: true });
    expect(state.watchedMin).toBe(before);
    expect(state.gateOpen).toBe(true);
    const result = answerCorrect(state);
    expect(result?.gain).toBe(10);
    expect(state.stats.answerAttempts).toBe(3);
    expect(state.stats.firstTryCorrect).toBe(0);
    expect(state.stats.correctAnswers).toBe(1);
    expect(state.wrongStreak).toBe(0);
  });

  test("quiz gate time does not accumulate watch time", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 10);
    const before = state.watchedMin;
    advance(state, 5, { watching: true });
    expect(state.watchedMin).toBe(before);
  });

  test("gentle mode rests 5 minutes after every 10 minutes and locks at 30 with no quiz", () => {
    const state = createState({ clockMs: 0, mode: "gentle" });
    expect(state.rules.T).toBe(5);

    const first = watch(state, 10);
    expect(lastEvent(first)?.type).toBe("rest-start");
    expect(state.restActive).toBe(true);
    expect(state.stats.reminderCount).toBe(1);
    expect(state.locked).toBe(false);
    expect(state.gateOpen).toBe(false);
    approx(state.watchedMin, 10);

    const restMid = advance(state, 2, { watching: false });
    expect(restMid.length).toBe(0);
    expect(state.restActive).toBe(true);
    approx(state.watchedMin, 10);

    const restEnd = advance(state, 3.1, { watching: false });
    expect(lastEvent(restEnd)?.type).toBe("rest-end");
    expect(state.restActive).toBe(false);
    approx(state.watchedMin, 10);
    expect(state.continuousMin).toBe(0);

    const second = watch(state, 10);
    expect(lastEvent(second)?.type).toBe("rest-start");
    expect(state.stats.reminderCount).toBe(2);
    expect(state.locked).toBe(false);
    advance(state, 5, { watching: false });
    expect(state.restActive).toBe(false);

    const third = watch(state, 10);
    expect(lastEvent(third)?.type).toBe("lock");
    expect(state.locked).toBe(true);
    expect(state.lockReason).toBe("hardcap");
    expect(state.restActive).toBe(false);
    expect(state.stats.reminderCount).toBe(2);
    expect(answerCorrect(state)).toBeNull();
    expect(answerWrong(state)).toBeNull();
  });

  test("gentle rest duration T is configurable and rest time does not count as watch time", () => {
    const state = createState({
      clockMs: 0,
      mode: "gentle",
      rules: { ...FACTORY_RULES, T: 10 },
    });
    const events = watch(state, 10);
    expect(lastEvent(events)?.type).toBe("rest-start");
    const restStart = lastEvent(events);
    expect(restStart && restStart.type === "rest-start" ? restStart.restMinutes : null).toBe(10);
    expect(state.restEndsAt).toBe(state.clockMs + 10 * MINUTE_MS);

    advance(state, 9.9, { watching: false });
    expect(state.restActive).toBe(true);
    const ended = advance(state, 0.2, { watching: false });
    expect(lastEvent(ended)?.type).toBe("rest-end");
    expect(state.restActive).toBe(false);
    approx(state.watchedMin, 10);
  });

  test("parent bypass cancels an active rest and restores watching", () => {
    const state = createState({ clockMs: 0, mode: "gentle" });
    watch(state, 10);
    expect(state.restActive).toBe(true);
    expect(state.continuousMin > 9).toBe(true);

    activateBypass(state, 30);
    expect(state.restActive).toBe(false);
    expect(state.continuousMin).toBe(0);
    expect(state.bypass?.active).toBe(true);

    watch(state, 5);
    approx(state.parentMin, 5);
    approx(state.watchedMin, 10);
  });

  test("rule validation covers ranges, step, inequalities, and warnings", () => {
    expect(validateRules(FACTORY_RULES).ok).toBe(true);

    const invalidStep = validateRules({ ...FACTORY_RULES, D: 22 });
    expect(invalidStep.ok).toBe(false);
    expect(invalidStep.errors.join("")).toMatch(/5 分钟/);

    const range = validateRules({ ...FACTORY_RULES, H: 5 });
    expect(range.ok).toBe(false);

    const sGreaterD = validateRules({ ...FACTORY_RULES, S: 30, D: 20, H: 40 });
    expect(sGreaterD.ok).toBe(false);
    expect(sGreaterD.errors.join("")).toMatch(/单次连续观看上限不能大于每日基础额度/);

    const dGreaterH = validateRules({ ...FACTORY_RULES, D: 40, S: 10, H: 30 });
    expect(dGreaterH.ok).toBe(false);
    expect(dGreaterH.errors.join("")).toMatch(/每日基础额度不能大于每日绝对硬上限/);

    const dEqualsH = validateRules({ ...FACTORY_RULES, D: 30, S: 10, H: 30 });
    expect(dEqualsH.ok).toBe(true);
    expect(dEqualsH.warnings.join("")).toMatch(/硬上限等于基础额度/);

    const rNotBelowH = validateRules({ ...FACTORY_RULES, R: 30, H: 30 });
    expect(rNotBelowH.ok).toBe(true);
    expect(rNotBelowH.warnings.join("")).toMatch(/提醒间隔/);

    const badRest = validateRules({ ...FACTORY_RULES, T: 3 });
    expect(badRest.ok).toBe(false);
    expect(badRest.errors.join("")).toMatch(/休息时间/);
  });

  test("bypass tracks parent time separately and locks with reason bypass when quota is exhausted", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 10);
    answerCorrect(state);
    watch(state, 10);
    answerCorrect(state);
    watch(state, 10);
    expect(state.locked).toBe(true);
    expect(state.lockReason).toBe("hardcap");

    activateBypass(state, 30);
    expect(state.locked).toBe(false);
    expect(state.bypass?.active).toBe(true);
    expect(state.stats.gateTriggers).toBe(2);

    const mid = watch(state, 15);
    expect(mid.length).toBe(0);
    approx(state.parentMin, 15);
    approx(state.watchedMin, 30);
    expect(state.bypass?.active).toBe(true);

    const expired = watch(state, 15);
    expect(lastEvent(expired)?.type).toBe("bypass-expired");
    expect(state.bypass).toBeNull();
    expect(state.locked).toBe(true);
    expect(state.lockReason).toBe("bypass");
    expect(state.gateOpen).toBe(false);
    approx(state.watchedMin, 30);
    approx(state.parentMin, 30, 0.05);
    expect(state.unlockLogs.length).toBe(1);
    expect(state.unlockLogs[0]?.minutes).toBe(30);
    expect(state.unlockLogs[0]?.endedEarly).toBe(false);
    expect(state.unlockLogs[0]?.endClock ?? 0).toBeGreaterThan(0);
  });

  test("bypass expiry restores the previous quiz gate when quota remains", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 10);
    expect(state.gateOpen).toBe(true);
    activateBypass(state, 30);
    expect(state.gateOpen).toBe(false);

    watch(state, 10);
    approx(state.parentMin, 10);
    approx(state.watchedMin, 10);

    const ended = endBypass(state);
    expect(ended).toEqual({ type: "bypass-ended", locked: false });
    expect(state.locked).toBe(false);
    expect(state.gateOpen).toBe(true);
    expect(state.bypass).toBeNull();
    expect(state.unlockLogs[0]?.endedEarly).toBe(true);

    const correct = answerCorrect(state);
    expect(correct?.gain).toBe(10);
    expect(state.stats.gateTriggers).toBe(1);
    approx(state.watchedMin, 10);
  });

  test("bypass expiry locks when quota is exhausted even below hard cap", () => {
    const rules = { D: 10, S: 10, B: 5, H: 20, R: 10 };
    const state = createState({ clockMs: 0, rules });
    watch(state, 10);
    expect(state.gateOpen).toBe(true);
    const correct = answerCorrect(state);
    expect(correct?.allowed).toBe(15);
    const events = watch(state, 5);
    expect(lastEvent(events)?.type).toBe("gate-open");
    approx(state.watchedMin, 15);

    activateBypass(state, 30);
    watch(state, 30);
    expect(state.bypass).toBeNull();
    expect(state.locked).toBe(true);
    expect(state.lockReason).toBe("bypass");
    expect(state.gateOpen).toBe(false);
  });

  test("bypass expiry resumes regular timing when child had no gate and quota remains", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 5);
    expect(state.gateOpen).toBe(false);
    activateBypass(state, 10);
    watch(state, 10);
    expect(state.bypass).toBeNull();
    expect(state.locked).toBe(false);
    expect(state.gateOpen).toBe(false);
    approx(state.watchedMin, 5);
    approx(state.continuousMin, 5, 0.05);

    const events = watch(state, 5);
    expect(lastEvent(events)?.type).toBe("gate-open");
    approx(state.watchedMin, 10);
  });

  test("ending bypass early restores the original watching state", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 5);
    activateBypass(state, 30);
    watch(state, 4);
    approx(state.parentMin, 4);
    const ended = endBypass(state);
    expect(ended).toEqual({ type: "bypass-ended", locked: false });
    expect(state.locked).toBe(false);
    expect(state.gateOpen).toBe(false);
    expect(state.unlockLogs[0]?.endedEarly).toBe(true);
    approx(state.watchedMin, 5);
    approx(state.parentMin, 4);
  });

  test("rule changes unlock a lock and re-evaluation locks again when tightened", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 10);
    answerCorrect(state);
    watch(state, 10);
    answerCorrect(state);
    watch(state, 10);
    expect(state.locked).toBe(true);
    expect(state.lockReason).toBe("hardcap");

    state.rules = { ...state.rules, H: 40 };
    const events = reevaluate(state, { inVideo: true });
    expect(events.some((event) => event.type === "unlocked-by-rules")).toBe(true);
    expect(state.locked).toBe(false);
    expect(state.continuousMin).toBe(0);
    approx(state.watchedMin, 30);

    state.rules = { ...state.rules, H: 30 };
    const again = reevaluate(state, { inVideo: true });
    expect(again.some((event) => event.type === "lock")).toBe(true);
    expect(state.locked).toBe(true);
    expect(state.lockReason).toBe("hardcap");
  });

  test("tightening rules so watched time exceeds quota opens a quiz gate immediately", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 5);
    state.rules = { D: 5, S: 5, B: 5, H: 30, R: 10, T: 5 };
    const events = reevaluate(state, { inVideo: true });
    expect(events.some((event) => event.type === "gate-open")).toBe(true);
    expect(state.gateOpen).toBe(true);
    expect(state.stats.gateTriggers).toBe(1);
  });

  test("switching mode mid-day re-evaluates current state in both directions", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 10);
    expect(state.gateOpen).toBe(true);

    state.mode = "gentle";
    const toGentle = reevaluate(state, { inVideo: true });
    expect(toGentle.some((event) => event.type === "gate-closed")).toBe(true);
    expect(state.gateOpen).toBe(false);
    expect(state.gateSuspended).toBe(false);
    expect(state.locked).toBe(false);

    const rest = watch(state, 10);
    expect(lastEvent(rest)?.type).toBe("rest-start");
    expect(state.restActive).toBe(true);
    expect(state.stats.reminderCount).toBe(1);
    advance(state, 5, { watching: false });
    expect(state.restActive).toBe(false);
    const locked = watch(state, 10);
    expect(lastEvent(locked)?.type).toBe("lock");

    const gentle = createState({ clockMs: 0, mode: "gentle" });
    watch(gentle, 10);
    expect(gentle.restActive).toBe(true);
    gentle.mode = "challenge";
    const toChallenge = reevaluate(gentle, { inVideo: true });
    expect(toChallenge.some((event) => event.type === "gate-open")).toBe(true);
    expect(gentle.gateOpen).toBe(true);
    expect(gentle.restActive).toBe(false);
  });

  test("leaving video over 10 minutes resets continuous watch; 10 minutes or less resumes", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 5);
    leaveVideo(state);
    advance(state, 5, { watching: false });
    enterVideo(state);
    approx(state.continuousMin, 5);
    approx(state.watchedMin, 5);

    leaveVideo(state);
    advance(state, 11, { watching: false });
    enterVideo(state);
    expect(state.continuousMin).toBe(0);
    approx(state.watchedMin, 5);
    const events = watch(state, 5);
    expect(events.length).toBe(0);
    approx(state.continuousMin, 5);

    const gate = watch(state, 5);
    expect(lastEvent(gate)?.type).toBe("gate-open");
  });

  test("HOME suspends an open gate; re-entering video resumes it without a new trigger; rest choice behaves the same", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 10);
    leaveVideo(state);
    expect(state.gateOpen).toBe(false);
    expect(state.gateSuspended).toBe(true);

    advance(state, 20, { watching: false });
    const reenter = enterVideo(state);
    expect(reenter.some((event) => event.type === "gate-open")).toBe(true);
    expect(state.gateOpen).toBe(true);
    expect(state.stats.gateTriggers).toBe(1);
    answerCorrect(state);

    watch(state, 10);
    expect(state.gateOpen).toBe(true);
    chooseRest(state);
    expect(state.gateOpen).toBe(false);
    expect(state.gateSuspended).toBe(true);
    expect(state.locked).toBe(false);
    enterVideo(state);
    expect(state.gateOpen).toBe(true);
    expect(state.stats.gateTriggers).toBe(2);
  });

  test("leaving video while locked does not unlock; entering video reports locked again", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 10);
    answerCorrect(state);
    watch(state, 10);
    answerCorrect(state);
    watch(state, 10);
    expect(state.locked).toBe(true);
    leaveVideo(state);
    advance(state, 5, { watching: false });
    const events = enterVideo(state);
    expect(events.some((event) => event.type === "locked")).toBe(true);
    expect(state.locked).toBe(true);
    expect(state.gateOpen).toBe(false);
  });

  test("next-day reset clears child ledger, stats, lock, and unlock logs while keeping rules", () => {
    const state = createState({ clockMs: 0 });
    watch(state, 10);
    answerCorrect(state);
    activateBypass(state, 10);
    watch(state, 3);
    endBypass(state);
    const nextDay = 24 * 60 * 60000;
    resetDay(state, nextDay);
    expect(state.watchedMin).toBe(0);
    expect(state.continuousMin).toBe(0);
    expect(state.parentMin).toBe(0);
    expect(state.k).toBe(0);
    expect(state.locked).toBe(false);
    expect(state.gateOpen).toBe(false);
    expect(state.stats.gateTriggers).toBe(0);
    expect(state.stats.answerAttempts).toBe(0);
    expect(state.unlockLogs.length).toBe(0);
    expect(state.clockMs).toBe(nextDay);
    expect(state.rules.D).toBe(20);
  });

  test("hard cap equal to base quota grants no reward and does not misreport gain", () => {
    const state = createState({
      clockMs: 0,
      rules: { D: 10, S: 5, B: 10, H: 10, R: 10 },
    });
    const events = watch(state, 5);
    expect(lastEvent(events)?.type).toBe("gate-open");
    const correct = answerCorrect(state);
    expect(correct?.gain).toBe(0);
    expect(correct?.truncated).toBe(true);
    expect(correct?.remaining).toBe(5);
    const next = watch(state, 5);
    expect(lastEvent(next)?.type).toBe("lock");
    expect(state.locked).toBe(true);
  });
});
