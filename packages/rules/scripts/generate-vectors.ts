import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  applyVectorAction,
  clean,
  currentVectorState,
  FACTORY_RULES,
  initialStateForVector,
  MINUTE_MS,
  type VectorAction,
  type VectorCase,
  type VectorFile,
  type VectorInitial,
} from "../src";

const TOLERANCE = 1e-6;

interface CaseSpec {
  id: string;
  description: string;
  initial?: VectorInitial;
  actions: VectorAction[];
}

function cleanJson(value: unknown): unknown {
  if (typeof value === "number") return clean(value);
  if (Array.isArray(value)) return value.map(cleanJson);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      out[key] = cleanJson(entry);
    }
    return out;
  }
  return value === undefined ? null : value;
}

function buildCase(spec: CaseSpec): VectorCase {
  const normalizedInitial: VectorInitial = {
    clockMs: spec.initial?.clockMs ?? 0,
    mode: spec.initial?.mode ?? "challenge",
    rules: { ...FACTORY_RULES, ...(spec.initial?.rules ?? {}) },
    configEpoch: spec.initial?.configEpoch ?? 0,
  };
  const state = initialStateForVector(normalizedInitial);
  const steps = spec.actions.map((action) => {
    const outcome = applyVectorAction(state, action);
    return {
      action,
      expect: {
        result: cleanJson(outcome.result),
        state: currentVectorState(state),
      },
    };
  });
  return {
    id: spec.id,
    description: spec.description,
    initial: normalizedInitial,
    steps,
  };
}

function writeVectorFile(name: string, specs: CaseSpec[]): void {
  const file: VectorFile = {
    version: 1,
    tolerance: TOLERANCE,
    cases: specs.map(buildCase),
  };
  const directory = resolve(import.meta.dir, "../vectors");
  mkdirSync(directory, { recursive: true });
  writeFileSync(resolve(directory, name), `${JSON.stringify(file, null, 2)}\n`, "utf8");
}

const challengeCases: CaseSpec[] = [
  {
    id: "challenge-main-loop",
    description: "20/10/10/30 默认挑战模式完整主循环：10 分钟弹题、答对加时、奖励截断、30 分钟锁定",
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "answerCorrect" },
      { action: "advance", minutes: 10, watching: true },
      { action: "answerCorrect" },
      { action: "advance", minutes: 10, watching: true },
    ],
  },
  {
    id: "challenge-wrong-then-easy",
    description: "答错不扣时不锁定；连续两次提示简单题；第三次答对正常加时",
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "answerWrong" },
      { action: "answerWrong" },
      { action: "advance", minutes: 5, watching: true },
      { action: "answerCorrect" },
      { action: "advance", minutes: 5, watching: true },
    ],
  },
  {
    id: "challenge-quota-gate-before-continuous",
    description: "额度耗尽早于单次连续上限时也弹题；答对后继续受单次上限约束",
    initial: { rules: { D: 5, S: 10, B: 5, H: 20 } },
    actions: [
      { action: "advance", minutes: 5, watching: true },
      { action: "answerCorrect" },
      { action: "advance", minutes: 5, watching: true },
      { action: "answerWrong" },
      { action: "answerCorrect" },
      { action: "advance", minutes: 10, watching: true },
    ],
  },
  {
    id: "challenge-hardcap-equals-base",
    description: "D = H 时答对没有新增时长，不误报奖励；达到上限直接锁定",
    initial: { rules: { D: 10, S: 5, B: 10, H: 10 } },
    actions: [
      { action: "advance", minutes: 5, watching: true },
      { action: "answerCorrect" },
      { action: "advance", minutes: 5, watching: true },
    ],
  },
  {
    id: "challenge-rest-choice-and-home",
    description: "先休息一下挂起门禁；重新进入视频直接回到门禁；按 HOME 同样挂起",
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "chooseRest" },
      { action: "enterVideo" },
      { action: "leaveVideo" },
      { action: "advance", minutes: 15, watching: false },
      { action: "enterVideo" },
    ],
  },
  {
    id: "challenge-leave-short-vs-long",
    description: "离开 10 分钟内续接连续观看；超过 10 分钟连续观看归零",
    actions: [
      { action: "advance", minutes: 5, watching: true },
      { action: "leaveVideo" },
      { action: "advance", minutes: 5, watching: false },
      { action: "enterVideo" },
      { action: "leaveVideo" },
      { action: "advance", minutes: 11, watching: false },
      { action: "enterVideo" },
      { action: "advance", minutes: 5, watching: true },
      { action: "advance", minutes: 5, watching: true },
    ],
  },
  {
    id: "challenge-locked-leave-enter",
    description: "锁定后离开视频不解锁；重新进入视频立即回到锁定",
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "answerCorrect" },
      { action: "advance", minutes: 10, watching: true },
      { action: "answerCorrect" },
      { action: "advance", minutes: 10, watching: true },
      { action: "leaveVideo" },
      { action: "advance", minutes: 5, watching: false },
      { action: "enterVideo" },
    ],
  },
  {
    id: "challenge-answer-without-gate",
    description: "未弹题时提交答案或选择休息都无效，不计入统计",
    actions: [
      { action: "answerCorrect" },
      { action: "answerWrong" },
      { action: "chooseRest" },
      { action: "enterVideo" },
    ],
  },
  {
    id: "challenge-reenter-open-gate",
    description: "门禁已打开时进入视频不重复计数触发次数",
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "enterVideo" },
      { action: "leaveVideo" },
      { action: "enterVideo" },
    ],
  },
];

