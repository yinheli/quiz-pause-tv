import type { LockReason, Mode, RuleParams } from "@quiz-pause/shared";

import { clean } from "./engine";
import type { EngineState, EngineStats, UnlockLog } from "./types";

export interface UnlockLogView {
  id: number;
  minutes: number;
  startClock: number;
  endClock: number | null;
  endedEarly: boolean;
  initiator: string;
}

export interface BypassView {
  active: boolean;
  startedAt: number;
  endsAt: number;
  minutes: number;
  logId: number;
}

export interface BypassSnapshotView {
  watchedMin: number;
  continuousMin: number;
  k: number;
  gateOpen: boolean;
  gateSuspended: boolean;
  locked: boolean;
  lockReason: LockReason | null;
  wrongStreak: number;
}

export interface EngineStateView {
  clockMs: number;
  mode: Mode;
  rules: RuleParams;
  configEpoch: number;
  watchedMin: number;
  continuousMin: number;
  parentMin: number;
  k: number;
  locked: boolean;
  lockReason: LockReason | null;
  gateOpen: boolean;
  gateSuspended: boolean;
  restActive: boolean;
  restEndsAt: number | null;
  wrongStreak: number;
  awaySince: number | null;
  bypass: BypassView | null;
  snapshot: BypassSnapshotView | null;
  unlockLogs: UnlockLogView[];
  stats: EngineStats;
  nextUnlockId: number;
}

function cleanNullable(value: number | null): number | null {
  return value === null ? null : clean(value);
}

function cleanUnlockLog(log: UnlockLog): UnlockLogView {
  return {
    id: log.id,
    minutes: clean(log.minutes),
    startClock: clean(log.startClock),
    endClock: cleanNullable(log.endClock),
    endedEarly: log.endedEarly,
    initiator: log.initiator,
  };
}

export function stateView(state: EngineState): EngineStateView {
  return {
    clockMs: clean(state.clockMs),
    mode: state.mode,
    rules: { ...state.rules },
    configEpoch: state.configEpoch,
    watchedMin: clean(state.watchedMin),
    continuousMin: clean(state.continuousMin),
    parentMin: clean(state.parentMin),
    k: state.k,
    locked: state.locked,
    lockReason: state.lockReason,
    gateOpen: state.gateOpen,
    gateSuspended: state.gateSuspended,
    restActive: state.restActive,
    restEndsAt: cleanNullable(state.restEndsAt),
    wrongStreak: state.wrongStreak,
    awaySince: cleanNullable(state.awaySince),
    bypass: state.bypass
      ? {
          active: state.bypass.active,
          startedAt: clean(state.bypass.startedAt),
          endsAt: clean(state.bypass.endsAt),
          minutes: clean(state.bypass.minutes),
          logId: state.bypass.logId,
        }
      : null,
    snapshot: state.snapshot
      ? {
          watchedMin: clean(state.snapshot.watchedMin),
          continuousMin: clean(state.snapshot.continuousMin),
          k: state.snapshot.k,
          gateOpen: state.snapshot.gateOpen,
          gateSuspended: state.snapshot.gateSuspended,
          locked: state.snapshot.locked,
          lockReason: state.snapshot.lockReason,
          wrongStreak: state.snapshot.wrongStreak,
        }
      : null,
    unlockLogs: state.unlockLogs.map(cleanUnlockLog),
    stats: { ...state.stats },
    nextUnlockId: state.nextUnlockId,
  };
}
