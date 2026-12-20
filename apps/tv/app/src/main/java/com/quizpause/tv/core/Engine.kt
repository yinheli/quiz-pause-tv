package com.quizpause.tv.core

import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

data class EngineStats(
    var gateTriggers: Int = 0,
    var answerAttempts: Int = 0,
    var correctAnswers: Int = 0,
    var firstTryCorrect: Int = 0,
    var rewardMinutes: Int = 0,
    var reminderCount: Int = 0,
    var lockEvents: Int = 0,
) {
    fun copyStats(): EngineStats = EngineStats(
        gateTriggers,
        answerAttempts,
        correctAnswers,
        firstTryCorrect,
        rewardMinutes,
        reminderCount,
        lockEvents,
    )

    fun toJsonObject(): JsonObject = jsonObjectOf(
        "gateTriggers" to gateTriggers,
        "answerAttempts" to answerAttempts,
        "correctAnswers" to correctAnswers,
        "firstTryCorrect" to firstTryCorrect,
        "rewardMinutes" to rewardMinutes,
        "reminderCount" to reminderCount,
        "lockEvents" to lockEvents,
    )
}

data class UnlockLog(
    var id: Int,
    var minutes: Double,
    var startClock: Double,
    var endClock: Double? = null,
    var endedEarly: Boolean = false,
    var initiator: String = "parent",
) {
    fun toJsonObject(): JsonObject = jsonObjectOf(
        "id" to id,
        "minutes" to clean(minutes),
        "startClock" to clean(startClock),
        "endClock" to endClock?.let { clean(it) },
        "endedEarly" to endedEarly,
        "initiator" to initiator,
    )
}

data class BypassSnapshot(
    var watchedMin: Double = 0.0,
    var continuousMin: Double = 0.0,
    var k: Int = 0,
    var gateOpen: Boolean = false,
    var gateSuspended: Boolean = false,
    var locked: Boolean = false,
    var lockReason: String? = null,
    var wrongStreak: Int = 0,
) {
    fun toJsonObject(): JsonObject = jsonObjectOf(
        "watchedMin" to clean(watchedMin),
        "continuousMin" to clean(continuousMin),
        "k" to k,
        "gateOpen" to gateOpen,
        "gateSuspended" to gateSuspended,
        "locked" to locked,
        "lockReason" to lockReason,
        "wrongStreak" to wrongStreak,
    )
}

data class BypassState(
    var active: Boolean = true,
    var startedAt: Double,
    var endsAt: Double,
    var minutes: Double,
    var logId: Int,
) {
    fun toJsonObject(): JsonObject = jsonObjectOf(
        "active" to active,
        "startedAt" to clean(startedAt),
        "endsAt" to clean(endsAt),
        "minutes" to clean(minutes),
        "logId" to logId,
    )
}

sealed class EngineEvent {
    abstract fun toJsonObject(): JsonObject

    data object GateOpen : EngineEvent() {
        override fun toJsonObject(): JsonObject = jsonObjectOf("type" to "gate-open")
    }

    data class Lock(val reason: String) : EngineEvent() {
        override fun toJsonObject(): JsonObject = jsonObjectOf("type" to "lock", "reason" to reason)
    }

    data class RestStart(
        val watchedMin: Double,
        val continuousMin: Double,
        val minutesLabel: Int,
        val restMinutes: Int,
    ) : EngineEvent() {
        override fun toJsonObject(): JsonObject = jsonObjectOf(
            "type" to "rest-start",
            "watchedMin" to clean(watchedMin),
            "continuousMin" to clean(continuousMin),
            "minutesLabel" to minutesLabel,
            "restMinutes" to restMinutes,
        )
    }

    data object RestEnd : EngineEvent() {
        override fun toJsonObject(): JsonObject = jsonObjectOf("type" to "rest-end")
    }

    data object BypassExpired : EngineEvent() {
        override fun toJsonObject(): JsonObject = jsonObjectOf("type" to "bypass-expired")
    }

    data object Locked : EngineEvent() {
        override fun toJsonObject(): JsonObject = jsonObjectOf("type" to "locked")
    }

    data object UnlockedByRules : EngineEvent() {
        override fun toJsonObject(): JsonObject = jsonObjectOf("type" to "unlocked-by-rules")
    }

