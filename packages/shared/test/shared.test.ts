import { describe, expect, test } from "bun:test";

import {
  AGE_TIER_CHOICES,
  FACTORY_RULES,
  FREE_PRESETS,
  formatAnswerCorrectCopy,
  formatBypassBadge,
  formatCountdown,
  formatDateKey,
  formatHourMinute,
  formatLockCopy,
  formatModeRuleCardLine,
  formatQuestionReadAloud,
  formatRestCopy,
  formatRuleDescription,
  formatRuleSummary,
  formatTodayStatusCopy,
  formatWrongAnswerReadAloud,
  QUIZ_COPY,
  validateRules,
  validateUnlockDuration,
} from "../src";

describe("rule params and validation", () => {
  test("free presets share the factory hard cap", () => {
    expect(FACTORY_RULES).toEqual({ D: 20, S: 10, B: 10, H: 30, R: 10, T: 5 });
    expect(FREE_PRESETS.challenge).toEqual(FACTORY_RULES);
    expect(FREE_PRESETS.gentle).toEqual(FACTORY_RULES);
  });

  test("validates ranges, steps, inequalities, and warnings", () => {
    expect(validateRules(FACTORY_RULES).ok).toBe(true);
    expect(validateRules({ ...FACTORY_RULES, D: 22 }).errors[0]).toContain("5 分钟");
    expect(validateRules({ ...FACTORY_RULES, H: 5 }).ok).toBe(false);
    expect(validateRules({ ...FACTORY_RULES, S: 30, D: 20, H: 40 }).ok).toBe(false);
    expect(validateRules({ ...FACTORY_RULES, D: 40, H: 30 }).ok).toBe(false);
    const dEqualsH = validateRules({ ...FACTORY_RULES, D: 30, H: 30 });
    expect(dEqualsH.ok).toBe(true);
    expect(dEqualsH.warnings).toHaveLength(1);
    const rEqualsH = validateRules({ ...FACTORY_RULES, R: 30, H: 30 });
    expect(rEqualsH.ok).toBe(true);
    expect(rEqualsH.warnings[0]).toContain("提醒间隔");
  });

  test("unlock duration rules follow free presets and member range", () => {
    for (const minutes of [15, 30, 60]) {
      expect(validateUnlockDuration(minutes, false).ok).toBe(true);
    }
    expect(validateUnlockDuration(45, false).ok).toBe(false);
    expect(validateUnlockDuration(15, true).ok).toBe(true);
    expect(validateUnlockDuration(180, true).ok).toBe(true);
    expect(validateUnlockDuration(185, true).ok).toBe(false);
    expect(validateUnlockDuration(17, true).ok).toBe(false);
    expect(validateUnlockDuration(15.5, true).ok).toBe(false);
  });
});

describe("copy helpers", () => {
  test("formats rule summaries for both modes", () => {
    expect(formatRuleSummary("challenge", FACTORY_RULES)).toBe(
      "每天最多 30 分钟，每看 10 分钟答一题，答对加 10 分钟",
    );
    expect(formatRuleSummary("gentle", FACTORY_RULES)).toBe(
      "每天最多 30 分钟，每看 10 分钟休息 5 分钟",
    );
    expect(formatRuleDescription("challenge", FACTORY_RULES)).toBe(
      "每天先有 20 分钟，答对一题加 10 分钟，最多累计到 30 分钟。",
    );
    expect(formatRuleDescription("gentle", FACTORY_RULES)).toBe(
      "不答题。每看满 10 分钟进入 5 分钟休息倒计时，结束后自动继续；到 30 分钟当天停止。",
    );
    expect(formatModeRuleCardLine("challenge", FACTORY_RULES)).toBe("每看 10 分钟，答一题再继续");
    expect(formatModeRuleCardLine("gentle", FACTORY_RULES)).toBe("每看 10 分钟，休息 5 分钟");
  });

  test("formats today status with float tolerance and bypass copy", () => {
    const unlocked = formatTodayStatusCopy({
      watchedMinutes: 10.0000004,
      allowedMinutes: 30,
      hardCapMinutes: 30,
      locked: false,
    });
    expect(unlocked).toEqual({
      title: "今天已经看了",
      value: "10 分钟",
      primaryPill: "现在还能看 20 分钟",
      hardCapPill: "今天最多 30 分钟",
      bypassPill: null,
      locked: false,
      watchedMinutes: 10,
      remainingMinutes: 20,
    });

    const locked = formatTodayStatusCopy({
      watchedMinutes: 30,
      allowedMinutes: 30,
      hardCapMinutes: 30,
      locked: true,
    });
    expect(locked.title).toBe("今天已经看够了");
    expect(locked.primaryPill).toBe("今天已锁定 · 明天再来");

    const bypass = formatTodayStatusCopy({
      watchedMinutes: 30,
      allowedMinutes: 30,
      hardCapMinutes: 30,
      locked: false,
      bypass: { active: true, untilLabel: "20:30" },
    });
    expect(bypass.bypassPill).toBe("家长授权中 · 至 20:30");
    expect(bypass.primaryPill).toBe("孩子今日额度已用完");
  });

  test("formats answer feedback, lock copy, countdown, and rest copy", () => {
    expect(
      formatAnswerCorrectCopy({
        gainMinutes: 10,
        truncated: false,
        remainingMinutes: 20,
        hardCapMinutes: 30,
      }),
    ).toEqual({ kicker: "答对啦", title: "10 分钟到手！", subtitle: "现在还能看 20 分钟" });
    expect(
      formatAnswerCorrectCopy({
        gainMinutes: 0,
        truncated: true,
        remainingMinutes: 10,
        hardCapMinutes: 30,
      }).title,
    ).toBe("继续看吧，今天还剩 10 分钟");
    expect(formatLockCopy("bypass")).toEqual({
      tag: "家长授权结束啦",
      title: "今天已经看够啦，明天再来",
      detail: "如果今天有特别安排，可以请爸爸妈妈在手机上帮忙。",
    });
    expect(formatLockCopy("hardcap").tag).toBeNull();
    expect(formatCountdown(300)).toBe("05:00");
    expect(formatCountdown(0)).toBe("00:00");
    expect(formatCountdown(59.9)).toBe("00:59");
    expect(formatRestCopy(10, 299)).toEqual({
      title: "让眼睛休息一下",
      watchedLabel: "今天已经看了 10 分钟啦",
      countdown: "04:59",
      hint: "倒计时结束后会自动继续播放",
    });
    expect(formatBypassBadge("20:30")).toBe("家长授权中 · 至 20:30");
  });

  test("formats read-aloud scripts and local clock helpers", () => {
    expect(formatQuestionReadAloud("哪个是红色圆形？", ["红色圆形", "蓝色 圆形"])).toBe(
      "哪个是红色圆形？ 选项有：红色圆形，蓝色圆形。",
    );
    expect(formatWrongAnswerReadAloud("红色圆形", "红色的是圆形。")).toBe(
      "没关系，正确答案是红色圆形。红色的是圆形。",
    );
    expect(formatHourMinute(Date.parse("2026-12-20T12:30:00.000Z"), 480)).toBe("20:30");
    expect(formatHourMinute(Date.parse("2026-12-20T16:30:00.000Z"), -300)).toBe("11:30");
    expect(formatDateKey(Date.parse("2026-12-20T16:30:00.000Z"), 480)).toBe("2026-12-21");
    expect(AGE_TIER_CHOICES.map((choice) => choice.tier)).toEqual(["3-5", "6-8", "9-10"]);
    expect(QUIZ_COPY.gateKicker).toBe("到点啦，答一题继续看");
  });
});
