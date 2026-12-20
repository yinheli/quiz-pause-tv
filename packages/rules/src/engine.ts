import {
  FACTORY_RULES,
  type LockReason,
  type Mode,
  mergeRuleParams,
  RULE_FIELDS,
  RULE_RANGES,
  type RuleParams,
  validateRules,
} from "@quiz-pause/shared";
import type {
  ActivateBypassOptions,
  ActivateBypassResult,
  AdvanceOptions,
  AnswerCorrectResult,
  AnswerWrongResult,
  ApplyConfigInput,
  ApplyConfigResult,
  BypassSnapshot,
  CreateStateOptions,
  EngineEvent,
  EngineState,
  EngineStats,
  LeaveVideoResult,
  ReevaluateOptions,
  ResolveBypassResult,
  RestChoiceResult,
  UnlockLog,
} from "./types";

export const EPS = 1e-6;
export const MINUTE_MS = 60000;
export const STEP_MIN = 1 / 60;
export const RANGES = RULE_RANGES;
export const MAX_ADVANCE_STEPS = 200000;

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function clean(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

export function createStats(): EngineStats {
  return {
    gateTriggers: 0,
    answerAttempts: 0,
    correctAnswers: 0,
    firstTryCorrect: 0,
    rewardMinutes: 0,
    reminderCount: 0,
    lockEvents: 0,
  };
}

export function createState(options: CreateStateOptions = {}): EngineState {
  return {
    clockMs: options.clockMs ?? 0,
    mode: options.mode ?? "challenge",
    rules: mergeRuleParams(options.rules),
    configEpoch: options.configEpoch ?? 0,
    watchedMin: 0,
    continuousMin: 0,
    parentMin: 0,
    k: 0,
    locked: false,
    lockReason: null,
    gateOpen: false,
    gateSuspended: false,
    restActive: false,
    restEndsAt: null,
    wrongStreak: 0,
    awaySince: null,
    bypass: null,
    snapshot: null,
    unlockLogs: [],
    stats: createStats(),
    nextUnlockId: 1,
  };
}

export function maxAllowedMinutes(state: EngineState): number {
  if (state.mode === "gentle") return Math.max(0, state.rules.H);
  return Math.max(0, Math.min(state.rules.D + state.k * state.rules.B, state.rules.H));
}

export function remainingMinutes(state: EngineState): number {
  return Math.max(0, maxAllowedMinutes(state) - state.watchedMin);
}

export function isQuotaExhausted(state: EngineState): boolean {
  return (
    state.watchedMin >= state.rules.H - EPS || state.watchedMin >= maxAllowedMinutes(state) - EPS
  );
}

function lock(state: EngineState, reason: LockReason = "hardcap"): void {
  if (!state.locked) state.stats.lockEvents += 1;
  state.locked = true;
  state.lockReason = reason;
  state.gateOpen = false;
  state.gateSuspended = false;
  state.restActive = false;
  state.restEndsAt = null;
  state.wrongStreak = 0;
}

export function lockState(state: EngineState, reason: LockReason = "hardcap"): void {
  lock(state, reason);
}

function openGate(state: EngineState): void {
  if (state.gateOpen) return;
  state.gateOpen = true;
  state.gateSuspended = false;
  state.wrongStreak = 0;
  state.stats.gateTriggers += 1;
}

function addChildWatch(state: EngineState, dt: number): EngineEvent | null {
  const previousContinuous = state.continuousMin;
  state.watchedMin += dt;
  state.continuousMin += dt;

  if (state.mode === "gentle") {
    if (state.watchedMin >= state.rules.H - EPS) {
      lock(state, "hardcap");
      return { type: "lock", reason: "hardcap" };
    }
    const interval = state.rules.R;
    const before = Math.floor((previousContinuous + EPS) / interval);
    const after = Math.floor((state.continuousMin + EPS) / interval);
    if (after > before) {
      state.stats.reminderCount += 1;
      const restMinutes = Math.max(0, state.rules.T);
      state.restActive = true;
      state.restEndsAt = state.clockMs + restMinutes * MINUTE_MS;
      return {
        type: "rest-start",
        watchedMin: state.watchedMin,
        continuousMin: state.continuousMin,
        minutesLabel: Math.max(1, Math.floor(state.watchedMin + EPS)),
        restMinutes,
      };
    }
    return null;
  }

  if (state.watchedMin >= state.rules.H - EPS) {
    lock(state, "hardcap");
    return { type: "lock", reason: "hardcap" };
  }
  const allowed = maxAllowedMinutes(state);
  if (state.watchedMin >= allowed - EPS || state.continuousMin >= state.rules.S - EPS) {
    openGate(state);
    return { type: "gate-open" };
  }
  return null;
}

export function advance(
  state: EngineState,
  minutes: number,
  options: AdvanceOptions = {},
): EngineEvent[] {
  const watching = Boolean(options.watching);
  const step = options.step ?? STEP_MIN;
  const events: EngineEvent[] = [];
  let remaining = Math.max(0, Number(minutes) || 0);
  let guard = 0;

  while (remaining > 1e-9 && guard < MAX_ADVANCE_STEPS) {
    guard += 1;
    const dt = Math.min(step, remaining);
    state.clockMs += dt * MINUTE_MS;
    remaining -= dt;

    if (state.bypass?.active && state.clockMs + 0.001 >= state.bypass.endsAt) {
      if (watching) {
        const overshootMinutes = Math.max(0, state.clockMs - state.bypass.endsAt) / MINUTE_MS;
        state.parentMin += Math.max(0, dt - overshootMinutes);
      }
      state.clockMs = state.bypass.endsAt;
      resolveBypass(state, false);
      events.push({ type: "bypass-expired" });
      return events;
    }

    if (
      state.restActive &&
      state.restEndsAt !== null &&
      state.clockMs + 0.001 >= state.restEndsAt
    ) {
      state.clockMs = state.restEndsAt;
      state.restActive = false;
      state.restEndsAt = null;
      state.continuousMin = 0;
      events.push({ type: "rest-end" });
      return events;
    }

    if (!watching) continue;

    if (state.bypass?.active) {
      state.parentMin += dt;
      continue;
    }
    if (state.restActive || state.locked || state.gateOpen || state.gateSuspended) continue;

    const event = addChildWatch(state, dt);
    if (event) {
      events.push(event);
      if (event.type === "lock" || event.type === "gate-open" || event.type === "rest-start") {
        return events;
      }
    }
  }
  return events;
}

export function answerWrong(state: EngineState): AnswerWrongResult | null {
  if (state.mode !== "challenge" || !state.gateOpen) return null;
  state.stats.answerAttempts += 1;
  state.wrongStreak += 1;
  return { wrongStreak: state.wrongStreak, easyNext: state.wrongStreak >= 2 };
}

export function answerCorrect(state: EngineState): AnswerCorrectResult | null {
  if (state.mode !== "challenge" || !state.gateOpen) return null;
  const oldAllowed = maxAllowedMinutes(state);
  state.stats.answerAttempts += 1;
  state.stats.correctAnswers += 1;
  if (state.wrongStreak === 0) state.stats.firstTryCorrect += 1;
  state.k += 1;
  const newAllowed = maxAllowedMinutes(state);
  const gain = Math.max(0, newAllowed - oldAllowed);
  state.stats.rewardMinutes += gain;
  state.continuousMin = 0;
  state.gateOpen = false;
  state.gateSuspended = false;
  state.wrongStreak = 0;
  return {
    gain,
    truncated: gain < state.rules.B,
    remaining: clean(Math.max(0, newAllowed - state.watchedMin)),
    allowed: newAllowed,
  };
}

export function chooseRest(state: EngineState): RestChoiceResult | null {
  if (!state.gateOpen) return null;
  state.gateOpen = false;
  state.gateSuspended = true;
  state.wrongStreak = 0;
  return { type: "gate-suspended" };
}

export function leaveVideo(state: EngineState): LeaveVideoResult {
  if (state.bypass?.active) {
    if (state.awaySince === null) state.awaySince = state.clockMs;
    return { type: "left-video" };
  }
  if (state.gateOpen) {
    state.gateOpen = false;
    state.gateSuspended = true;
    state.wrongStreak = 0;
  }
  if (!state.locked && state.awaySince === null) {
    state.awaySince = state.clockMs;
  }
  return { type: "left-video" };
}

export function enterVideo(state: EngineState): EngineEvent[] {
  const events: EngineEvent[] = [];
  if (state.bypass?.active) {
    state.awaySince = null;
    return events;
  }
  if (state.gateOpen) {
    state.awaySince = null;
    events.push({ type: "gate-open" });
    return events;
  }
  if (state.gateSuspended) {
    state.gateSuspended = false;
    state.gateOpen = true;
    state.wrongStreak = 0;
    state.awaySince = null;
    events.push({ type: "gate-open" });
    return events;
  }
  if (state.awaySince !== null) {
    const awayMinutes = (state.clockMs - state.awaySince) / MINUTE_MS;
    if (awayMinutes > 10) state.continuousMin = 0;
    state.awaySince = null;
  }
  if (state.locked) {
    events.push({ type: "locked" });
  }
  return events;
}

function resolveBypass(state: EngineState, early: boolean): ResolveBypassResult | null {
  const bypass = state.bypass;
  if (!bypass?.active) return null;
  const snapshot: BypassSnapshot | null = state.snapshot;
  const endClock = early ? state.clockMs : bypass.endsAt;
  if (!early) state.clockMs = Math.max(state.clockMs, bypass.endsAt);
  const log = state.unlockLogs.find((entry) => entry.id === bypass.logId);
  if (log) {
    log.endClock = endClock;
    log.endedEarly = Boolean(early) && endClock < bypass.endsAt - 1000;
  }
  state.bypass = null;
  state.snapshot = null;

  if (isQuotaExhausted(state)) {
    lock(state, "bypass");
    return { type: "bypass-ended", locked: true };
  }

  state.locked = false;
  state.lockReason = null;
  state.restActive = false;
  state.restEndsAt = null;
  if (snapshot && (snapshot.gateOpen || snapshot.gateSuspended)) {
    state.gateOpen = snapshot.gateOpen;
    state.gateSuspended = !snapshot.gateOpen;
  } else {
    state.gateOpen = false;
    state.gateSuspended = false;
  }
  state.wrongStreak = 0;
  return { type: "bypass-ended", locked: false };
}

export function activateBypass(
  state: EngineState,
  minutes: number,
  options: ActivateBypassOptions = {},
): ActivateBypassResult {
  if (!state.bypass?.active) {
    const logId = state.nextUnlockId;
    state.nextUnlockId += 1;
    const start = state.clockMs;
    const log: UnlockLog = {
      id: logId,
      minutes,
      startClock: start,
      endClock: null,
      endedEarly: false,
      initiator: options.initiator ?? "parent",
    };
    state.unlockLogs.push(log);
    if (state.restActive) {
      state.restActive = false;
      state.restEndsAt = null;
      state.continuousMin = 0;
    }
    state.snapshot = {
      watchedMin: state.watchedMin,
      continuousMin: state.continuousMin,
      k: state.k,
      gateOpen: state.gateOpen,
      gateSuspended: state.gateSuspended,
      locked: state.locked,
      lockReason: state.lockReason,
      wrongStreak: state.wrongStreak,
    };
    state.bypass = {
      active: true,
      startedAt: start,
      endsAt: start + minutes * MINUTE_MS,
      minutes,
      logId,
    };
    state.gateOpen = false;
    state.gateSuspended = false;
    state.locked = false;
    state.lockReason = null;
    state.awaySince = null;
    return { log, extended: false, endsAt: state.bypass.endsAt };
  }

  state.bypass.endsAt += minutes * MINUTE_MS;
  state.bypass.minutes += minutes;
  const activeLog = state.unlockLogs.find((entry) => entry.id === state.bypass?.logId);
  if (!activeLog) throw new Error("active bypass log missing");
  activeLog.minutes += minutes;
  return { log: activeLog, extended: true, endsAt: state.bypass.endsAt };
}

export function endBypass(state: EngineState): ResolveBypassResult | null {
  if (!state.bypass?.active) return null;
  return resolveBypass(state, true);
}

export function reevaluate(state: EngineState, options: ReevaluateOptions = {}): EngineEvent[] {
  const events: EngineEvent[] = [];
  if (state.bypass?.active) return events;
  const rules = state.rules;

  if (state.mode !== "gentle") {
    state.restActive = false;
    state.restEndsAt = null;
  }

  if (state.locked) {
    const canUnlock =
      state.mode === "challenge" ? !isQuotaExhausted(state) : state.watchedMin < rules.H - EPS;
    if (!canUnlock) return events;
    state.locked = false;
    state.lockReason = null;
    state.continuousMin = 0;
    events.push({ type: "unlocked-by-rules" });
  }

  if (state.mode === "gentle") {
    if (state.gateOpen || state.gateSuspended) {
      state.gateOpen = false;
      state.gateSuspended = false;
      state.wrongStreak = 0;
      events.push({ type: "gate-closed" });
    }
    if (state.watchedMin >= rules.H - EPS) {
      lock(state, "hardcap");
      events.push({ type: "lock", reason: "hardcap" });
    }
    return events;
  }

  if (state.watchedMin >= rules.H - EPS) {
    lock(state, "hardcap");
    events.push({ type: "lock", reason: "hardcap" });
    return events;
  }

  const shouldGate =
    state.watchedMin >= maxAllowedMinutes(state) - EPS || state.continuousMin >= rules.S - EPS;
  if (shouldGate) {
    if (state.gateOpen) {
      return events;
    }
    if (state.gateSuspended) {
      return events;
    }
    if (options.inVideo) {
      openGate(state);
      events.push({ type: "gate-open" });
    } else {
      state.gateSuspended = true;
      events.push({ type: "gate-pending" });
    }
  }
  return events;
}

function sameRuleValues(a: RuleParams, b: RuleParams): boolean {
  return RULE_FIELDS.every((field) => a[field] === b[field]);
}

export function applyConfig(
  state: EngineState,
  input: ApplyConfigInput,
  options: ReevaluateOptions = {},
): ApplyConfigResult {
  const invalidValidation = validateRules(input.rules ?? state.rules);
  if (!invalidValidation.ok) {
    return {
      applied: false,
      epoch: state.configEpoch,
      events: [],
      validation: invalidValidation,
      reason: "invalid",
    };
  }
  if (input.epoch < state.configEpoch) {
    return {
      applied: false,
      epoch: state.configEpoch,
      events: [],
      validation: invalidValidation,
      reason: "stale",
    };
  }
  const nextMode = input.mode ?? state.mode;
  const nextRules = mergeRuleParams(input.rules ?? state.rules);
  const sameConfig = nextMode === state.mode && sameRuleValues(nextRules, state.rules);

  if (input.epoch === state.configEpoch) {
    return {
      applied: false,
      epoch: state.configEpoch,
      events: [],
      validation: invalidValidation,
      reason: sameConfig ? "duplicate" : "conflict",
    };
  }

  state.mode = nextMode;
  state.rules = nextRules;
  state.configEpoch = input.epoch;
  if (sameConfig) {
    return {
      applied: true,
      epoch: state.configEpoch,
      events: [],
      validation: invalidValidation,
      reason: "applied",
    };
  }
  const events = reevaluate(state, options);
  return {
    applied: true,
    epoch: state.configEpoch,
    events,
    validation: invalidValidation,
    reason: "applied",
  };
}

export function resetDay(state: EngineState, newClockMs?: number): void {
  state.watchedMin = 0;
  state.continuousMin = 0;
  state.parentMin = 0;
  state.k = 0;
  state.locked = false;
  state.lockReason = null;
  state.gateOpen = false;
  state.gateSuspended = false;
  state.restActive = false;
  state.restEndsAt = null;
  state.wrongStreak = 0;
  state.awaySince = null;
  state.stats = createStats();
  if (state.bypass?.active) {
    state.snapshot = {
      watchedMin: 0,
      continuousMin: 0,
      k: 0,
      gateOpen: false,
      gateSuspended: false,
      locked: false,
      lockReason: null,
      wrongStreak: 0,
    };
  } else {
    state.bypass = null;
    state.snapshot = null;
    state.unlockLogs = [];
  }
  if (newClockMs !== undefined) state.clockMs = newClockMs;
}

export type { LockReason, Mode, RuleParams };
export { FACTORY_RULES, validateRules };