const gentleCases: CaseSpec[] = [
  {
    id: "gentle-default-loop",
    description: "温馨提醒默认 10/5/30：每 10 分钟休息 5 分钟，30 分钟锁定且不出题",
    initial: { mode: "gentle" },
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "advance", minutes: 2, watching: false },
      { action: "advance", minutes: 3.1, watching: false },
      { action: "advance", minutes: 10, watching: true },
      { action: "advance", minutes: 5, watching: false },
      { action: "advance", minutes: 10, watching: true },
    ],
  },
  {
    id: "gentle-custom-rest-duration",
    description: "自定义休息时间 T=10；倒计时期间不累计观看",
    initial: { mode: "gentle", rules: { T: 10 } },
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "advance", minutes: 9.9, watching: false },
      { action: "advance", minutes: 0.2, watching: false },
    ],
  },
  {
    id: "gentle-rest-across-home",
    description:
      "休息期间按 HOME 离开，倒计时继续；重新进入视频仍显示剩余倒计时，结束后自动继续并归零连续观看",
    initial: { mode: "gentle" },
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "leaveVideo" },
      { action: "advance", minutes: 2, watching: false },
      { action: "enterVideo" },
      { action: "advance", minutes: 3, watching: true },
    ],
  },
  {
    id: "gentle-rest-expires-away",
    description: "离开视频期间休息倒计时结束；返回后按正常规则继续",
    initial: { mode: "gentle" },
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "leaveVideo" },
      { action: "advance", minutes: 6, watching: false },
      { action: "enterVideo" },
      { action: "advance", minutes: 5, watching: true },
    ],
  },
  {
    id: "gentle-hardcap-on-interval-boundary",
    description: "自定义 R=5、H=10：第一次休息后，达到硬上限优先于新一次休息",
    initial: { mode: "gentle", rules: { R: 5, T: 5, H: 10 } },
    actions: [
      { action: "advance", minutes: 5, watching: true },
      { action: "advance", minutes: 5, watching: false },
      { action: "advance", minutes: 5, watching: true },
    ],
  },
  {
    id: "gentle-r-equals-h-warning",
    description: "R = H 仅警告；到达 H 直接锁定，不触发休息",
    initial: { mode: "gentle", rules: { D: 10, S: 5, B: 5, H: 15, R: 15, T: 5 } },
    actions: [
      {
        action: "validateRules",
        rules: { ...FACTORY_RULES, D: 10, S: 5, B: 5, H: 15, R: 15, T: 5 },
      },
      { action: "advance", minutes: 15, watching: true },
    ],
  },
  {
    id: "gentle-to-challenge-mode-switch",
    description: "温馨模式休息中切回挑战模式立即重新判定并弹出答题门禁",
    initial: { mode: "gentle" },
    actions: [
      { action: "advance", minutes: 10, watching: true },
      {
        action: "applyConfig",
        epoch: 1,
        mode: "challenge",
        rules: { ...FACTORY_RULES },
        inVideo: true,
      },
      { action: "advance", minutes: 5, watching: true },
    ],
  },
];