    data object GateClosed : EngineEvent() {
        override fun toJsonObject(): JsonObject = jsonObjectOf("type" to "gate-closed")
    }

    data object GatePending : EngineEvent() {
        override fun toJsonObject(): JsonObject = jsonObjectOf("type" to "gate-pending")
    }

    data object GateSuspended : EngineEvent() {
        override fun toJsonObject(): JsonObject = jsonObjectOf("type" to "gate-suspended")
    }

    data class BypassEnded(val locked: Boolean) : EngineEvent() {
        override fun toJsonObject(): JsonObject = jsonObjectOf("type" to "bypass-ended", "locked" to locked)
    }

    data object LeftVideo : EngineEvent() {
        override fun toJsonObject(): JsonObject = jsonObjectOf("type" to "left-video")
    }
}

data class EngineState(
    var clockMs: Double = 0.0,
    var mode: String = "challenge",
    var rules: RuleParams = FACTORY_RULES,
    var configEpoch: Int = 0,
    var watchedMin: Double = 0.0,
    var continuousMin: Double = 0.0,
    var parentMin: Double = 0.0,
    var k: Int = 0,
    var locked: Boolean = false,
    var lockReason: String? = null,
    var gateOpen: Boolean = false,
    var gateSuspended: Boolean = false,
    var restActive: Boolean = false,
    var restEndsAt: Double? = null,
    var wrongStreak: Int = 0,
    var awaySince: Double? = null,
    var bypass: BypassState? = null,
    var snapshot: BypassSnapshot? = null,
    var unlockLogs: MutableList<UnlockLog> = ArrayList(),
    var stats: EngineStats = EngineStats(),
    var nextUnlockId: Int = 1,
)

fun createState(
    clockMs: Double = 0.0,
    mode: String = "challenge",
    rules: RuleParams = FACTORY_RULES,
    configEpoch: Int = 0,
): EngineState = EngineState(
    clockMs = clockMs,
    mode = mode,
    rules = rules,
    configEpoch = configEpoch,
)

fun maxAllowedMinutes(state: EngineState): Double {
    if (state.mode == "gentle") return max(0.0, state.rules.H.toDouble())
    return max(0.0, min(state.rules.D + state.k * state.rules.B.toDouble(), state.rules.H.toDouble()))
}

fun remainingMinutes(state: EngineState): Double =
    max(0.0, maxAllowedMinutes(state) - state.watchedMin)

fun isQuotaExhausted(state: EngineState): Boolean =
    state.watchedMin >= state.rules.H - EPS || state.watchedMin >= maxAllowedMinutes(state) - EPS

private fun lock(state: EngineState, reason: String = "hardcap") {
    if (!state.locked) state.stats.lockEvents += 1
    state.locked = true
    state.lockReason = reason
    state.gateOpen = false
    state.gateSuspended = false
    state.restActive = false
    state.restEndsAt = null
    state.wrongStreak = 0
}

fun lockState(state: EngineState, reason: String = "hardcap") {
    lock(state, reason)
}

private fun openGate(state: EngineState) {
    if (state.gateOpen) return
    state.gateOpen = true
    state.gateSuspended = false
    state.wrongStreak = 0
    state.stats.gateTriggers += 1
}

private fun addChildWatch(state: EngineState, dt: Double): EngineEvent? {
    val previousContinuous = state.continuousMin
    state.watchedMin += dt
    state.continuousMin += dt

    if (state.mode == "gentle") {
        if (state.watchedMin >= state.rules.H - EPS) {
            lock(state, "hardcap")
            return EngineEvent.Lock("hardcap")
        }
        val interval = state.rules.R.toDouble()
        val before = floor((previousContinuous + EPS) / interval)
        val after = floor((state.continuousMin + EPS) / interval)
        if (after > before) {
            state.stats.reminderCount += 1
            val restMinutes = max(0, state.rules.T)
            state.restActive = true
            state.restEndsAt = state.clockMs + restMinutes * MINUTE_MS
            return EngineEvent.RestStart(
                watchedMin = state.watchedMin,
                continuousMin = state.continuousMin,
                minutesLabel = max(1, floor(state.watchedMin + EPS).toInt()),
                restMinutes = restMinutes,
            )
        }
        return null
    }

    if (state.watchedMin >= state.rules.H - EPS) {
        lock(state, "hardcap")
        return EngineEvent.Lock("hardcap")
    }
    val allowed = maxAllowedMinutes(state)
    if (state.watchedMin >= allowed - EPS || state.continuousMin >= state.rules.S - EPS) {
        openGate(state)
        return EngineEvent.GateOpen
    }
    return null
}

