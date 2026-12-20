import type { LockReason, Mode, RuleParams } from "@quiz-pause/shared";

import {
  activateBypass,
  advance,
  answerCorrect,
  answerWrong,
  applyConfig,
  chooseRest,
  createState,
  endBypass,
  enterVideo,
  leaveVideo,
  lockState,
  reevaluate,
  resetDay,
  validateRules,
} from "./engine";
import { type EngineStateView, stateView } from "./snapshot";
import type { EngineState } from "./types";

export type VectorAction =
  | { action: "advance"; minutes: number; watching?: boolean; step?: number }
  | { action: "answerCorrect" }
  | { action: "answerWrong" }
  | { action: "chooseRest" }
  | { action: "leaveVideo" }
  | { action: "enterVideo" }
  | { action: "activateBypass"; minutes: number; initiator?: string }
  | { action: "endBypass" }
  | { action: "reevaluate"; inVideo?: boolean }
  | {
      action: "applyConfig";
      epoch: number;
      mode?: Mode;
      rules?: RuleParams;
      inVideo?: boolean;
    }
  | { action: "resetDay"; clockMs?: number }
  | { action: "validateRules"; rules: unknown }
  | { action: "lockState"; reason?: LockReason };

export interface VectorInitial {
  clockMs?: number;
  mode?: Mode;
  rules?: Partial<RuleParams>;
  configEpoch?: number;
}

export interface VectorStepExpectation {
  result: unknown;
  state: Partial<EngineStateView>;
}

export interface VectorStep {
  action: VectorAction;
  expect?: VectorStepExpectation;
}

export interface VectorCase {
  id: string;
  description: string;
  initial: VectorInitial;
  steps: VectorStep[];
}

export interface VectorFile {
  version: 1;
  tolerance: number;
  cases: VectorCase[];
}

export function initialStateForVector(initial: VectorInitial): EngineState {
  return createState({
    clockMs: initial.clockMs ?? 0,
    mode: initial.mode ?? "challenge",
    rules: initial.rules,
    configEpoch: initial.configEpoch ?? 0,
  });
}

export interface VectorActionResult {
  state: EngineState;
  result: unknown;
}

export function applyVectorAction(state: EngineState, action: VectorAction): VectorActionResult {
  switch (action.action) {
    case "advance":
      return {
        state,
        result: advance(state, action.minutes, {
          watching: action.watching,
          step: action.step,
        }),
      };
    case "answerCorrect":
      return { state, result: answerCorrect(state) };
    case "answerWrong":
      return { state, result: answerWrong(state) };
    case "chooseRest":
      return { state, result: chooseRest(state) };
    case "leaveVideo":
      return { state, result: leaveVideo(state) };
    case "enterVideo":
      return { state, result: enterVideo(state) };
    case "activateBypass":
      return {
        state,
        result: activateBypass(state, action.minutes, { initiator: action.initiator }),
      };
    case "endBypass":
      return { state, result: endBypass(state) };
    case "reevaluate":
      return { state, result: reevaluate(state, { inVideo: action.inVideo }) };
    case "applyConfig":
      return {
        state,
        result: applyConfig(
          state,
          { epoch: action.epoch, mode: action.mode, rules: action.rules },
          { inVideo: action.inVideo },
        ),
      };
    case "resetDay":
      resetDay(state, action.clockMs);
      return { state, result: null };
    case "validateRules":
      return { state, result: validateRules(action.rules) };
    case "lockState":
      lockState(state, action.reason);
      return { state, result: null };
  }
}

export function currentVectorState(state: EngineState): EngineStateView {
  return stateView(state);
}