const bypassCases: CaseSpec[] = [
  {
    id: "bypass-expiry-after-lock",
    description: "硬上限锁定后家长临时解除；授权期间单独计时；到期额度已用尽时以 bypass 原因锁定",
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "answerCorrect" },
      { action: "advance", minutes: 10, watching: true },
      { action: "answerCorrect" },
      { action: "advance", minutes: 10, watching: true },
      { action: "activateBypass", minutes: 30 },
      { action: "advance", minutes: 15, watching: true },
      { action: "advance", minutes: 15, watching: true },
    ],
  },
  {
    id: "bypass-restores-quiz-gate",
    description: "答题门禁期间开启授权；到期后恢复原门禁，答对仍只计一次触发",
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "activateBypass", minutes: 30 },
      { action: "advance", minutes: 10, watching: true },
      { action: "endBypass" },
      { action: "answerCorrect" },
    ],
  },
  {
    id: "bypass-expiry-quota-exhausted-below-hardcap",
    description: "额度耗尽但未到硬上限时，授权到期同样立即锁定",
    initial: { rules: { D: 10, S: 10, B: 5, H: 20 } },
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "answerCorrect" },
      { action: "advance", minutes: 5, watching: true },
      { action: "activateBypass", minutes: 30 },
      { action: "advance", minutes: 30, watching: true },
    ],
  },
  {
    id: "bypass-normal-resume",
    description: "原状态无门禁且额度充足时，授权到期后从原连续计时继续",
    actions: [
      { action: "advance", minutes: 5, watching: true },
      { action: "activateBypass", minutes: 10 },
      { action: "advance", minutes: 10, watching: true },
      { action: "advance", minutes: 5, watching: true },
    ],
  },
  {
    id: "bypass-extend",
    description: "延长授权累加同一解除记录的分钟数与结束时间，并按总时长到期",
    actions: [
      { action: "advance", minutes: 5, watching: true },
      { action: "activateBypass", minutes: 10 },
      { action: "advance", minutes: 4, watching: true },
      { action: "activateBypass", minutes: 5 },
      { action: "advance", minutes: 10, watching: true },
      { action: "advance", minutes: 1.5, watching: true },
    ],
  },
  {
    id: "bypass-cancels-rest",
    description: "温馨模式休息中开启授权立即取消休息并恢复观看，连续计时归零",
    initial: { mode: "gentle" },
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "activateBypass", minutes: 30 },
      { action: "advance", minutes: 5, watching: true },
      { action: "endBypass" },
    ],
  },
  {
    id: "bypass-expiry-while-away",
    description: "授权期间离开视频，到期复查发现额度耗尽则锁定，下次进入视频才显示锁定",
    initial: { rules: { D: 5, S: 10, B: 5, H: 20 } },
    actions: [
      { action: "advance", minutes: 5, watching: true },
      { action: "activateBypass", minutes: 10 },
      { action: "leaveVideo" },
      { action: "advance", minutes: 10, watching: false },
      { action: "enterVideo" },
    ],
  },
  {
    id: "bypass-early-end",
    description: "提前结束授权恢复先前状态并标记 endedEarly",
    actions: [
      { action: "advance", minutes: 5, watching: true },
      { action: "activateBypass", minutes: 30 },
      { action: "advance", minutes: 4, watching: true },
      { action: "endBypass" },
      { action: "endBypass" },
    ],
  },
  {
    id: "bypass-cross-day",
    description: "家长授权跨过 00:00 继续到自身结束；次日儿童账本与家长授权时长重置",
    initial: { clockMs: (23 * 60 + 40) * MINUTE_MS, configEpoch: 3 },
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "activateBypass", minutes: 30 },
      { action: "resetDay", clockMs: 24 * 60 * MINUTE_MS },
      { action: "advance", minutes: 10, watching: true },
      { action: "advance", minutes: 10, watching: true },
    ],
  },
];