fun advance(
    state: EngineState,
    minutes: Double,
    watching: Boolean = false,
    step: Double = STEP_MIN,
): List<EngineEvent> {
    val events = ArrayList<EngineEvent>()
    var remaining = max(0.0, minutes)
    var guard = 0

    while (remaining > 1e-9 && guard < MAX_ADVANCE_STEPS) {
        guard += 1
        val dt = min(step, remaining)
        state.clockMs += dt * MINUTE_MS
        remaining -= dt

        val activeBypass = state.bypass
        if (activeBypass != null && activeBypass.active && state.clockMs + 0.001 >= activeBypass.endsAt) {
            if (watching) {
                val overshootMinutes = max(0.0, state.clockMs - activeBypass.endsAt) / MINUTE_MS
                state.parentMin += max(0.0, dt - overshootMinutes)
            }
            state.clockMs = activeBypass.endsAt
            resolveBypass(state, false)
            events.add(EngineEvent.BypassExpired)
            return events
        }

        val restEnd = state.restEndsAt
        if (state.restActive && restEnd != null && state.clockMs + 0.001 >= restEnd) {
            state.clockMs = restEnd
            state.restActive = false
            state.restEndsAt = null
            state.continuousMin = 0.0
            events.add(EngineEvent.RestEnd)
            return events
        }

        if (!watching) continue

        if (state.bypass?.active == true) {
            state.parentMin += dt
            continue
        }
        if (state.restActive || state.locked || state.gateOpen || state.gateSuspended) continue

        val event = addChildWatch(state, dt)
        if (event != null) {
            events.add(event)
            if (event is EngineEvent.Lock || event is EngineEvent.GateOpen || event is EngineEvent.RestStart) {
                return events
            }
        }
    }
    return events
}

data class AnswerWrongResult(val wrongStreak: Int, val easyNext: Boolean) {
    fun toJsonObject(): JsonObject = jsonObjectOf("wrongStreak" to wrongStreak, "easyNext" to easyNext)
}

data class AnswerCorrectResult(
    val gain: Double,
    val truncated: Boolean,
    val remaining: Double,
    val allowed: Double,
) {
    fun toJsonObject(): JsonObject = jsonObjectOf(
        "gain" to clean(gain),
        "truncated" to truncated,
        "remaining" to clean(remaining),
        "allowed" to clean(allowed),
    )
}

data class RestChoiceResult(val type: String = "gate-suspended") {
    fun toJsonObject(): JsonObject = jsonObjectOf("type" to type)
}

data class LeaveVideoResult(val type: String = "left-video") {
    fun toJsonObject(): JsonObject = jsonObjectOf("type" to type)
}

fun answerWrong(state: EngineState): AnswerWrongResult? {
    if (state.mode != "challenge" || !state.gateOpen) return null
    state.stats.answerAttempts += 1
    state.wrongStreak += 1
    return AnswerWrongResult(state.wrongStreak, state.wrongStreak >= 2)
}

fun answerCorrect(state: EngineState): AnswerCorrectResult? {
    if (state.mode != "challenge" || !state.gateOpen) return null
    val oldAllowed = maxAllowedMinutes(state)
    state.stats.answerAttempts += 1
    state.stats.correctAnswers += 1
    if (state.wrongStreak == 0) state.stats.firstTryCorrect += 1
    state.k += 1
    val newAllowed = maxAllowedMinutes(state)
    val gain = max(0.0, newAllowed - oldAllowed)
    state.stats.rewardMinutes += gain.toInt()
    state.continuousMin = 0.0
    state.gateOpen = false
    state.gateSuspended = false
    state.wrongStreak = 0
    return AnswerCorrectResult(
        gain = gain,
        truncated = gain < state.rules.B,
        remaining = clean(max(0.0, newAllowed - state.watchedMin)),
        allowed = newAllowed,
    )
}

fun chooseRest(state: EngineState): RestChoiceResult? {
    if (!state.gateOpen) return null
    state.gateOpen = false
    state.gateSuspended = true
    state.wrongStreak = 0
    return RestChoiceResult()
}

