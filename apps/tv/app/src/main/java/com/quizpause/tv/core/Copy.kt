package com.quizpause.tv.core

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.floor
import kotlin.math.max

const val MODE_CHALLENGE = "challenge"
const val MODE_GENTLE = "gentle"

fun floorMinutes(value: Double): Int = floor(value + EPS).toInt()

fun displayWatchedMinutes(rawWatchedMinutes: Double): Int =
    max(0, floorMinutes(rawWatchedMinutes))

fun displayRemainingMinutes(allowedMinutes: Double, rawWatchedMinutes: Double): Int =
    max(0, floorMinutes(allowedMinutes - rawWatchedMinutes))

fun modeName(mode: String): String = if (mode == MODE_GENTLE) "温馨提醒" else "挑战模式"

fun ageTierLabel(tier: String): String = when (tier) {
    "3-5" -> "3–5 岁"
    "6-8" -> "6–8 岁"
    "9-10" -> "9–10 岁"
    else -> tier
}

fun formatRuleSummary(mode: String, rules: RuleParams): String {
    if (mode == MODE_GENTLE) {
        return "每天最多 ${rules.H} 分钟，每看 ${rules.R} 分钟休息 ${rules.T} 分钟"
    }
    return "每天最多 ${rules.H} 分钟，每看 ${rules.S} 分钟答一题，答对加 ${rules.B} 分钟"
}

fun formatRuleDescription(mode: String, rules: RuleParams): String {
    if (mode == MODE_GENTLE) {
        return "不答题。每看满 ${rules.R} 分钟进入 ${rules.T} 分钟休息倒计时，结束后自动继续；到 ${rules.H} 分钟当天停止。"
    }
    return "每天先有 ${rules.D} 分钟，答对一题加 ${rules.B} 分钟，最多累计到 ${rules.H} 分钟。"
}

fun formatModeRuleCardLine(mode: String, rules: RuleParams): String {
    if (mode == MODE_GENTLE) {
        return "每看 ${rules.R} 分钟，休息 ${rules.T} 分钟"
    }
    return "每看 ${rules.S} 分钟，答一题再继续"
}

data class TodayStatusCopy(
    val title: String,
    val value: String,
    val primaryPill: String,
    val hardCapPill: String,
    val bypassPill: String?,
    val locked: Boolean,
    val watchedMinutes: Int,
    val remainingMinutes: Int,
)

fun formatTodayStatusCopy(
    watchedMinutes: Double,
    allowedMinutes: Double,
    hardCapMinutes: Int,
    locked: Boolean,
    bypassActive: Boolean,
    bypassUntilLabel: String?,
    watchedOverride: Int? = null,
): TodayStatusCopy {
    val watched = watchedOverride ?: displayWatchedMinutes(watchedMinutes)
    val remaining = displayRemainingMinutes(allowedMinutes, watchedMinutes)
    val hardCap = max(0, hardCapMinutes)
    val value = "$watched 分钟"
    val hardCapPill = "今天最多 $hardCap 分钟"

    if (bypassActive) {
        val primaryPill = if (remaining > 0) "孩子额度剩余 $remaining 分钟" else "孩子今日额度已用完"
        return TodayStatusCopy(
            title = "今天已经看了",
            value = value,
            primaryPill = primaryPill,
            hardCapPill = hardCapPill,
            bypassPill = "家长授权中 · 至 ${bypassUntilLabel ?: "--:--"}",
            locked = false,
            watchedMinutes = watched,
            remainingMinutes = remaining,
        )
    }

    if (locked) {
        return TodayStatusCopy(
            title = "今天已经看够了",
            value = value,
            primaryPill = "今天已锁定 · 明天再来",
            hardCapPill = hardCapPill,
            bypassPill = null,
            locked = true,
            watchedMinutes = watched,
            remainingMinutes = remaining,
        )
    }

    return TodayStatusCopy(
        title = "今天已经看了",
        value = value,
        primaryPill = "现在还能看 $remaining 分钟",
        hardCapPill = hardCapPill,
        bypassPill = null,
        locked = false,
        watchedMinutes = watched,
        remainingMinutes = remaining,
    )
}

data class AnswerCorrectCopy(val kicker: String, val title: String, val subtitle: String)

fun formatAnswerCorrectCopy(
    gainMinutes: Int,
    truncated: Boolean,
    remainingMinutes: Double,
    hardCapMinutes: Int,
): AnswerCorrectCopy {
    val remaining = max(0, floorMinutes(remainingMinutes))
    val isTruncated = truncated || gainMinutes <= 0
    if (isTruncated) {
        return AnswerCorrectCopy(
            kicker = "答对啦",
            title = "继续看吧，今天还剩 $remaining 分钟",
            subtitle = "今天最多能看到 $hardCapMinutes 分钟",
        )
    }
    return AnswerCorrectCopy(
        kicker = "答对啦",
        title = "$gainMinutes 分钟到手！",
        subtitle = "现在还能看 $remaining 分钟",
    )
}

data class LockCopy(val tag: String?, val title: String, val detail: String)

fun formatLockCopy(reason: String?): LockCopy = LockCopy(
    tag = if (reason == "bypass") "家长授权结束啦" else null,
    title = "今天已经看够啦，明天再来",
    detail = "如果今天有特别安排，可以请爸爸妈妈在手机上帮忙。",
)

