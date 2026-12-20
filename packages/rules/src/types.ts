import type { LockReason, Mode, RuleParams, RuleValidationResult } from "@quiz-pause/shared";

export interface EngineStats {
  gateTriggers: number;
  answerAttempts: number;
  correctAnswers: number;
  firstTryCorrect: number;
  rewardMinutes: number;
  reminderCount: number;
  lockEvents: number;
}

export interface UnlockLog {
  id: number;
  minutes: number;
  startClock: number;
  endClock: number | null;
  endedEarly: boolean;
  initiator: string;
}

export interface BypassSnapshot {
  watchedMin: number;
  continuousMin: number;
  k: number;
  gateOpen: boolean;
  gateSuspended: boolean;
  locked: boolean;
  lockReason: LockReason | null;
  wrongStreak: number;
}

export interface BypassState {
  active: boolean;
  startedAt: number;
  endsAt: number;
  minutes: number;
  logId: number;
}

export interface EngineState {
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
  bypass: BypassState | null;
  snapshot: BypassSnapshot | null;
  unlockLogs: UnlockLog[];
  stats: EngineStats;
  nextUnlockId: number;
}

export type EngineEvent =
  | { type: "gate-open" }
  | { type: "lock"; reason: LockReason }
  | {
      type: "rest-start";
      watchedMin: number;
      continuousMin: number;
      minutesLabel: number;
      restMinutes: number;
    }
  | { type: "rest-end" }
  | { type: "bypass-expired" }
  | { type: "locked" }
  | { type: "unlocked-by-rules" }
  | { type: "gate-closed" }
  | { type: "gate-pending" }
  | { type: "gate-suspended" }
  | { type: "bypass-ended"; locked: boolean }
  | { type: "left-video" };

export interface CreateStateOptions {
  clockMs?: number;
  mode?: Mode;
  rules?: Partial<RuleParams>;
  configEpoch?: number;
}

export interface AdvanceOptions {
  watching?: boolean;
  step?: number;
}

export interface AnswerWrongResult {
  wrongStreak: number;
  easyNext: boolean;
}

export interface AnswerCorrectResult {
  gain: number;
  truncated: boolean;
  remaining: number;
  allowed: number;
}

export interface RestChoiceResult {
  type: "gate-suspended";
}

export interface LeaveVideoResult {
  type: "left-video";
}

export interface ResolveBypassResult {
  type: "bypass-ended";
  locked: boolean;
}

export interface ActivateBypassOptions {
  initiator?: string;
}

export interface ActivateBypassResult {
  log: UnlockLog;
  extended: boolean;
  endsAt: number;
}

export interface ReevaluateOptions {
  inVideo?: boolean;
}

export interface ApplyConfigInput {
  epoch: number;
  mode?: Mode;
  rules?: RuleParams;
}

export type ApplyConfigReason = "applied" | "duplicate" | "stale" | "conflict" | "invalid";

export interface ApplyConfigResult {
  applied: boolean;
  epoch: number;
  events: EngineEvent[];
  validation: RuleValidationResult;
  reason: ApplyConfigReason;
}