const configCases: CaseSpec[] = [
  {
    id: "validate-default",
    description: "出厂默认规则通过校验",
    actions: [{ action: "validateRules", rules: { ...FACTORY_RULES } }],
  },
  {
    id: "validate-step-and-range",
    description: "步进非 5 分钟与超出范围均报错",
    actions: [
      { action: "validateRules", rules: { ...FACTORY_RULES, D: 22 } },
      { action: "validateRules", rules: { ...FACTORY_RULES, H: 5 } },
      { action: "validateRules", rules: { ...FACTORY_RULES, T: 3 } },
    ],
  },
  {
    id: "validate-inequalities",
    description: "S > D 与 D > H 报错；D = H 与 R >= H 只警告",
    actions: [
      { action: "validateRules", rules: { ...FACTORY_RULES, S: 30, D: 20, H: 40 } },
      { action: "validateRules", rules: { ...FACTORY_RULES, D: 40, S: 10, H: 30 } },
      { action: "validateRules", rules: { ...FACTORY_RULES, D: 30, S: 10, H: 30 } },
      { action: "validateRules", rules: { ...FACTORY_RULES, R: 30, H: 30 } },
    ],
  },
  {
    id: "validate-missing-and-type",
    description: "缺少字段或字段不是数字时逐项报错",
    actions: [
      { action: "validateRules", rules: {} },
      { action: "validateRules", rules: { ...FACTORY_RULES, S: "10" } },
    ],
  },
  {
    id: "rules-change-unlock-then-relock",
    description: "提高硬上限解除锁定并归零连续观看；重新收紧立即锁定",
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "answerCorrect" },
      { action: "advance", minutes: 10, watching: true },
      { action: "answerCorrect" },
      { action: "advance", minutes: 10, watching: true },
      {
        action: "applyConfig",
        epoch: 1,
        mode: "challenge",
        rules: { ...FACTORY_RULES, H: 40 },
        inVideo: true,
      },
      {
        action: "applyConfig",
        epoch: 2,
        mode: "challenge",
        rules: { ...FACTORY_RULES, H: 30 },
        inVideo: true,
      },
    ],
  },
  {
    id: "rules-tighten-opens-gate",
    description: "修改规则使已看时长超过新额度时立即弹题",
    actions: [
      { action: "advance", minutes: 5, watching: true },
      {
        action: "applyConfig",
        epoch: 1,
        mode: "challenge",
        rules: { D: 5, S: 5, B: 5, H: 30, R: 10, T: 5 },
        inVideo: true,
      },
      { action: "advance", minutes: 1, watching: true },
    ],
  },
  {
    id: "rules-pending-outside-video",
    description: "不在视频内修改规则只挂起待弹题；进入视频立即回到门禁",
    actions: [
      { action: "advance", minutes: 5, watching: true },
      {
        action: "applyConfig",
        epoch: 1,
        mode: "challenge",
        rules: { D: 5, S: 5, B: 5, H: 30, R: 10, T: 5 },
        inVideo: false,
      },
      { action: "enterVideo" },
    ],
  },
  {
    id: "apply-config-epoch-semantics",
    description: "applyConfig 只接受更新 epoch：忽略重复/冲突/过期，非法规则不生效",
    actions: [
      { action: "advance", minutes: 10, watching: true },
      {
        action: "applyConfig",
        epoch: 1,
        mode: "gentle",
        rules: { ...FACTORY_RULES },
        inVideo: true,
      },
      { action: "applyConfig", epoch: 1, mode: "gentle", rules: { ...FACTORY_RULES } },
      { action: "applyConfig", epoch: 1, mode: "challenge", rules: { ...FACTORY_RULES } },
      { action: "applyConfig", epoch: 0, mode: "challenge", rules: { ...FACTORY_RULES } },
      {
        action: "applyConfig",
        epoch: 2,
        mode: "challenge",
        rules: { ...FACTORY_RULES, D: 22 },
      },
      {
        action: "applyConfig",
        epoch: 2,
        mode: "challenge",
        rules: { D: 10, S: 10, B: 5, H: 10, R: 10, T: 5 },
        inVideo: true,
      },
    ],
  },
  {
    id: "mode-switch-challenge-to-gentle",
    description: "挑战门禁中切到温馨模式关闭门禁；继续观看每 10 分钟进入休息",
    actions: [
      { action: "advance", minutes: 10, watching: true },
      {
        action: "applyConfig",
        epoch: 1,
        mode: "gentle",
        rules: { ...FACTORY_RULES },
        inVideo: true,
      },
      { action: "advance", minutes: 10, watching: true },
      { action: "advance", minutes: 5, watching: false },
      { action: "advance", minutes: 10, watching: true },
    ],
  },
  {
    id: "apply-config-newer-epoch-same-config",
    description: "仅 epoch 更新的同配置快照只推进 epoch，不重复触发事件",
    initial: { configEpoch: 1 },
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "applyConfig", epoch: 2, mode: "challenge", rules: { ...FACTORY_RULES } },
      { action: "answerCorrect" },
    ],
  },
  {
    id: "reset-day-clears-and-keeps-epoch",
    description: "次日重置清空儿童账本、统计、解除记录与连续计时，保留规则与 configEpoch",
    initial: { configEpoch: 5 },
    actions: [
      { action: "advance", minutes: 10, watching: true },
      { action: "answerCorrect" },
      { action: "activateBypass", minutes: 10 },
      { action: "advance", minutes: 3, watching: true },
      { action: "endBypass" },
      { action: "resetDay", clockMs: 24 * 60 * MINUTE_MS },
    ],
  },
];

writeVectorFile("challenge.json", challengeCases);
writeVectorFile("gentle.json", gentleCases);
writeVectorFile("bypass.json", bypassCases);
writeVectorFile("config.json", configCases);