fun formatParentLockCopy(): LockCopy = LockCopy(
    tag = null,
    title = "现在先休息一下",
    detail = "家长暂时锁定了这台电视；解锁后会按原来的规则继续。",
)

fun formatBypassBadge(untilLabel: String): String = "家长授权中 · 至 $untilLabel"

fun formatBypassValidity(untilLabel: String): String = "授权至 $untilLabel"

fun formatCountdown(totalSeconds: Double): String {
    val seconds = max(0, floor(totalSeconds + EPS).toInt())
    val minutes = seconds / 60
    val rest = seconds % 60
    return String.format(Locale.US, "%02d:%02d", minutes, rest)
}

data class RestCopy(val title: String, val watchedLabel: String, val countdown: String, val hint: String)

fun formatRestCopy(watchedMinutes: Double, remainingSeconds: Double): RestCopy {
    val watched = displayWatchedMinutes(watchedMinutes)
    return RestCopy(
        title = "让眼睛休息一下",
        watchedLabel = "今天已经看了 $watched 分钟啦",
        countdown = formatCountdown(remainingSeconds),
        hint = "倒计时结束后会自动继续播放",
    )
}

fun formatQuestionReadAloud(prompt: String, optionLabels: List<String>): String {
    val labels = optionLabels.joinToString("，") { it.replace(Regex("\\s+"), "") }
    return "$prompt 选项有：$labels。"
}

fun formatWrongAnswerReadAloud(correctLabel: String, explain: String): String =
    "没关系，正确答案是${correctLabel.replace(Regex("\\s+"), "")}。$explain"

fun formatHourMinute(epochMs: Long, utcOffsetMinutes: Int): String {
    val totalMinutes = Math.floorDiv(epochMs, 60_000L) + utcOffsetMinutes
    val dayMinutes = ((totalMinutes % 1440L) + 1440L) % 1440L
    val hours = dayMinutes / 60
    val minutes = dayMinutes % 60
    return String.format(Locale.US, "%02d:%02d", hours, minutes)
}

fun formatDateKey(epochMs: Long, utcOffsetMinutes: Int): String {
    val localMs = epochMs + utcOffsetMinutes * 60_000L
    val format = SimpleDateFormat("yyyy-MM-dd", Locale.US)
    format.timeZone = TimeZone.getTimeZone("UTC")
    return format.format(Date(localMs))
}

fun formatPairCode(code: String): String {
    if (code.length <= 3) return code
    return code.substring(0, 3) + " " + code.substring(3)
}

fun formatIsoUtc(epochMs: Long): String {
    val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    format.timeZone = TimeZone.getTimeZone("UTC")
    return format.format(Date(epochMs))
}

fun parseIsoUtc(value: String?): Long? {
    if (value.isNullOrBlank()) return null
    return try {
        val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        format.timeZone = TimeZone.getTimeZone("UTC")
        format.parse(value)?.time
    } catch (e: Exception) {
        try {
            val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US)
            format.timeZone = TimeZone.getTimeZone("UTC")
            format.parse(value)?.time
        } catch (e2: Exception) {
            null
        }
    }
}

object QuizCopy {
    const val gateKicker = "到点啦，答一题继续看"
    const val easyTag = "这次简单一点"
    const val wrongKicker = "没关系，再看一下"
    const val correctAnswerLabel = "正确答案是"
    const val wrongEasyNote = "下一题会换成简单一点的。"
    const val changeQuestion = "换一题"
    const val wrongAutoHint = "稍后自动换一题，按 OK 立即继续"
    const val wrongOkHint = "按 OK 换一题"
    const val correctKicker = "答对啦"
    const val continueHint = "按 OK 继续看"
    const val restButton = "先休息一下"
    const val restConfirmKicker = "先休息一下"
    const val restConfirmTitle = "现在先休息一下吗？"
    const val restConfirmBody = "回来打开视频时，再接着答题。今天的时间不会被扣掉，也不会被锁住。"
    const val restConfirmContinue = "继续答题"
    const val restConfirmRest = "先休息一下"
    const val listenAgain = "再听一遍"
    const val listenPrompt = "听题"
    const val voiceHint35 = "会自动读题和选项；按「再听一遍」可以重听。"
}

object RestCopyText {
    const val title = "让眼睛休息一下"
    const val hint = "倒计时结束后会自动继续播放"
}

object LockCopyText {
    const val title = "今天已经看够啦，明天再来"
    const val detail = "如果今天有特别安排，可以请爸爸妈妈在手机上帮忙。"
    const val bypassTag = "家长授权结束啦"
}

object BindingCopy {
    const val validity = "绑定码 10 分钟内有效"
    const val ttlSeconds = 600
    const val offlineHint = "电视当前离线，暂时不能完成绑定；恢复网络后再试。"
    const val guideTitle = "用手机绑定这台电视"
    const val guideDesc = "用微信「扫一扫」扫描下面的二维码打开「答题续看」；也可以在小程序里扫码或输入 6 位配对码，确认绑定。"
    const val guideAssist = "绑定成功后，守护会自动开始。规则调整与临时解除都在家长手机上操作。"
    const val refresh = "刷新绑定码"
    const val qrCaption = "微信「扫一扫」或小程序内扫码"
    const val pairCaption = "6 位配对码"
    const val pairNote = "在小程序里输入"
}