fun leaveVideo(state: EngineState): LeaveVideoResult {
    if (state.bypass?.active == true) {
        if (state.awaySince == null) state.awaySince = state.clockMs
        return LeaveVideoResult()
    }
    if (state.gateOpen) {
        state.gateOpen = false
        state.gateSuspended = true
        state.wrongStreak = 0
    }
    if (!state.locked && state.awaySince == null) {
        state.awaySince = state.clockMs
    }
    return LeaveVideoResult()
}

fun enterVideo(state: EngineState): List<EngineEvent> {
    val events = ArrayList<EngineEvent>()
    if (state.bypass?.active == true) {
        state.awaySince = null
        return events
    }
    if (state.gateOpen) {
        state.awaySince = null
        events.add(EngineEvent.GateOpen)
        return events
    }
    if (state.gateSuspended) {
        state.gateSuspended = false
        state.gateOpen = true
        state.wrongStreak = 0
        state.awaySince = null
        events.add(EngineEvent.GateOpen)
        return events
    }
    if (state.awaySince != null) {
        val awayMinutes = (state.clockMs - state.awaySince!!) / MINUTE_MS
        if (awayMinutes > 10) state.continuousMin = 0.0
        state.awaySince = null
    }
    if (state.locked) {
        events.add(EngineEvent.Locked)
    }
    return events
}

data class ResolveBypassResult(val type: String, val locked: Boolean) {
    fun toJsonObject(): JsonObject = jsonObjectOf("type" to type, "locked" to locked)
}

private fun resolveBypass(state: EngineState, early: Boolean): ResolveBypassResult? {
    val bypass = state.bypass
    if (bypass?.active != true) return null
    val snapshot = state.snapshot
    val endClock = if (early) state.clockMs else bypass.endsAt
    if (!early) state.clockMs = max(state.clockMs, bypass.endsAt)
    val log = state.unlockLogs.find { it.id == bypass.logId }
    if (log != null) {
        log.endClock = endClock
        log.endedEarly = early && endClock < bypass.endsAt - 1000
    }
    state.bypass = null
    state.snapshot = null

    if (isQuotaExhausted(state)) {
        lock(state, "bypass")
        return ResolveBypassResult("bypass-ended", true)
    }

    state.locked = false
    state.lockReason = null
    state.restActive = false
    state.restEndsAt = null
    if (snapshot != null && (snapshot.gateOpen || snapshot.gateSuspended)) {
        state.gateOpen = snapshot.gateOpen
        state.gateSuspended = !snapshot.gateOpen
    } else {
        state.gateOpen = false
        state.gateSuspended = false
    }
    state.wrongStreak = 0
    return ResolveBypassResult("bypass-ended", false)
}

data class ActivateBypassResult(val log: UnlockLog, val extended: Boolean, val endsAt: Double) {
    fun toJsonObject(): JsonObject = jsonObjectOf(
        "log" to log.toJsonObject(),
        "extended" to extended,
        "endsAt" to clean(endsAt),
    )
}

fun activateBypass(
    state: EngineState,
    minutes: Double,
    initiator: String = "parent",
): ActivateBypassResult {
    val existing = state.bypass
    if (existing?.active != true) {
        val logId = state.nextUnlockId
        state.nextUnlockId += 1
        val start = state.clockMs
        val log = UnlockLog(
            id = logId,
            minutes = minutes,
            startClock = start,
            endClock = null,
            endedEarly = false,
            initiator = initiator,
        )
        state.unlockLogs.add(log)
        if (state.restActive) {
            state.restActive = false
            state.restEndsAt = null
            state.continuousMin = 0.0
        }
        state.snapshot = BypassSnapshot(
            watchedMin = state.watchedMin,
            continuousMin = state.continuousMin,
            k = state.k,
            gateOpen = state.gateOpen,
            gateSuspended = state.gateSuspended,
            locked = state.locked,
            lockReason = state.lockReason,
            wrongStreak = state.wrongStreak,
        )
        state.bypass = BypassState(
            active = true,
            startedAt = start,
            endsAt = start + minutes * MINUTE_MS,
            minutes = minutes,
            logId = logId,
        )
        state.gateOpen = false
        state.gateSuspended = false
        state.locked = false
        state.lockReason = null
        state.awaySince = null
        return ActivateBypassResult(log, false, state.bypass!!.endsAt)
    }

    existing.endsAt += minutes * MINUTE_MS
    existing.minutes += minutes
    val activeLog = state.unlockLogs.find { it.id == existing.logId }
        ?: throw IllegalStateException("active bypass log missing")
    activeLog.minutes += minutes
    return ActivateBypassResult(activeLog, true, existing.endsAt)
}

