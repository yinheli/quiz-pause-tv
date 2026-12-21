package com.quizpause.tv

import com.quizpause.tv.core.BindingCopy
import com.quizpause.tv.core.FACTORY_RULES
import com.quizpause.tv.core.LockCopyText
import com.quizpause.tv.core.QuizCopy
import com.quizpause.tv.core.displayRemainingMinutes
import com.quizpause.tv.core.displayWatchedMinutes
import com.quizpause.tv.core.formatAnswerCorrectCopy
import com.quizpause.tv.core.formatBypassBadge
import com.quizpause.tv.core.formatCountdown
import com.quizpause.tv.core.formatDateKey
import com.quizpause.tv.core.formatHourMinute
import com.quizpause.tv.core.formatLockCopy
import com.quizpause.tv.core.formatModeRuleCardLine
import com.quizpause.tv.core.formatParentLockCopy
import com.quizpause.tv.core.formatPairCode
import com.quizpause.tv.core.formatQuestionReadAloud
import com.quizpause.tv.core.formatRestCopy
import com.quizpause.tv.core.formatRuleDescription
import com.quizpause.tv.core.formatRuleSummary
import com.quizpause.tv.core.formatTodayStatusCopy
import com.quizpause.tv.core.formatWrongAnswerReadAloud
import com.quizpause.tv.core.ageTierLabel
import com.quizpause.tv.core.validateRules
import com.quizpause.tv.core.validateUnlockDuration
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CopyTest {
    @Test
    fun ruleSummariesAndDescriptionsMatchProductCopy() {
        assertEquals(
            "每天最多 30 分钟，每看 10 分钟答一题，答对加 10 分钟",
            formatRuleSummary("challenge", FACTORY_RULES),
        )
        assertEquals(
            "每天最多 30 分钟，每看 10 分钟休息 5 分钟",
            formatRuleSummary("gentle", FACTORY_RULES),
        )
        assertEquals(
            "每天先有 20 分钟，答对一题加 10 分钟，最多累计到 30 分钟。",
            formatRuleDescription("challenge", FACTORY_RULES),
        )
        assertEquals(
            "不答题。每看满 10 分钟进入 5 分钟休息倒计时，结束后自动继续；到 30 分钟当天停止。",
            formatRuleDescription("gentle", FACTORY_RULES),
        )
        assertEquals("每看 10 分钟，答一题再继续", formatModeRuleCardLine("challenge", FACTORY_RULES))
        assertEquals("每看 10 分钟，休息 5 分钟", formatModeRuleCardLine("gentle", FACTORY_RULES))
    }

    @Test
    fun formatsTodayStatusWithFloatToleranceAndBypassCopy() {
        val unlocked = formatTodayStatusCopy(
            watchedMinutes = 10.0000004,
            allowedMinutes = 30.0,
            hardCapMinutes = 30,
            locked = false,
            bypassActive = false,
            bypassUntilLabel = null,
        )
        assertEquals("今天已经看了", unlocked.title)
        assertEquals("10 分钟", unlocked.value)
        assertEquals("现在还能看 20 分钟", unlocked.primaryPill)
        assertEquals("今天最多 30 分钟", unlocked.hardCapPill)
        assertNull(unlocked.bypassPill)
        assertFalse(unlocked.locked)

        val locked = formatTodayStatusCopy(30.0, 30.0, 30, true, false, null)
        assertEquals("今天已经看够了", locked.title)
        assertEquals("今天已锁定 · 明天再来", locked.primaryPill)

        val bypass = formatTodayStatusCopy(30.0, 30.0, 30, false, true, "20:30")
        assertEquals("家长授权中 · 至 20:30", bypass.bypassPill)
        assertEquals("孩子今日额度已用完", bypass.primaryPill)
        assertEquals(10, displayWatchedMinutes(10.0000004))
        assertEquals(20, displayRemainingMinutes(30.0, 10.0000004))
    }

    @Test
    fun formatsFeedbackLockCountdownAndReadAloud() {
        val full = formatAnswerCorrectCopy(10, false, 20.0, 30)
        assertEquals("答对啦", full.kicker)
        assertEquals("10 分钟到手！", full.title)
        assertEquals("现在还能看 20 分钟", full.subtitle)
        val truncated = formatAnswerCorrectCopy(0, true, 10.0, 30)
        assertEquals("继续看吧，今天还剩 10 分钟", truncated.title)
        assertEquals("今天最多能看到 30 分钟", truncated.subtitle)
        val lock = formatLockCopy("bypass")
        assertEquals("家长授权结束啦", lock.tag)
        assertEquals(LockCopyText.title, lock.title)
        assertNull(formatLockCopy("hardcap").tag)
        val parentLock = formatParentLockCopy()
        assertNull(parentLock.tag)
        assertEquals("现在先休息一下", parentLock.title)
        assertEquals("家长暂时锁定了这台电视；解锁后会按原来的规则继续。", parentLock.detail)
        assertEquals("05:00", formatCountdown(300.0))
        assertEquals("00:00", formatCountdown(0.0))
        assertEquals("00:59", formatCountdown(59.9))
        val rest = formatRestCopy(10.0, 299.0)
        assertEquals("让眼睛休息一下", rest.title)
        assertEquals("今天已经看了 10 分钟啦", rest.watchedLabel)
        assertEquals("04:59", rest.countdown)
        assertEquals("倒计时结束后会自动继续播放", rest.hint)
        assertEquals("家长授权中 · 至 20:30", formatBypassBadge("20:30"))
        assertEquals(
            "哪个是红色圆形？ 选项有：红色圆形，蓝色圆形。",
            formatQuestionReadAloud("哪个是红色圆形？", listOf("红色圆形", "蓝色 圆形")),
        )
        assertEquals(
            "没关系，正确答案是红色圆形。红色的是圆形。",
            formatWrongAnswerReadAloud("红色圆形", "红色的是圆形。"),
        )
        assertEquals("20:30", formatHourMinute(1797769800000L, 480))
        assertEquals("2026-12-21", formatDateKey(1797784200000L, 480))
        assertEquals("482 916", formatPairCode("482916"))
        assertEquals("6–8 岁", ageTierLabel("6-8"))
        assertEquals("到点啦，答一题继续看", QuizCopy.gateKicker)
        assertEquals("绑定码 10 分钟内有效", BindingCopy.validity)
        assertEquals(600, BindingCopy.ttlSeconds)
    }

    @Test
    fun validatesRuleRangesWarningsAndUnlockDurations() {
        assertTrue(validateRules(FACTORY_RULES).ok)
        val stepError = validateRules(FACTORY_RULES.copy(D = 22))
        assertFalse(stepError.ok)
        assertTrue(stepError.errors.first().contains("5 分钟"))
        assertFalse(validateRules(FACTORY_RULES.copy(H = 5)).ok)
        assertFalse(validateRules(FACTORY_RULES.copy(S = 30, D = 20, H = 40)).ok)
        assertFalse(validateRules(FACTORY_RULES.copy(D = 40, H = 30)).ok)
        val dEqualsH = validateRules(FACTORY_RULES.copy(D = 30, H = 30))
        assertTrue(dEqualsH.ok)
        assertEquals(1, dEqualsH.warnings.size)
        val rEqualsH = validateRules(FACTORY_RULES.copy(R = 30, H = 30))
        assertTrue(rEqualsH.ok)
        assertTrue(rEqualsH.warnings[0].contains("提醒间隔"))
        for (minutes in listOf(15, 30, 60)) {
            assertTrue(validateUnlockDuration(minutes, false).ok)
        }
        assertFalse(validateUnlockDuration(45, false).ok)
        assertTrue(validateUnlockDuration(15, true).ok)
        assertTrue(validateUnlockDuration(180, true).ok)
        assertFalse(validateUnlockDuration(185, true).ok)
        assertFalse(validateUnlockDuration(17, true).ok)
        assertFalse(validateUnlockDuration(15.5, true).ok)
    }
}
