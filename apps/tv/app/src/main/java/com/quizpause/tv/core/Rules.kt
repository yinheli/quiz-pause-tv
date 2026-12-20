package com.quizpause.tv.core

const val EPS = 1e-6
const val MINUTE_MS = 60_000.0
const val STEP_MIN = 1.0 / 60.0
const val MAX_ADVANCE_STEPS = 200_000

data class RuleParams(
    val D: Int = 20,
    val S: Int = 10,
    val B: Int = 10,
    val H: Int = 30,
    val R: Int = 10,
    val T: Int = 5,
) {
    fun toMap(): Map<String, Any?> = linkedMapOf(
        "D" to D,
        "S" to S,
        "B" to B,
        "H" to H,
        "R" to R,
        "T" to T,
    )

    fun sameValues(other: RuleParams): Boolean =
        D == other.D && S == other.S && B == other.B && H == other.H && R == other.R && T == other.T
}

val FACTORY_RULES = RuleParams()
val FREE_PRESETS = mapOf("challenge" to FACTORY_RULES, "gentle" to FACTORY_RULES)

val RULE_LABELS = mapOf(
    "D" to "每日基础额度",
    "S" to "单次连续观看上限",
    "B" to "答对奖励",
    "H" to "每日绝对硬上限",
    "R" to "温馨提醒间隔",
    "T" to "休息时间",
)

val RULE_RANGES = mapOf(
    "D" to (5 to 120),
    "S" to (5 to 60),
    "B" to (5 to 60),
    "H" to (10 to 180),
    "R" to (5 to 60),
    "T" to (5 to 60),
)

val RULE_FIELDS = listOf("D", "S", "B", "H", "R", "T")
const val RULE_STEP_MINUTES = 5

data class RuleValidationResult(
    val ok: Boolean,
    val errors: List<String>,
    val warnings: List<String>,
) {
    fun toMap(): Map<String, Any?> = linkedMapOf(
        "ok" to ok,
        "errors" to errors,
        "warnings" to warnings,
    )
}

fun validateRules(input: Any?): RuleValidationResult {
    val errors = ArrayList<String>()
    val warnings = ArrayList<String>()
    val rules = input as? Map<*, *>

    for (field in RULE_FIELDS) {
        val value = rules?.get(field)
        val range = RULE_RANGES.getValue(field)
        val label = RULE_LABELS.getValue(field)
        val number = (value as? Number)?.toDouble()
        if (number == null || number.isNaN() || number.isInfinite()) {
            errors.add("${label}需要一个数字")
            continue
        }
        if (number < range.first || number > range.second) {
            errors.add("${label}需要在 ${range.first}–${range.second} 分钟之间")
        } else if (number % RULE_STEP_MINUTES != 0.0) {
            errors.add("${label}需要按 5 分钟为一档调整")
        }
    }

    if (errors.isNotEmpty()) return RuleValidationResult(false, errors, warnings)

    val d = (rules?.get("D") as Number).toInt()
    val s = (rules?.get("S") as Number).toInt()
    val h = (rules?.get("H") as Number).toInt()
    val r = (rules?.get("R") as Number).toInt()
    if (s > d) errors.add("单次连续观看上限不能大于每日基础额度")
    if (d > h) errors.add("每日基础额度不能大于每日绝对硬上限")
    if (d == h) warnings.add("硬上限等于基础额度，答题奖励将不会生效")
    if (r >= h) warnings.add("提醒间隔大于或等于每日上限，当天不会出现提醒")
    return RuleValidationResult(errors.isEmpty(), errors, warnings)
}

fun validateRules(rules: RuleParams): RuleValidationResult = validateRules(rules.toMap())

fun mergeRuleParams(
    base: RuleParams = FACTORY_RULES,
    override: RuleParams? = null,
    patch: Map<String, Any?>? = null,
): RuleParams {
    var result = override ?: base
    if (patch != null) {
        result = RuleParams(
            D = (patch["D"] as? Number)?.toInt() ?: result.D,
            S = (patch["S"] as? Number)?.toInt() ?: result.S,
            B = (patch["B"] as? Number)?.toInt() ?: result.B,
            H = (patch["H"] as? Number)?.toInt() ?: result.H,
            R = (patch["R"] as? Number)?.toInt() ?: result.R,
            T = (patch["T"] as? Number)?.toInt() ?: result.T,
        )
    }
    return result
}

fun parseRuleParams(value: Any?, fallback: RuleParams = FACTORY_RULES): RuleParams {
    val map = value as? Map<*, *> ?: return fallback
    return RuleParams(
        D = (map["D"] as? Number)?.toInt() ?: fallback.D,
        S = (map["S"] as? Number)?.toInt() ?: fallback.S,
        B = (map["B"] as? Number)?.toInt() ?: fallback.B,
        H = (map["H"] as? Number)?.toInt() ?: fallback.H,
        R = (map["R"] as? Number)?.toInt() ?: fallback.R,
        T = (map["T"] as? Number)?.toInt() ?: fallback.T,
    )
}

fun ruleParamsToMap(rules: RuleParams): Map<String, Any?> = rules.toMap()

fun clean(value: Double): Double = Math.round(value * 1_000_000.0) / 1_000_000.0

data class DurationValidationResult(val ok: Boolean, val errors: List<String>)

val UNLOCK_DURATION_PRESETS = listOf(15, 30, 60)
const val UNLOCK_DURATION_MIN = 15
const val UNLOCK_DURATION_MAX_MEMBER = 180
const val UNLOCK_DURATION_STEP = 5

fun validateUnlockDuration(minutes: Any?, member: Boolean): DurationValidationResult {
    val errors = ArrayList<String>()
    val number = (minutes as? Number)?.toDouble()
    if (number == null || number.isNaN() || number.isInfinite() || number != Math.floor(number)) {
        return DurationValidationResult(false, listOf("临时解除时长需要是整数分钟"))
    }
    if (!member) {
        if (number.toInt() !in UNLOCK_DURATION_PRESETS) {
            errors.add("免费版临时解除可选 15 / 30 / 60 分钟")
        }
        return DurationValidationResult(errors.isEmpty(), errors)
    }
    if (number < UNLOCK_DURATION_MIN || number > UNLOCK_DURATION_MAX_MEMBER) {
        errors.add("临时解除时长需要在 $UNLOCK_DURATION_MIN–$UNLOCK_DURATION_MAX_MEMBER 分钟之间")
    } else if (number.toInt() % UNLOCK_DURATION_STEP != 0) {
        errors.add("临时解除时长需要按 5 分钟为一档调整")
    }
    return DurationValidationResult(errors.isEmpty(), errors)
}