fun endBypass(state: EngineState): JsonObject? {
    if (state.bypass?.active != true) return null
    return resolveBypass(state, true)?.toJsonObject()
}

fun endBypassState(state: EngineState): ResolveBypassResult? {
    if (state.bypass?.active != true) return null
    return resolveBypass(state, true)
}

fun reevaluate(state: EngineState, inVideo: Boolean = false): List<EngineEvent> {
    val events = ArrayList<EngineEvent>()
    if (state.bypass?.active == true) return events
    val rules = state.rules

    if (state.mode != "gentle") {
        state.restActive = false
        state.restEndsAt = null
    }

    if (state.locked) {
        val canUnlock = if (state.mode == "challenge") {
            !isQuotaExhausted(state)
        } else {
            state.watchedMin < rules.H - EPS
        }
        if (!canUnlock) return events
        state.locked = false
        state.lockReason = null
        state.continuousMin = 0.0
        events.add(EngineEvent.UnlockedByRules)
    }

    if (state.mode == "gentle") {
        if (state.gateOpen || state.gateSuspended) {
            state.gateOpen = false
            state.gateSuspended = false
            state.wrongStreak = 0
            events.add(EngineEvent.GateClosed)
        }
        if (state.watchedMin >= rules.H - EPS) {
            lock(state, "hardcap")
            events.add(EngineEvent.Lock("hardcap"))
        }
        return events
    }

    if (state.watchedMin >= rules.H - EPS) {
        lock(state, "hardcap")
        events.add(EngineEvent.Lock("hardcap"))
        return events
    }

    val shouldGate =
        state.watchedMin >= maxAllowedMinutes(state) - EPS || state.continuousMin >= rules.S - EPS
    if (shouldGate) {
        if (state.gateOpen) return events
        if (state.gateSuspended) return events
        if (inVideo) {
            openGate(state)
            events.add(EngineEvent.GateOpen)
        } else {
            state.gateSuspended = true
            events.add(EngineEvent.GatePending)
        }
    }
    return events
}

data class ApplyConfigResult(
    val applied: Boolean,
    val epoch: Int,
    val events: List<EngineEvent>,
    val validation: RuleValidationResult,
    val reason: String,
) {
    fun toJsonObject(): JsonObject = jsonObjectOf(
        "applied" to applied,
        "epoch" to epoch,
        "events" to events.map { it.toJsonObject() },
        "validation" to validation.toJsonObject(),
        "reason" to reason,
    )
}

fun applyConfig(
    state: EngineState,
    epoch: Int,
    mode: String? = null,
    rules: RuleParams? = null,
    inVideo: Boolean = false,
): ApplyConfigResult {
    val invalidValidation = validateRules((rules ?: state.rules).toJsonObject())
    if (!invalidValidation.ok) {
        return ApplyConfigResult(false, state.configEpoch, emptyList(), invalidValidation, "invalid")
    }
    if (epoch < state.configEpoch) {
        return ApplyConfigResult(false, state.configEpoch, emptyList(), invalidValidation, "stale")
    }
    val nextMode = mode ?: state.mode
    val nextRules = mergeRuleParams(state.rules, rules)
    val sameConfig = nextMode == state.mode && nextRules.sameValues(state.rules)

    if (epoch == state.configEpoch) {
        return ApplyConfigResult(
            applied = false,
            epoch = state.configEpoch,
            events = emptyList(),
            validation = invalidValidation,
            reason = if (sameConfig) "duplicate" else "conflict",
        )
    }

    state.mode = nextMode
    state.rules = nextRules
    state.configEpoch = epoch
    if (sameConfig) {
        return ApplyConfigResult(true, state.configEpoch, emptyList(), invalidValidation, "applied")
    }
    val events = reevaluate(state, inVideo)
    return ApplyConfigResult(true, state.configEpoch, events, invalidValidation, "applied")
}

fun resetDay(state: EngineState, newClockMs: Double? = null) {
    state.watchedMin = 0.0
    state.continuousMin = 0.0
    state.parentMin = 0.0
    state.k = 0
    state.locked = false
    state.lockReason = null
    state.gateOpen = false
    state.gateSuspended = false
    state.restActive = false
    state.restEndsAt = null
    state.wrongStreak = 0
    state.awaySince = null
    state.stats = EngineStats()
    if (state.bypass?.active == true) {
        state.snapshot = BypassSnapshot()
    } else {
        state.bypass = null
        state.snapshot = null
        state.unlockLogs.clear()
    }
    if (newClockMs != null) state.clockMs = newClockMs
}

fun EngineState.stateView(): JsonObject = jsonObjectOf(
    "clockMs" to clean(clockMs),
    "mode" to mode,
    "rules" to rules.toJsonObject(),
    "configEpoch" to configEpoch,
    "watchedMin" to clean(watchedMin),
    "continuousMin" to clean(continuousMin),
    "parentMin" to clean(parentMin),
    "k" to k,
    "locked" to locked,
    "lockReason" to lockReason,
    "gateOpen" to gateOpen,
    "gateSuspended" to gateSuspended,
    "restActive" to restActive,
    "restEndsAt" to restEndsAt?.let { clean(it) },
    "wrongStreak" to wrongStreak,
    "awaySince" to awaySince?.let { clean(it) },
    "bypass" to bypass?.toJsonObject(),
    "snapshot" to snapshot?.toJsonObject(),
    "unlockLogs" to unlockLogs.map { it.toJsonObject() },
    "stats" to stats.toJsonObject(),
    "nextUnlockId" to nextUnlockId,
)

fun EngineState.toPersistJson(): JsonObject = jsonObjectOf(
    "clockMs" to clockMs,
    "mode" to mode,
    "rules" to rules.toJsonObject(),
    "configEpoch" to configEpoch,
    "watchedMin" to watchedMin,
    "continuousMin" to continuousMin,
    "parentMin" to parentMin,
    "k" to k,
    "locked" to locked,
    "lockReason" to lockReason,
    "gateOpen" to gateOpen,
    "gateSuspended" to gateSuspended,
    "restActive" to restActive,
    "restEndsAt" to restEndsAt,
    "wrongStreak" to wrongStreak,
    "awaySince" to awaySince,
    "bypass" to bypass?.let {
        jsonObjectOf(
            "active" to it.active,
            "startedAt" to it.startedAt,
            "endsAt" to it.endsAt,
            "minutes" to it.minutes,
            "logId" to it.logId,
        )
    },
    "snapshot" to snapshot?.let {
        jsonObjectOf(
            "watchedMin" to it.watchedMin,
            "continuousMin" to it.continuousMin,
            "k" to it.k,
            "gateOpen" to it.gateOpen,
            "gateSuspended" to it.gateSuspended,
            "locked" to it.locked,
            "lockReason" to it.lockReason,
            "wrongStreak" to it.wrongStreak,
        )
    },
    "unlockLogs" to unlockLogs.map {
        jsonObjectOf(
            "id" to it.id,
            "minutes" to it.minutes,
            "startClock" to it.startClock,
            "endClock" to it.endClock,
            "endedEarly" to it.endedEarly,
            "initiator" to it.initiator,
        )
    },
    "stats" to stats.toJsonObject(),
    "nextUnlockId" to nextUnlockId,
)

fun engineStateFromPersist(raw: JsonObject?): EngineState? {
    if (raw == null) return null
    val state = EngineState()
    state.clockMs = raw.num("clockMs") ?: 0.0
    state.mode = raw.str("mode") ?: "challenge"
    state.rules = parseRuleParams(raw["rules"])
    state.configEpoch = raw.int("configEpoch") ?: 0
    state.watchedMin = raw.num("watchedMin") ?: 0.0
    state.continuousMin = raw.num("continuousMin") ?: 0.0
    state.parentMin = raw.num("parentMin") ?: 0.0
    state.k = raw.int("k") ?: 0
    state.locked = raw.bool("locked") ?: false
    state.lockReason = raw.str("lockReason")
    state.gateOpen = raw.bool("gateOpen") ?: false
    state.gateSuspended = raw.bool("gateSuspended") ?: false
    state.restActive = raw.bool("restActive") ?: false
    state.restEndsAt = raw.num("restEndsAt")
    state.wrongStreak = raw.int("wrongStreak") ?: 0
    state.awaySince = raw.num("awaySince")
    val bypass = raw.map("bypass")
    if (bypass != null) {
        state.bypass = BypassState(
            active = bypass.bool("active") ?: true,
            startedAt = bypass.num("startedAt") ?: 0.0,
            endsAt = bypass.num("endsAt") ?: 0.0,
            minutes = bypass.num("minutes") ?: 0.0,
            logId = bypass.int("logId") ?: 1,
        )
    }
    val snapshot = raw.map("snapshot")
    if (snapshot != null) {
        state.snapshot = BypassSnapshot(
            watchedMin = snapshot.num("watchedMin") ?: 0.0,
            continuousMin = snapshot.num("continuousMin") ?: 0.0,
            k = snapshot.int("k") ?: 0,
            gateOpen = snapshot.bool("gateOpen") ?: false,
            gateSuspended = snapshot.bool("gateSuspended") ?: false,
            locked = snapshot.bool("locked") ?: false,
            lockReason = snapshot.str("lockReason"),
            wrongStreak = snapshot.int("wrongStreak") ?: 0,
        )
    }
    val logs = raw.list("unlockLogs") ?: emptyList()
    state.unlockLogs = logs.mapNotNull { item ->
        val map = item.asJsonObject() ?: return@mapNotNull null
        UnlockLog(
            id = map.int("id") ?: 1,
            minutes = map.num("minutes") ?: 0.0,
            startClock = map.num("startClock") ?: 0.0,
            endClock = map.num("endClock"),
            endedEarly = map.bool("endedEarly") ?: false,
            initiator = map.str("initiator") ?: "parent",
        )
    }.toMutableList()
    val stats = raw.map("stats")
    state.stats = if (stats == null) {
        EngineStats()
    } else {
        EngineStats(
            gateTriggers = stats.int("gateTriggers") ?: 0,
            answerAttempts = stats.int("answerAttempts") ?: 0,
            correctAnswers = stats.int("correctAnswers") ?: 0,
            firstTryCorrect = stats.int("firstTryCorrect") ?: 0,
            rewardMinutes = stats.int("rewardMinutes") ?: 0,
            reminderCount = stats.int("reminderCount") ?: 0,
            lockEvents = stats.int("lockEvents") ?: 0,
        )
    }
    state.nextUnlockId = raw.int("nextUnlockId") ?: 1
    return state
}

fun applyVectorAction(state: EngineState, action: JsonObject): JsonElement? {
    return when (action.str("action")) {
        "advance" -> {
            val minutes = action.num("minutes") ?: 0.0
            val watching = action.bool("watching") ?: false
            val step = action.num("step") ?: STEP_MIN
            jsonArrayOf(advance(state, minutes, watching, step).map { it.toJsonObject() })
        }
        "answerCorrect" -> answerCorrect(state)?.toJsonObject()
        "answerWrong" -> answerWrong(state)?.toJsonObject()
        "chooseRest" -> chooseRest(state)?.toJsonObject()
        "leaveVideo" -> leaveVideo(state).toJsonObject()
        "enterVideo" -> jsonArrayOf(enterVideo(state).map { it.toJsonObject() })
        "activateBypass" -> {
            val minutes = action.num("minutes") ?: 0.0
            val initiator = action.str("initiator") ?: "parent"
            activateBypass(state, minutes, initiator).toJsonObject()
        }
        "endBypass" -> endBypass(state)
        "reevaluate" -> jsonArrayOf(reevaluate(state, action.bool("inVideo") ?: false).map { it.toJsonObject() })
        "applyConfig" -> {
            val epoch = action.int("epoch") ?: 0
            val mode = action.str("mode")
            val rules = action["rules"]?.let { parseRuleParams(it, state.rules) }
            applyConfig(state, epoch, mode, rules, action.bool("inVideo") ?: false).toJsonObject()
        }
        "resetDay" -> {
            resetDay(state, action.num("clockMs"))
            null
        }
        "validateRules" -> validateRules(action["rules"]).toJsonObject()
        "lockState" -> {
            lockState(state, action.str("reason") ?: "hardcap")
            null
        }
        else -> throw IllegalArgumentException("unknown vector action ${action.str("action")}")
    }
}

fun numbersClose(actual: Number, expected: Number, tolerance: Double): Boolean =
    abs(actual.toDouble() - expected.toDouble()) <= tolerance
