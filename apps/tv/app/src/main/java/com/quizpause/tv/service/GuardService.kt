package com.quizpause.tv.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import com.quizpause.tv.MainActivity
import com.quizpause.tv.BuildConfig
import com.quizpause.tv.R
import com.quizpause.tv.core.AnswerWrongResult
import com.quizpause.tv.core.ApiClient
import com.quizpause.tv.core.ApiException
import com.quizpause.tv.core.AppPrefs
import com.quizpause.tv.core.BindingCopy
import com.quizpause.tv.core.ConfigSnapshot
import com.quizpause.tv.core.DeviceRuntimeStateInput
import com.quizpause.tv.core.DeviceSyncRequest
import com.quizpause.tv.core.DeviceSyncResponse
import com.quizpause.tv.core.EngineEvent
import com.quizpause.tv.core.EngineState
import com.quizpause.tv.core.FACTORY_RULES
import com.quizpause.tv.core.MINUTE_MS
import com.quizpause.tv.core.MODE_CHALLENGE
import com.quizpause.tv.core.MODE_GENTLE
import com.quizpause.tv.core.ModelParser
import com.quizpause.tv.core.QuizAnswerResult
import com.quizpause.tv.core.QuizQuestion
import com.quizpause.tv.core.QuestionBank
import com.quizpause.tv.core.QueuedEvent
import com.quizpause.tv.core.QueuedUsage
import com.quizpause.tv.core.RuleParams
import com.quizpause.tv.core.SyncEvent
import com.quizpause.tv.core.SyncUsage
import com.quizpause.tv.core.advance
import com.quizpause.tv.core.answerCorrect
import com.quizpause.tv.core.answerWrong
import com.quizpause.tv.core.applyConfig
import com.quizpause.tv.core.activateBypass
import com.quizpause.tv.core.chooseRest
import com.quizpause.tv.core.createState
import com.quizpause.tv.core.displayRemainingMinutes
import com.quizpause.tv.core.displayWatchedMinutes
import com.quizpause.tv.core.endBypassState
import com.quizpause.tv.core.engineStateFromPersist
import com.quizpause.tv.core.enterVideo
import com.quizpause.tv.core.formatAnswerCorrectCopy
import com.quizpause.tv.core.formatBypassBadge
import com.quizpause.tv.core.formatCountdown
import com.quizpause.tv.core.formatDateKey
import com.quizpause.tv.core.formatHourMinute
import com.quizpause.tv.core.formatIsoUtc
import com.quizpause.tv.core.formatLockCopy
import com.quizpause.tv.core.formatParentLockCopy
import com.quizpause.tv.core.floorMinutes
import com.quizpause.tv.core.formatRestCopy
import com.quizpause.tv.core.resolveGuardStatus
import com.quizpause.tv.core.EmptyJsonObject
import com.quizpause.tv.core.encodeJson
import com.quizpause.tv.core.jsonObjectOf
import com.quizpause.tv.core.toPersistJson
import com.quizpause.tv.core.leaveVideo
import com.quizpause.tv.core.maxAllowedMinutes
import com.quizpause.tv.core.modeName
import com.quizpause.tv.core.parseIsoUtc
import com.quizpause.tv.core.resetDay
import com.quizpause.tv.core.reevaluate
import java.util.TimeZone
import kotlinx.serialization.json.JsonObject
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class GuardService : Service() {
    private lateinit var prefs: AppPrefs
    private lateinit var api: ApiClient
    private lateinit var clock: ClockCalibrator
    private lateinit var interruption: InterruptionController
    private lateinit var overlay: OverlayController
    private lateinit var usageMonitor: UsageMonitor
    private lateinit var questionBank: QuestionBank

    private val handler = Handler(Looper.getMainLooper())
    private val ioExecutor: ExecutorService = Executors.newFixedThreadPool(3)
    private val usageQueue = ArrayList<QueuedUsage>()
    private val eventQueue = ArrayList<QueuedEvent>()

    private var engine: EngineState = createState()
    private var foregroundPackage: String? = null
    private var activeInVideo = false
    private var screenOn = true
    private var dreaming = false
    private var lastGuardStatus: String? = null
    private var currentDay = ""
    private var utcOffsetMinutes = 480
    private var sessionId: String? = null
    private var lastLeftAtMs = 0.0
    private var pendingChildMs = 0.0
    private var pendingParentMs = 0.0
    private var online = true
    private var lastNetworkError: String? = null
    private var overlayError: String? = null
    private var lastPersistAt = 0L
    private var lastNotificationAt = 0L
    private var lastSyncWallMs = 0L
    private var networkInFlight = false
    private var foregroundStarted = false
    private var receiverRegistered = false
    private var debugExtraPackages = setOf<String>()
    private var debugClockOffsetMs = 0L
    private var debugSimulatedForeground = false
    private var strictLockEnabled = false
    private var forceLockActive = false
    private var forceLockRevision = 0
    private var lockShownKey: String? = null
    private val sseExecutor: ExecutorService = Executors.newSingleThreadExecutor()
    @Volatile private var sseCancelled = false
    private var sseStarted = false
    private var sseRefreshPending = false
    private var lastTriggerEvent = "none"
    private var lastTriggerSource = "none"
    private var lastTriggerReason = ""
    private var configuredManageds = ArrayList<String>()

    private var activeGateId: String? = null
    private var currentQuestion: QuizQuestion? = null
    private var currentQuestionOnline = false
    private var quizPhase = QuizPhase.NONE
    private var pendingQuestion = false
    private var pendingAnswerInFlight = false
    private var questionSeq = 0
    private var attemptSeq = 0
    private var autoRunnable: Runnable? = null
    private var lastWrongStreak = 0
    private var narrator: MediaPlayer? = null

    private enum class QuizPhase { NONE, LOADING, QUESTION, WRONG, CORRECT, REST_CONFIRM }

    private val tickRunnable = object : Runnable {
        override fun run() {
            tick()
            if (prefs.isBound) handler.postDelayed(this, TICK_MS)
        }
    }

    private val networkRunnable = object : Runnable {
        override fun run() {
            runNetworkIfNeeded()
            if (prefs.isBound) handler.postDelayed(this, NETWORK_INTERVAL_MS)
        }
    }

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    screenOn = false
                    dreaming = false
                    Log.i(TAG, "screen off; timer paused")
                    refreshVideoPresence()
                    disableActiveVideo()
                    syncOverlayToState()
                }
                Intent.ACTION_SCREEN_ON -> {
                    screenOn = true
                    Log.i(TAG, "screen on; timer resumed")
                    refreshVideoPresence()
                    syncOverlayToState()
                }
                Intent.ACTION_DREAMING_STARTED -> {
                    dreaming = true
                    Log.i(TAG, "screensaver started; timer paused")
                    refreshVideoPresence()
                    disableActiveVideo()
                    syncOverlayToState()
                }
                Intent.ACTION_DREAMING_STOPPED -> {
                    dreaming = false
                    Log.i(TAG, "screensaver stopped; timer resumed")
                    refreshVideoPresence()
                    syncOverlayToState()
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        prefs = AppPrefs(this)
        api = ApiClient()
        clock = ClockCalibrator(prefs)
        interruption = InterruptionController(this)
        questionBank = loadQuestionBank()
        overlay = OverlayController(this, overlayCallbacks, interruption)
        usageMonitor = UsageMonitor(this) { pkg ->
            if (!debugSimulatedForeground) {
                foregroundPackage = pkg
                refreshVideoPresence()
            }
        }
        loadConfiguredManageds()
        restoreState()
        createNotificationChannel()
        screenOn = (getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive
        Log.i(TAG, "service created bound=${prefs.isBound} screenOn=$screenOn")
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureForeground()
        handleDebugIntent(intent)
        if (prefs.isBound) {
            startRuntime()
            publishRuntime()
            when (intent?.action) {
                ACTION_DEBUG_ADVANCE -> handleDebugAdvance(intent)
                ACTION_DEBUG_SIMULATE -> handleDebugSimulate(intent)
                ACTION_DEBUG_ANSWER -> handleDebugAnswer(intent)
                ACTION_DEBUG_OFFLINE -> handleDebugOffline(intent)
                ACTION_DEBUG_DUMP -> emitStateLog("debug_dump")
                else -> Unit
            }
        } else {
            emitStateLog("unbound")
        }
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        handler.removeCallbacks(tickRunnable)
        handler.removeCallbacks(networkRunnable)
        cancelAuto()
        stopNarrator()
        usageMonitor.stop()
        unregisterScreen()
        overlay.hideInteractive()
        overlay.hideBypassBadge()
        interruption.release()
        sseCancelled = true
        sseRefreshPending = false
        sseExecutor.shutdownNow()
        ioExecutor.shutdownNow()
        if (instance === this) instance = null
        Log.i(TAG, "service destroyed")
        super.onDestroy()
    }

    private fun startRuntime() {
        if (!startedRuntime) {
            startedRuntime = true
            usageMonitor.start()
            registerScreen()
            refreshVideoPresence()
            handler.post(tickRunnable)
            handler.postDelayed(networkRunnable, 400)
            startEventStream()
            Log.i(TAG, "runtime started")
        }
    }

    private var startedRuntime = false

    private fun ensureForeground() {
        if (foregroundStarted) return
        try {
            startForeground(NOTIFICATION_ID, buildNotification())
            foregroundStarted = true
        } catch (e: Exception) {
            Log.e(TAG, "startForeground failed", e)
        }
    }

    private fun loadQuestionBank(): QuestionBank {
        return try {
            val raw = assets.open("questions.json").use { input ->
                input.readBytes().toString(Charsets.UTF_8)
            }
            QuestionBank.parse(raw)
        } catch (e: Exception) {
            Log.e(TAG, "question bank load failed", e)
            QuestionBank(emptyList())
        }
    }

    private fun loadConfiguredManageds() {
        configuredManageds = ArrayList()
        runCatching {
            for (app in prefs.loadManagedApps()) {
                if (app.packageName.isNotBlank()) configuredManageds.add(app.packageName)
            }
        }
    }

    private fun restoreState() {
        val restored = prefs.loadEngine()
        val now = clock.nowMs() + debugClockOffsetMs
        engine = restored ?: createState(
            clockMs = now.toDouble(),
            mode = MODE_CHALLENGE,
            rules = FACTORY_RULES,
            configEpoch = prefs.appliedEpoch,
        )
        if (BuildConfig.DEBUG) {
            engine.rules = debugAdjustedRules(engine.rules)
        }
        strictLockEnabled = prefs.strictLockEnabled
        forceLockActive = prefs.forceLockActive
        forceLockRevision = prefs.forceLockRevision
        currentDay = prefs.currentDay.takeIf { it.isNotEmpty() } ?: formatDateKey(now, currentUtcOffset(now))
        prefs.currentDay = currentDay
        pendingChildMs = prefs.pendingChildMs.toDouble()
        pendingParentMs = prefs.pendingParentMs.toDouble()
        sessionId = prefs.sessionId
        usageQueue.clear()
        usageQueue.addAll(prefs.loadQueuedUsage())
        eventQueue.clear()
        eventQueue.addAll(prefs.loadQueuedEvents())
        if (prefs.isBound && engine.clockMs > 0.0 && now > engine.clockMs) {
            val gapMin = min((now - engine.clockMs) / MINUTE_MS, 12 * 60.0)
            if (gapMin > 0.001) {
                val beforeGate = engine.stats.gateTriggers
                val events = advance(engine, gapMin, watching = false)
                engine.clockMs = now.toDouble()
                processEngineEvents(events, beforeGate, "elapsed_resume")
            }
        } else if (!prefs.isBound) {
            engine.clockMs = now.toDouble()
        }
        lastSyncWallMs = System.currentTimeMillis() - 9000
        publishRuntime()
    }

    private fun debugAdjustedRules(rules: RuleParams): RuleParams {
        val interval = BuildConfig.DEBUG_INTERVAL_MINUTES
        if (!BuildConfig.DEBUG || interval <= 0) return rules
        return rules.copy(S = min(rules.S, interval))
    }

    private fun currentUtcOffset(epochMs: Long): Int {
        val tz = TimeZone.getDefault()
        return tz.getOffset(epochMs) / 60_000
    }

    private fun isEffectiveInVideo(): Boolean {
        if (!prefs.isBound || !prefs.guarded) return false
        if (!screenOn || dreaming) return false
        val pkg = foregroundPackage ?: return false
        return isManagedPackage(pkg)
    }

    private fun currentGuardStatus(): String =
        resolveGuardStatus(
            screenOn = screenOn,
            dreaming = dreaming,
            inManagedApp = foregroundPackage?.let { isManagedPackage(it) } == true,
        )

    private fun refreshGuardStatus() {
        val next = currentGuardStatus()
        if (next == lastGuardStatus) return
        lastGuardStatus = next
        if (prefs.isBound) requestImmediateRefresh()
    }

    private fun isManagedPackage(pkg: String): Boolean {
        if (pkg == packageName) return false
        if (pkg in debugExtraPackages) return true
        if (configuredManageds.isNotEmpty() && pkg in configuredManageds) return true
        return pkg in DEFAULT_MANAGED_PACKAGES
    }

    private fun refreshVideoPresence() {
        refreshGuardStatus()
        val effective = isEffectiveInVideo()
        if (effective == activeInVideo) return
        activeInVideo = effective
        if (effective) {
            handleEnterVideo()
        } else {
            handleLeaveVideo()
        }
        publishRuntime()
    }

    private fun handleEnterVideo() {
        if (!prefs.isBound || !prefs.guarded) return
        val events = enterVideo(engine)
        val now = currentEngineNow()
        if (sessionId == null || (lastLeftAtMs > 0 && now - lastLeftAtMs > 10 * MINUTE_MS)) {
            sessionId = newId("ses_")
            prefs.sessionId = sessionId
        }
        lastLeftAtMs = 0.0
        processEngineEvents(events, engine.stats.gateTriggers, "enter_video")
        logState("enterVideo")
        syncOverlayToState()
        persist()
    }

    private fun handleLeaveVideo() {
        if (!prefs.isBound) return
        val gateWasOpen = engine.gateOpen
        leaveVideo(engine)
        if (gateWasOpen && engine.gateSuspended) {
            enqueueGateSuspended()
        }
        lastLeftAtMs = currentEngineNow()
        cancelQuizFlow(keepGateId = true)
        overlay.hideInteractive()
        overlay.hideBypassBadge()
        flushUsage(force = true)
        logState("leaveVideo")
        persist()
    }

    private fun disableActiveVideo() {
        if (activeInVideo) {
            activeInVideo = false
            handleLeaveVideo()
            publishRuntime()
        }
    }

    private fun currentEngineNow(): Double = (clock.nowMs() + debugClockOffsetMs).toDouble()

    private fun tick() {
        if (!prefs.isBound) {
            publishRuntime()
            return
        }
        try {
            val now = clock.nowMs() + debugClockOffsetMs
            val offset = currentUtcOffset(now)
            utcOffsetMinutes = offset
            val dayKey = formatDateKey(now, offset)
            if (currentDay.isEmpty()) {
                currentDay = dayKey
                prefs.currentDay = currentDay
            } else if (dayKey != currentDay) {
                flushUsage(force = true, dayOverride = currentDay)
                currentDay = dayKey
                prefs.currentDay = currentDay
                resetForNewDay(now)
            }
            refreshVideoPresence()
            val beforeGate = engine.stats.gateTriggers
            val beforeWatched = engine.watchedMin
            val beforeParent = engine.parentMin
            val dtMs = now - engine.clockMs
            if (dtMs > 0.5) {
                val dtMin = dtMs / MINUTE_MS
                val watching = activeInVideo && prefs.guarded && !forceLockActive && quizPhase == QuizPhase.NONE && !overlay.isInteractiveShowing
                val events = advance(engine, dtMin, watching = watching)
                engine.clockMs = now.toDouble()
                val childDelta = (engine.watchedMin - beforeWatched) * MINUTE_MS
                val parentDelta = (engine.parentMin - beforeParent) * MINUTE_MS
                if (childDelta > 0) pendingChildMs += childDelta
                if (parentDelta > 0) pendingParentMs += parentDelta
                processEngineEvents(events, beforeGate, "timer_tick")
            } else if (dtMs < -1000) {
                engine.clockMs = now.toDouble()
            }
            if (overlay.currentKind == OverlayKind.REST_COUNTDOWN && engine.restActive) {
                val ends = engine.restEndsAt
                if (ends != null) {
                    val remaining = max(0.0, (ends - engine.clockMs) / 1000.0)
                    overlay.updateRestCountdown(formatCountdown(remaining))
                }
            }
            if (pendingChildMs >= 5000 || pendingParentMs >= 5000) {
                flushUsage(force = false)
            }
            syncOverlayToState()
            if (now - lastPersistAt >= 5000) {
                persist()
                lastPersistAt = now
            }
            if (now - lastNotificationAt >= 5000) {
                updateNotification()
                lastNotificationAt = now
            }
            publishRuntime()
        } catch (e: Exception) {
            Log.e(TAG, "tick failed", e)
        }
    }

    private fun resetForNewDay(now: Long) {
        cancelQuizFlow(keepGateId = false)
        overlay.hideInteractive(resumePlayback = activeInVideo)
        overlay.hideBypassBadge()
        resetDay(engine, now.toDouble())
        engine.clockMs = now.toDouble()
        activeGateId = null
        sessionId = null
        lastLeftAtMs = 0.0
        pendingChildMs = 0.0
        pendingParentMs = 0.0
        prefs.pendingChildMs = 0L
        prefs.pendingParentMs = 0L
        prefs.sessionId = null
        prefs.currentDay = currentDay
        logState("dayReset")
        persist()
        syncOverlayToState()
    }

    private fun processEngineEvents(
        events: List<EngineEvent>,
        previousGateTriggers: Int,
        source: String = "state_change",
    ) {
        for (event in events) {
            when (event) {
                is EngineEvent.GateOpen -> {
                    recordTrigger("gate_open", "continuous_or_quota", source)
                    if (engine.stats.gateTriggers > previousGateTriggers) {
                        activeGateId = newId("gate_")
                        enqueueEvent("gate_open", jsonObjectOf("gateId" to activeGateId))
                    } else if (activeGateId == null) {
                        activeGateId = newId("gate_")
                    }
                    if (activeInVideo) syncOverlayToState()
                }
                is EngineEvent.Lock -> {
                    recordTrigger("lock", event.reason, source)
                    enqueueEvent("lock", jsonObjectOf("reason" to event.reason))
                    activeGateId = null
                    cancelQuizFlow(keepGateId = false)
                    endSession()
                    if (activeInVideo) syncOverlayToState()
                }
                is EngineEvent.RestStart -> {
                    recordTrigger("rest_start", "interval", source)
                    enqueueEvent(
                        "rest_start",
                        jsonObjectOf("minutesLabel" to event.minutesLabel, "restMinutes" to event.restMinutes),
                    )
                    if (activeInVideo) syncOverlayToState()
                }
                is EngineEvent.RestEnd -> {
                    enqueueEvent("rest_end", EmptyJsonObject)
                    if (activeInVideo) syncOverlayToState()
                }
                is EngineEvent.BypassExpired -> {
                    if (engine.locked && engine.lockReason == "bypass") {
                        enqueueEvent("lock", jsonObjectOf("reason" to "bypass"))
                        activeGateId = null
                        cancelQuizFlow(keepGateId = false)
                        endSession()
                    }
                    if (activeInVideo) syncOverlayToState()
                }
                is EngineEvent.UnlockedByRules -> {
                    enqueueEvent("unlocked_by_rules", EmptyJsonObject)
                    if (activeInVideo) syncOverlayToState()
                }
                is EngineEvent.Locked -> {
                    if (activeInVideo) syncOverlayToState()
                }
                is EngineEvent.GateClosed -> {
                    activeGateId = null
                    cancelQuizFlow(keepGateId = false)
                    if (activeInVideo) syncOverlayToState()
                }
                is EngineEvent.GatePending -> {
                    if (activeInVideo) syncOverlayToState()
                }
                is EngineEvent.GateSuspended -> {
                    if (activeInVideo) syncOverlayToState()
                }
                is EngineEvent.BypassEnded -> Unit
                is EngineEvent.LeftVideo -> Unit
            }
        }
        if (events.isNotEmpty()) logState("events=${events.joinToString(",") { eventName(it) }}")
    }

    private fun recordTrigger(event: String, reason: String, source: String) {
        lastTriggerEvent = event
        lastTriggerReason = reason
        lastTriggerSource = source
        Log.i(
            TAG,
            "TRIGGER event=$event reason=$reason source=$source watchedMin=${engine.watchedMin} continuousMin=${engine.continuousMin} S=${engine.rules.S} R=${engine.rules.R} H=${engine.rules.H} gateOpen=${engine.gateOpen} locked=${engine.locked} restActive=${engine.restActive}",
        )
    }

    private fun eventName(event: EngineEvent): String = when (event) {
        is EngineEvent.GateOpen -> "gate-open"
        is EngineEvent.Lock -> "lock:${event.reason}"
        is EngineEvent.RestStart -> "rest-start"
        is EngineEvent.RestEnd -> "rest-end"
        is EngineEvent.BypassExpired -> "bypass-expired"
        is EngineEvent.Locked -> "locked"
        is EngineEvent.UnlockedByRules -> "unlocked-by-rules"
        is EngineEvent.GateClosed -> "gate-closed"
        is EngineEvent.GatePending -> "gate-pending"
        is EngineEvent.GateSuspended -> "gate-suspended"
        is EngineEvent.BypassEnded -> "bypass-ended"
        is EngineEvent.LeftVideo -> "left-video"
    }

    private fun syncOverlayToState() {
        val boundGuarded = prefs.isBound && prefs.guarded
        val displayActive = screenOn && !dreaming
        val forceVisible = boundGuarded && displayActive && forceLockActive
        if (forceVisible) {
            overlay.hideBypassBadge()
            if (overlay.currentKind != OverlayKind.LOCK || lockShownKey != "force") {
                cancelQuizFlow(keepGateId = true)
                overlay.showLock(formatParentLockCopy())
                lockShownKey = "force"
                Log.i(TAG, "lock overlay shown reason=force_lock")
            }
            return
        }
        val strictVisible = boundGuarded && displayActive && engine.locked && strictLockEnabled && engine.bypass?.active != true
        val canOverlay = boundGuarded && activeInVideo
        if (!canOverlay && !strictVisible) {
            lockShownKey = null
            overlay.hideInteractive()
            overlay.hideBypassBadge()
            return
        }
        if (!canOverlay && strictVisible) {
            overlay.hideBypassBadge()
            val key = "rule:${engine.lockReason}"
            if (overlay.currentKind != OverlayKind.LOCK || lockShownKey != key) {
                overlay.showLock(formatLockCopy(engine.lockReason))
                lockShownKey = key
                Log.i(TAG, "lock overlay shown reason=${engine.lockReason} strict=true")
            }
            return
        }
        if (engine.bypass?.active == true) {
            if (quizPhase != QuizPhase.NONE) cancelQuizFlow(keepGateId = true)
            lockShownKey = null
            overlay.hideInteractive(resumePlayback = true)
            val ends = engine.bypass?.endsAt ?: 0.0
            val label = formatBypassBadge(formatHourMinute(ends.toLong(), utcOffsetMinutes))
            overlay.showBypassBadge(label)
            return
        }
        overlay.hideBypassBadge()
        if (engine.locked) {
            val key = "rule:${engine.lockReason}"
            if (overlay.currentKind != OverlayKind.LOCK || lockShownKey != key) {
                overlay.showLock(formatLockCopy(engine.lockReason))
                lockShownKey = key
                Log.i(TAG, "lock overlay shown reason=${engine.lockReason}")
            }
            return
        }
        lockShownKey = null
        if (engine.restActive && engine.mode == MODE_GENTLE) {
            val ends = engine.restEndsAt
            val remaining = if (ends != null) max(0.0, (ends - engine.clockMs) / 1000.0) else 0.0
            if (overlay.currentKind == OverlayKind.REST_COUNTDOWN) {
                overlay.updateRestCountdown(formatCountdown(remaining))
            } else {
                overlay.showRestCountdown(formatRestCopy(engine.watchedMin, remaining))
            }
            return
        }
        if (quizPhase != QuizPhase.NONE) return
        if (engine.gateOpen && engine.mode == MODE_CHALLENGE) {
            startQuestionFlow()
            return
        }
        if (overlay.isInteractiveShowing) overlay.hideInteractive(resumePlayback = true)
    }

    private fun startEventStream() {
        if (sseStarted) return
        sseStarted = true
        sseExecutor.execute {
            var backoffMs = 1000L
            while (!sseCancelled) {
                val token = prefs.deviceToken
                if (!prefs.isBound || token.isNullOrBlank()) {
                    try {
                        Thread.sleep(1000)
                    } catch (e: InterruptedException) {
                        break
                    }
                    continue
                }
                try {
                    Log.i(TAG, "sse connecting")
                    api.openEventStream(
                        token,
                        onEvent = {
                            handler.post { requestImmediateRefresh() }
                        },
                        isCancelled = { sseCancelled || !prefs.isBound },
                    )
                    backoffMs = 1000L
                } catch (e: Exception) {
                    if (sseCancelled) break
                    Log.w(TAG, "sse disconnected: ${e.message}")
                }
                if (sseCancelled) break
                try {
                    Thread.sleep(backoffMs)
                } catch (e: InterruptedException) {
                    break
                }
                backoffMs = min(backoffMs * 2, 10000L)
            }
        }
    }

    private fun startQuestionFlow() {
        if (quizPhase != QuizPhase.NONE || !engine.gateOpen || !activeInVideo || !prefs.guarded) return
        if (engine.bypass?.active == true) return
        if (activeGateId == null) activeGateId = newId("gate_")
        val level = if (engine.wrongStreak >= 2) "easy" else "normal"
        requestQuestion(level)
    }

    private fun requestQuestion(level: String) {
        pendingQuestion = true
        quizPhase = QuizPhase.LOADING
        currentQuestion = null
        val seq = ++questionSeq
        val tier = prefs.ageTier
        val exclude = prefs.recentQuestionIds(tier)
        val token = prefs.deviceToken
        if (online && prefs.isBound && token != null) {
            if (activeInVideo) overlay.showLoading()
            ioExecutor.execute {
                val outcome = runCatching {
                    api.getNextQuestion(
                        deviceToken = token,
                        day = currentDay,
                        utcOffsetMinutes = utcOffsetMinutes,
                        level = level,
                        excludeQuestionIds = exclude,
                    )
                }
                handler.post {
                    if (seq != questionSeq || quizPhase != QuizPhase.LOADING) return@post
                    outcome.fold(
                        onSuccess = { question ->
                            if (question.id.isNotBlank() && question.options.isNotEmpty()) {
                                deliverQuestion(question, fromApi = true)
                            } else {
                                deliverLocalFallback(seq, level)
                            }
                        },
                        onFailure = { error ->
                            handleRequestError(error)
                            if (seq == questionSeq && quizPhase == QuizPhase.LOADING) {
                                deliverLocalFallback(seq, level)
                            }
                        },
                    )
                }
            }
        } else {
            deliverLocalFallback(seq, level)
        }
    }

    private fun handleRequestError(error: Throwable) {
        if (error is ApiException) {
            if (error.code == "DEVICE_UNBOUND" || error.code == "UNAUTHORIZED") {
                handleUnbound()
                return
            }
            if (error.code == "NETWORK_ERROR" || error.httpStatus >= 500 || error.httpStatus == 0) {
                online = false
                lastNetworkError = error.message
            }
        } else {
            online = false
            lastNetworkError = error.message ?: "网络错误"
        }
    }

    private fun deliverLocalFallback(seq: Int, level: String) {
        if (seq != questionSeq || quizPhase != QuizPhase.LOADING) return
        val question = pickLocalQuestion(level)
        if (question == null) {
            pendingQuestion = false
            quizPhase = QuizPhase.NONE
            overlay.hideInteractive()
            Log.w(TAG, "no local question available")
            return
        }
        deliverQuestion(question, fromApi = false)
    }

    private fun pickLocalQuestion(level: String): QuizQuestion? {
        val tier = prefs.ageTier
        val exclude = prefs.recentQuestionIds(tier)
        return questionBank.pick(tier, level, exclude)
    }

    private fun deliverQuestion(question: QuizQuestion, fromApi: Boolean) {
        currentQuestion = question
        currentQuestionOnline = fromApi
        pendingQuestion = false
        pendingAnswerInFlight = false
        quizPhase = QuizPhase.QUESTION
        prefs.addRecentQuestionId(question.tier, question.id)
        if (activeInVideo) overlay.showQuestion(question)
        Log.i(TAG, "question shown id=${question.id} tier=${question.tier} level=${question.level} online=$fromApi")
        playQuestionNarration(question)
        logState("question")
        publishRuntime()
    }

    private fun playQuestionNarration(question: QuizQuestion) {
        if (question.tier != "3-5") return
        val audioPath = question.audio?.prompt ?: return
        playAssetAudio(audioPath)
    }

    private fun playAssetAudio(path: String) {
        stopNarrator()
        try {
            val afd = assets.openFd(path)
            val player = MediaPlayer()
            player.setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
            afd.close()
            player.setOnCompletionListener { stopNarrator() }
            player.prepare()
            player.start()
            narrator = player
        } catch (e: Exception) {
            Log.w(TAG, "audio unavailable path=$path")
        }
    }

    private fun stopNarrator() {
        val player = narrator
        narrator = null
        if (player != null) {
            runCatching { player.stop() }
            runCatching { player.release() }
        }
    }

    private fun onOptionSelected(index: Int) {
        if (quizPhase != QuizPhase.QUESTION) return
        if (pendingAnswerInFlight) return
        val question = currentQuestion ?: return
        if (index !in question.options.indices) return
        pendingAnswerInFlight = true
        val attemptId = newId("att_")
        val gateId = activeGateId ?: newId("gate_").also { activeGateId = it }
        attemptSeq += 1
        val seq = attemptSeq
        val token = prefs.deviceToken
        if (currentQuestionOnline && online && prefs.isBound && token != null) {
            ioExecutor.execute {
                val outcome = runCatching {
                    api.answerQuiz(
                        deviceToken = token,
                        attemptId = attemptId,
                        questionId = question.id,
                        optionIndex = index,
                        day = currentDay,
                        utcOffsetMinutes = utcOffsetMinutes,
                        gateId = gateId,
                    )
                }
                handler.post {
                    if (seq != attemptSeq || quizPhase != QuizPhase.QUESTION) return@post
                    outcome.fold(
                        onSuccess = { result -> handleOnlineAnswer(result) },
                        onFailure = { error ->
                            if (error is ApiException && (error.code == "DEVICE_UNBOUND" || error.code == "UNAUTHORIZED")) {
                                handleUnbound()
                                return@post
                            }
                            if (error is ApiException && error.code == "NETWORK_ERROR") {
                                online = false
                                lastNetworkError = error.message
                            }
                            val localQuestion = questionBank.findById(question.id)
                            if (localQuestion != null) {
                                handleLocalAnswer(
                                    question = localQuestion,
                                    optionIndex = index,
                                    attemptId = attemptId,
                                    gateId = gateId,
                                    recordEvent = true,
                                )
                            } else {
                                pendingAnswerInFlight = false
                                currentQuestion = null
                                quizPhase = QuizPhase.NONE
                                requestQuestion(if (engine.wrongStreak >= 2) "easy" else "normal")
                            }
                        },
                    )
                }
            }
        } else {
            val localQuestion = questionBank.findById(question.id) ?: question
            if (localQuestion.options.any { it.correct == true }) {
                handleLocalAnswer(localQuestion, index, attemptId, gateId, recordEvent = true)
            } else {
                pendingAnswerInFlight = false
                requestQuestion(if (engine.wrongStreak >= 2) "easy" else "normal")
            }
        }
    }

    private fun handleOnlineAnswer(result: QuizAnswerResult) {
        pendingAnswerInFlight = false
        if (quizPhase != QuizPhase.QUESTION) return
        val question = currentQuestion ?: return
        val gateId = activeGateId ?: newId("gate_").also { activeGateId = it }
        if (result.correct) {
            val local = answerCorrect(engine) ?: return
            val reward = result.reward
            val gainMinutes = reward?.gainMinutes ?: floorMinutes(local.gain)
            val truncated = reward?.truncated ?: local.truncated
            val remainingMinutes: Double = if (reward != null) {
                engine.k = reward.kAfter
                floorMinutes(reward.remainingSeconds / 60.0).toDouble()
            } else {
                local.remaining
            }
            val copy = formatAnswerCorrectCopy(gainMinutes, truncated, remainingMinutes, engine.rules.H)
            quizPhase = QuizPhase.CORRECT
            overlay.showCorrect(copy, engine.rules.H, remainingMinutes)
            scheduleAuto(2400) { finishCorrect() }
            Log.i(TAG, "answer correct online id=${question.id} gain=$gainMinutes truncated=$truncated")
            logState("answerCorrect")
            persist()
            publishRuntime()
        } else {
            val wrong = answerWrong(engine)
            val streak = wrong?.wrongStreak ?: engine.wrongStreak
            lastWrongStreak = streak
            val displayQuestion = question.copy(
                explain = result.explain,
                options = question.options.mapIndexed { idx, option ->
                    option.copy(correct = idx == result.correctIndex)
                },
            )
            currentQuestion = displayQuestion
            quizPhase = QuizPhase.WRONG
            overlay.showWrong(displayQuestion, streak)
            scheduleAuto(4500) { nextQuestionAfterWrong() }
            Log.i(TAG, "answer wrong online id=${question.id} streak=$streak")
            logState("answerWrong")
            publishRuntime()
        }
    }

    private fun handleLocalAnswer(
        question: QuizQuestion,
        optionIndex: Int,
        attemptId: String,
        gateId: String,
        recordEvent: Boolean,
    ) {
        pendingAnswerInFlight = false
        if (quizPhase != QuizPhase.QUESTION) return
        val option = question.options.getOrNull(optionIndex) ?: return
        val correct = option.correct == true
        val explain = question.explain
        if (correct) {
            val local = answerCorrect(engine) ?: return
            val gainMinutes = floorMinutes(local.gain)
            val remainingSeconds = floorMinutes(local.remaining * 60.0)
            if (recordEvent) {
                val rewardData = jsonObjectOf(
                    "gainMinutes" to gainMinutes,
                    "truncated" to local.truncated,
                    "allowedMinutes" to floorMinutes(local.allowed),
                    "remainingSeconds" to remainingSeconds,
                    "kAfter" to engine.k,
                )
                enqueueEvent(
                    "quiz_answer",
                    jsonObjectOf(
                        "attemptId" to attemptId,
                        "gateId" to gateId,
                        "questionId" to question.id,
                        "optionIndex" to optionIndex,
                        "correct" to true,
                        "wrongStreakAfter" to engine.wrongStreak,
                        "easyNext" to false,
                        "reward" to rewardData,
                    ),
                )
            }
            val copy = formatAnswerCorrectCopy(gainMinutes, local.truncated, local.remaining, engine.rules.H)
            currentQuestion = question
            quizPhase = QuizPhase.CORRECT
            overlay.showCorrect(copy, engine.rules.H, local.remaining)
            scheduleAuto(2400) { finishCorrect() }
            Log.i(TAG, "answer correct local id=${question.id} gain=$gainMinutes truncated=${local.truncated}")
            logState("answerCorrect")
            persist()
            publishRuntime()
        } else {
            val wrong: AnswerWrongResult? = answerWrong(engine)
            val streak = wrong?.wrongStreak ?: engine.wrongStreak
            lastWrongStreak = streak
            if (recordEvent) {
                enqueueEvent(
                    "quiz_answer",
                    jsonObjectOf(
                        "attemptId" to attemptId,
                        "gateId" to gateId,
                        "questionId" to question.id,
                        "optionIndex" to optionIndex,
                        "correct" to false,
                        "wrongStreakAfter" to streak,
                        "easyNext" to (wrong?.easyNext ?: (streak >= 2)),
                        "reward" to null,
                    ),
                )
            }
            val displayQuestion = question.copy(
                explain = explain,
                options = question.options.mapIndexed { idx, opt ->
                    opt.copy(correct = idx == question.correctIndex)
                },
            )
            currentQuestion = displayQuestion
            quizPhase = QuizPhase.WRONG
            overlay.showWrong(displayQuestion, streak)
            scheduleAuto(4500) { nextQuestionAfterWrong() }
            Log.i(TAG, "answer wrong local id=${question.id} streak=$streak")
            logState("answerWrong")
            publishRuntime()
        }
    }

    private fun scheduleAuto(delayMs: Long, action: () -> Unit) {
        cancelAuto()
        val runnable = Runnable {
            autoRunnable = null
            action()
        }
        autoRunnable = runnable
        handler.postDelayed(runnable, delayMs)
    }

    private fun cancelAuto() {
        autoRunnable?.let { handler.removeCallbacks(it) }
        autoRunnable = null
    }

    private fun finishCorrect() {
        cancelAuto()
        if (quizPhase != QuizPhase.CORRECT) return
        quizPhase = QuizPhase.NONE
        currentQuestion = null
        currentQuestionOnline = false
        pendingAnswerInFlight = false
        activeGateId = null
        overlay.hideInteractive(resumePlayback = true)
        stopNarrator()
        Log.i(TAG, "quiz dismissed after correct answer")
        logState("correctDismissed")
        persist()
        publishRuntime()
    }

    private fun nextQuestionAfterWrong() {
        cancelAuto()
        if (quizPhase != QuizPhase.WRONG) return
        stopNarrator()
        quizPhase = QuizPhase.NONE
        currentQuestion = null
        currentQuestionOnline = false
        pendingAnswerInFlight = false
        val level = if (engine.wrongStreak >= 2) "easy" else "normal"
        requestQuestion(level)
        logState("wrongNext")
        publishRuntime()
    }

    private fun handleRestButton() {
        if (quizPhase != QuizPhase.QUESTION) return
        cancelAuto()
        stopNarrator()
        quizPhase = QuizPhase.REST_CONFIRM
        overlay.showRestConfirm()
        Log.i(TAG, "rest confirm shown")
        logState("restConfirm")
        publishRuntime()
    }

    private fun handleRestContinue() {
        if (quizPhase != QuizPhase.REST_CONFIRM) return
        val question = currentQuestion
        if (question != null) {
            quizPhase = QuizPhase.QUESTION
            overlay.showQuestion(question)
            playQuestionNarration(question)
            logState("restContinue")
        } else {
            quizPhase = QuizPhase.NONE
            overlay.hideInteractive()
            syncOverlayToState()
        }
        publishRuntime()
    }

    private fun handleRestConfirm() {
        if (quizPhase != QuizPhase.REST_CONFIRM) return
        cancelAuto()
        stopNarrator()
        chooseRest(engine)
        enqueueGateSuspended()
        quizPhase = QuizPhase.NONE
        currentQuestion = null
        currentQuestionOnline = false
        pendingAnswerInFlight = false
        overlay.hideInteractive()
        launchHome()
        Log.i(TAG, "child chose rest; gate suspended")
        logState("chooseRest")
        persist()
        publishRuntime()
    }

    private fun handleBackFromOverlay() {
        if (quizPhase == QuizPhase.REST_CONFIRM) {
            handleRestContinue()
        }
    }

    private fun handleFeedbackConfirm() {
        when (quizPhase) {
            QuizPhase.CORRECT -> finishCorrect()
            QuizPhase.WRONG -> nextQuestionAfterWrong()
            else -> Unit
        }
    }

    private fun cancelQuizFlow(keepGateId: Boolean) {
        cancelAuto()
        stopNarrator()
        questionSeq += 1
        attemptSeq += 1
        quizPhase = QuizPhase.NONE
        pendingQuestion = false
        pendingAnswerInFlight = false
        currentQuestion = null
        currentQuestionOnline = false
        if (!keepGateId) activeGateId = null
        overlayError = null
    }

    private fun enqueueGateSuspended() {
        val gateId = activeGateId
        enqueueEvent("gate_suspended", jsonObjectOf("gateId" to gateId))
    }

    private fun endSession() {
        flushUsage(force = true)
        sessionId = null
        prefs.sessionId = null
    }

    private fun flushUsage(force: Boolean, dayOverride: String? = null) {
        val childSeconds = (pendingChildMs / 1000.0).toInt()
        val parentSeconds = (pendingParentMs / 1000.0).toInt()
        if (childSeconds <= 0 && parentSeconds <= 0) {
            if (force) savePendingAccumulators()
            return
        }
        val day = dayOverride ?: currentDay
        if (childSeconds > 0) {
            pendingChildMs = max(0.0, pendingChildMs - childSeconds * 1000.0)
            if (sessionId == null) {
                sessionId = newId("ses_")
                prefs.sessionId = sessionId
            }
            usageQueue.add(
                QueuedUsage(
                    day = day,
                    usage = SyncUsage(newId("use_"), "child", childSeconds, sessionId),
                ),
            )
        }
        if (parentSeconds > 0) {
            pendingParentMs = max(0.0, pendingParentMs - parentSeconds * 1000.0)
            usageQueue.add(
                QueuedUsage(
                    day = day,
                    usage = SyncUsage(newId("use_"), "parent", parentSeconds, null),
                ),
            )
        }
        savePendingAccumulators()
        saveQueues()
        Log.i(TAG, "usage queued day=$day child=$childSeconds parent=$parentSeconds queue=${usageQueue.size}")
    }

    private fun savePendingAccumulators() {
        prefs.pendingChildMs = pendingChildMs.toLong()
        prefs.pendingParentMs = pendingParentMs.toLong()
    }

    private fun enqueueEvent(type: String, data: JsonObject) {
        val occurred = formatIsoUtc(clock.nowMs() + debugClockOffsetMs)
        val event = SyncEvent(newId("evt_"), type, occurred, data)
        eventQueue.add(QueuedEvent(currentDay, event))
        saveQueues()
        Log.i(TAG, "event queued type=$type id=${event.clientEventId}")
    }

    private fun saveQueues() {
        prefs.saveQueuedUsage(usageQueue)
        prefs.saveQueuedEvents(eventQueue)
    }

    private fun requestImmediateRefresh() {
        if (sseCancelled) return
        lastSyncWallMs = 0
        if (networkInFlight) {
            sseRefreshPending = true
            return
        }
        runNetworkIfNeeded()
    }

    private fun flushPendingServerRefresh() {
        if (sseCancelled || !sseRefreshPending) return
        sseRefreshPending = false
        lastSyncWallMs = 0
        runNetworkIfNeeded()
    }

    private fun runNetworkIfNeeded() {
        if (!prefs.isBound || networkInFlight) return
        val token = prefs.deviceToken ?: return
        val nowWall = System.currentTimeMillis()
        val shouldSync = usageQueue.isNotEmpty() || eventQueue.isNotEmpty() || (nowWall - lastSyncWallMs > 9000)
        if (shouldSync) {
            val batchDay = pickBatchDay()
            val usageBatch = usageQueue.filter { it.day == batchDay }.take(100)
            val eventBatch = eventQueue.filter { it.day == batchDay }.take(100)
            val state = buildSyncState()
            val request = DeviceSyncRequest(
                day = batchDay,
                utcOffsetMinutes = utcOffsetMinutes,
                batchId = newId("bat_"),
                appliedEpoch = prefs.appliedEpoch,
                usage = usageBatch.map { it.usage },
                events = eventBatch.map { it.event },
                state = state,
            )
            networkInFlight = true
            ioExecutor.execute {
                val outcome = runCatching { api.sync(token, request) }
                handler.post {
                    networkInFlight = false
                    outcome.fold(
                        onSuccess = { response -> handleSyncSuccess(response) },
                        onFailure = { handleNetworkFailure(it) },
                    )
                    flushPendingServerRefresh()
                }
            }
        } else {
            networkInFlight = true
            ioExecutor.execute {
                val outcome = runCatching { api.getConfig(token) }
                handler.post {
                    networkInFlight = false
                    outcome.fold(
                        onSuccess = { config -> handleConfigSuccess(config) },
                        onFailure = { handleNetworkFailure(it) },
                    )
                    flushPendingServerRefresh()
                }
            }
        }
    }

    private fun pickBatchDay(): String {
        val days = ArrayList<String>()
        usageQueue.forEach { days.add(it.day) }
        eventQueue.forEach { days.add(it.day) }
        return days.filter { it.isNotEmpty() }.minOrNull() ?: currentDay
    }

    private fun buildSyncState(): DeviceRuntimeStateInput {
        val restEndsIso = if (engine.restActive && engine.restEndsAt != null) {
            formatIsoUtc(engine.restEndsAt!!.toLong())
        } else {
            null
        }
        return DeviceRuntimeStateInput(
            continuousSeconds = max(0, (engine.continuousMin * 60.0).roundToInt()),
            wrongStreak = engine.wrongStreak,
            gateOpen = engine.gateOpen,
            gateSuspended = engine.gateSuspended,
            restActive = engine.restActive,
            restEndsAt = restEndsIso,
            locked = engine.locked,
            lockReason = engine.lockReason,
            guardStatus = currentGuardStatus(),
        )
    }

    private fun handleSyncSuccess(response: DeviceSyncResponse) {
        online = true
        lastNetworkError = null
        lastSyncWallMs = System.currentTimeMillis()
        if (response.serverTime.isNotBlank()) clock.syncFromServer(response.serverTime)
        val accepted = (response.acceptedUsageIds + response.duplicateUsageIds).toSet()
        val acceptedEvents = (response.acceptedEventIds + response.duplicateEventIds).toSet()
        if (accepted.isNotEmpty()) {
            usageQueue.removeAll { it.usage.usageId in accepted }
        }
        if (acceptedEvents.isNotEmpty()) {
            eventQueue.removeAll { it.event.clientEventId in acceptedEvents }
        }
        saveQueues()
        applyConfigSnapshot(response.config)
        Log.i(
            TAG,
            "sync ok day=${response.day} acceptedUsage=${response.acceptedUsageIds.size} duplicates=${response.duplicateUsageIds.size} acceptedEvents=${response.acceptedEventIds.size}",
        )
        publishRuntime()
    }

    private fun handleConfigSuccess(config: ConfigSnapshot) {
        online = true
        lastNetworkError = null
        if (config.serverTime.isNotBlank()) clock.syncFromServer(config.serverTime)
        applyConfigSnapshot(config)
        logState("config")
        publishRuntime()
    }

    private fun handleNetworkFailure(error: Throwable) {
        if (error is ApiException && (error.code == "DEVICE_UNBOUND" || error.code == "UNAUTHORIZED")) {
            handleUnbound()
            return
        }
        if (error is ApiException && error.code == "DAY_OUT_OF_RANGE" && error.serverTime != null) {
            clock.syncFromServer(error.serverTime)
            Log.w(TAG, "day out of range; clock synced serverTime=${error.serverTime}")
        }
        online = false
        lastNetworkError = error.message ?: "网络错误"
        Log.w(TAG, "network error code=${(error as? ApiException)?.code ?: "NETWORK"} message=${error.message}")
        publishRuntime()
    }

    private fun applyConfigSnapshot(config: ConfigSnapshot) {
        var overlayDirty = false
        if (strictLockEnabled != config.device.strictLockEnabled) {
            strictLockEnabled = config.device.strictLockEnabled
            prefs.strictLockEnabled = strictLockEnabled
            Log.i(TAG, "strict lock enabled=$strictLockEnabled")
            overlayDirty = true
        }
        val forceLock = config.forceLock
        if (forceLock.revision > forceLockRevision) {
            val wasActive = forceLockActive
            forceLockRevision = forceLock.revision
            forceLockActive = forceLock.active
            prefs.forceLockRevision = forceLockRevision
            prefs.forceLockActive = forceLockActive
            if (forceLockActive && !wasActive) {
                cancelQuizFlow(keepGateId = true)
                Log.i(TAG, "force lock activated id=${forceLock.lockId}")
            } else if (!forceLockActive && wasActive) {
                Log.i(TAG, "force lock ended")
            }
            overlayDirty = true
        }
        if (config.epoch > prefs.appliedEpoch) {
            val knownAge = prefs.ageTier
            prefs.ageTier = config.family.ageTier
            prefs.childNickname = config.family.childNickname
            prefs.membershipPlan = config.family.membership.plan
            prefs.membershipActive = config.family.membership.active
            prefs.membershipExpiresAt = config.family.membership.expiresAt
            prefs.customRulesActive = config.customRulesActive
            prefs.deviceName = config.device.name
            val wasGuarded = prefs.guarded
            prefs.guarded = config.device.guarded
            prefs.suspendReason = config.device.suspendReason
            prefs.saveManagedApps(config.managedApps)
            configuredManageds = ArrayList(config.managedApps.map { it.packageName })
            if (!config.device.guarded && wasGuarded) {
                cancelQuizFlow(keepGateId = false)
                overlay.hideInteractive()
                overlay.hideBypassBadge()
            }
            val desiredInVideo = isEffectiveInVideo()
            if (desiredInVideo != activeInVideo) {
                activeInVideo = desiredInVideo
                if (desiredInVideo) handleEnterVideo() else handleLeaveVideo()
            }
            val beforeGate = engine.stats.gateTriggers
            val result = applyConfig(
                state = engine,
                epoch = config.epoch,
                mode = config.mode,
                rules = config.rules,
                inVideo = activeInVideo && prefs.guarded,
            )
            if (result.applied) {
                prefs.appliedEpoch = config.epoch
                processEngineEvents(result.events, beforeGate, "config_reapply")
                if (BuildConfig.DEBUG) {
                    val adjusted = debugAdjustedRules(engine.rules)
                    if (!adjusted.sameValues(engine.rules)) {
                        engine.rules = adjusted
                        val debugEvents = reevaluate(engine, activeInVideo && prefs.guarded)
                        processEngineEvents(debugEvents, beforeGate, "config_reapply")
                    }
                }
                if (knownAge != config.family.ageTier) {
                    Log.i(TAG, "age tier updated to ${config.family.ageTier} for next question")
                }
                Log.i(
                    TAG,
                    "config applied epoch=${config.epoch} mode=${config.mode} rules=${config.rules} guarded=${config.device.guarded}",
                )
            } else {
                Log.w(TAG, "config apply rejected reason=${result.reason} epoch=${config.epoch}")
            }
            persist()
            syncOverlayToState()
        }
        val expectedRules = debugAdjustedRules(config.rules)
        if (config.epoch == prefs.appliedEpoch && !expectedRules.sameValues(engine.rules)) {
            val beforeGate = engine.stats.gateTriggers
            engine.rules = expectedRules
            Log.i(TAG, "rules normalized for current epoch rules=${engine.rules}")
            val events = reevaluate(engine, activeInVideo && prefs.guarded)
            processEngineEvents(events, beforeGate, "config_reapply")
            persist()
            syncOverlayToState()
        }
        if (config.bypass.revision > prefs.bypassRevision) {
            prefs.bypassRevision = config.bypass.revision
            applyBypass(config)
            persist()
            syncOverlayToState()
        }
        if (overlayDirty) {
            persist()
            syncOverlayToState()
        }
    }

    private fun applyBypass(config: ConfigSnapshot) {
        val bypass = config.bypass
        val targetEndsAt = parseIsoUtc(bypass.endsAt)
        if (bypass.active && targetEndsAt != null) {
            if (engine.bypass?.active != true) {
                val minutes = (bypass.grantedMinutes ?: max(1, (bypass.remainingSeconds + 59) / 60)).toDouble()
                val result = activateBypass(engine, minutes, "parent")
                val started = parseIsoUtc(bypass.startedAt) ?: (targetEndsAt - (minutes * MINUTE_MS).toLong())
                val active = engine.bypass
                if (active != null) {
                    active.startedAt = started.toDouble()
                    active.endsAt = targetEndsAt.toDouble()
                    active.minutes = minutes
                }
                result.log.startClock = started.toDouble()
                result.log.minutes = minutes
                cancelQuizFlow(keepGateId = true)
                endSession()
                overlay.hideInteractive(resumePlayback = true)
                Log.i(TAG, "bypass activated until=$targetEndsAt minutes=$minutes")
            } else {
                val active = engine.bypass
                if (active != null) {
                    active.endsAt = targetEndsAt.toDouble()
                    if (bypass.grantedMinutes != null) {
                        active.minutes = bypass.grantedMinutes.toDouble()
                        engine.unlockLogs.lastOrNull()?.minutes = bypass.grantedMinutes.toDouble()
                    }
                    Log.i(TAG, "bypass extended until=$targetEndsAt")
                }
            }
        } else if (!bypass.active) {
            val active = engine.bypass
            if (active != null && active.active) {
                val nowClock = clock.nowMs() + debugClockOffsetMs
                val endAt = active.endsAt
                if (nowClock.toDouble() >= endAt - 1000.0) {
                    val beforeGate = engine.stats.gateTriggers
                    val deltaMin = max(0.0, (endAt - engine.clockMs) / MINUTE_MS)
                    val events = advance(engine, deltaMin, watching = false)
                    processEngineEvents(events, beforeGate, "bypass_expire")
                    if (engine.locked && engine.lockReason == "bypass") {
                        if (events.none { it is EngineEvent.BypassExpired }) {
                            enqueueEvent("lock", jsonObjectOf("reason" to "bypass"))
                        }
                        activeGateId = null
                        endSession()
                    }
                } else {
                    val resolved = endBypassState(engine)
                    if (resolved?.locked == true) {
                        enqueueEvent("lock", jsonObjectOf("reason" to "bypass"))
                        activeGateId = null
                        endSession()
                    }
                }
                Log.i(TAG, "bypass ended locked=${engine.locked} reason=${engine.lockReason}")
            }
        }
        logState("bypass")
    }

    private fun handleUnbound() {
        Log.i(TAG, "device unbound; returning to onboarding")
        cancelAuto()
        stopNarrator()
        overlay.hideInteractive()
        overlay.hideBypassBadge()
        interruption.release()
        prefs.clearDevice()
        strictLockEnabled = false
        forceLockActive = false
        forceLockRevision = 0
        lockShownKey = null
        sseRefreshPending = false
        usageQueue.clear()
        eventQueue.clear()
        sessionId = null
        lastLeftAtMs = 0.0
        pendingChildMs = 0.0
        pendingParentMs = 0.0
        activeGateId = null
        quizPhase = QuizPhase.NONE
        currentQuestion = null
        activeInVideo = false
        configuredManageds.clear()
        val now = clock.nowMs()
        currentDay = formatDateKey(now, currentUtcOffset(now))
        engine = createState(clockMs = now.toDouble())
        online = true
        lastNetworkError = null
        overlayError = null
        logState("unbound")
        publishRuntime()
        try {
            startActivity(
                Intent(this, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            )
        } catch (e: Exception) {
            Log.w(TAG, "launch binding screen failed", e)
        }
        stopSelf()
    }

    private fun persist() {
        if (!prefs.isBound) return
        prefs.saveEngine(engine)
        prefs.currentDay = currentDay
        prefs.sessionId = sessionId
        prefs.pendingChildMs = pendingChildMs.toLong()
        prefs.pendingParentMs = pendingParentMs.toLong()
        lastPersistAt = currentEngineNow().toLong()
    }

    private fun newId(prefix: String): String = prefix + UUID.randomUUID().toString().replace("-", "").take(20)

    private fun formatRemainingLabel(): String {
        val allowed = maxAllowedMinutes(engine)
        val remaining = displayRemainingMinutes(allowed, engine.watchedMin)
        val watched = displayWatchedMinutes(engine.watchedMin)
        return "今天已看 ${watched} 分钟 · 还能看 ${remaining} 分钟"
    }

    private fun launchHome() {
        try {
            val intent = Intent(Intent.ACTION_MAIN).apply {
                addCategory(Intent.CATEGORY_HOME)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        } catch (e: Exception) {
            Log.w(TAG, "launch home failed", e)
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
            CHANNEL_ID,
            "答题续看守护",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "守护运行时的常驻状态通知"
            setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val bypassActive = engine.bypass?.active == true
        val title = when {
            !prefs.isBound -> "答题续看"
            bypassActive -> "答题续看 · 家长授权中"
            engine.locked -> "答题续看 · 已锁定"
            engine.gateOpen || engine.gateSuspended -> "答题续看 · 待答题"
            engine.restActive -> "答题续看 · 休息中"
            else -> "答题续看 · 守护中"
        }
        val text = if (!prefs.isBound) {
            "尚未绑定电视"
        } else if (!prefs.guarded) {
            "会员已到期，请续费"
        } else if (bypassActive) {
            val ends = engine.bypass?.endsAt ?: 0.0
            formatBypassBadge(formatHourMinute(ends.toLong(), utcOffsetMinutes))
        } else {
            "${modeName(engine.mode)} · ${formatRemainingLabel()}"
        }
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            flags,
        )
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle(title)
            .setContentText(text)
            .setSmallIcon(R.drawable.ic_ui_leaf)
            .setContentIntent(openIntent)
            .setCategory(Notification.CATEGORY_SERVICE)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build()
    }

    private fun updateNotification() {
        if (!foregroundStarted) return
        try {
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.notify(NOTIFICATION_ID, buildNotification())
        } catch (e: Exception) {
            Log.w(TAG, "notification update failed", e)
        }
    }

    private fun registerScreen() {
        if (receiverRegistered) return
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_DREAMING_STARTED)
            addAction(Intent.ACTION_DREAMING_STOPPED)
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(screenReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                registerReceiver(screenReceiver, filter)
            }
            receiverRegistered = true
        } catch (e: Exception) {
            Log.w(TAG, "register screen receiver failed", e)
        }
    }

    private fun unregisterScreen() {
        if (!receiverRegistered) return
        try {
            unregisterReceiver(screenReceiver)
        } catch (e: Exception) {
            Log.w(TAG, "unregister screen receiver failed", e)
        }
        receiverRegistered = false
    }

    private fun publishRuntime() {
        GuardRuntime.publish(
            RuntimeSnapshot(
                bound = prefs.isBound,
                serverBaseUrl = BuildConfig.API_BASE_URL,
                guarded = prefs.guarded,
                suspendReason = prefs.suspendReason,
                mode = engine.mode,
                rules = engine.rules,
                ageTier = prefs.ageTier,
                childNickname = prefs.childNickname,
                deviceName = prefs.deviceName,
                membershipPlan = prefs.membershipPlan,
                membershipActive = prefs.membershipActive,
                engine = engineStateFromPersist(engine.toPersistJson()) ?: engine,
                bypassActive = engine.bypass?.active == true,
                bypassEndsAtMs = engine.bypass?.endsAt?.toLong() ?: 0L,
                online = online,
                overlayError = overlayError,
                inManagedVideo = activeInVideo,
                lastNetworkError = lastNetworkError,
            ),
        )
    }

    private fun logState(reason: String) {
        val allowed = maxAllowedMinutes(engine)
        val remaining = displayRemainingMinutes(allowed, engine.watchedMin)
        val map = jsonObjectOf(
            "reason" to reason,
            "bound" to prefs.isBound,
            "online" to online,
            "mode" to engine.mode,
            "tier" to prefs.ageTier,
            "watchedMin" to engine.watchedMin,
            "allowedMin" to allowed,
            "remainingMin" to remaining,
            "continuousMin" to engine.continuousMin,
            "parentMin" to engine.parentMin,
            "k" to engine.k,
            "locked" to engine.locked,
            "lockReason" to engine.lockReason,
            "gateOpen" to engine.gateOpen,
            "gateSuspended" to engine.gateSuspended,
            "restActive" to engine.restActive,
            "restEndsAt" to engine.restEndsAt,
            "rules" to engine.rules.toJsonObject(),
            "strictLockEnabled" to strictLockEnabled,
            "forceLockActive" to forceLockActive,
            "forceLockRevision" to forceLockRevision,
            "wrongStreak" to engine.wrongStreak,
            "bypassActive" to (engine.bypass?.active == true),
            "bypassEndsAt" to engine.bypass?.endsAt,
            "inVideo" to activeInVideo,
            "foreground" to foregroundPackage,
            "guardStatus" to currentGuardStatus(),
            "quizPhase" to quizPhase.name,
            "questionId" to currentQuestion?.id,
            "overlayKind" to overlay.currentKind.name,
            "overlayError" to overlayError,
            "lastTriggerEvent" to lastTriggerEvent,
            "lastTriggerSource" to lastTriggerSource,
            "lastTriggerReason" to lastTriggerReason,
            "debugOffline" to api.debugOffline,
            "queueUsage" to usageQueue.size,
            "queueEvents" to eventQueue.size,
        )
        Log.i(TAG, "STATE_JSON ${encodeJson(map)}")
    }

    private fun handleDebugIntent(intent: Intent?) {
        if (intent == null) return
        if (!isDebuggable()) return
        when (intent.action) {
            ACTION_DEBUG_SIMULATE -> {
                val pkg = intent.getStringExtra("pkg")
                if (!pkg.isNullOrBlank()) {
                    debugExtraPackages = debugExtraPackages + pkg
                    debugSimulatedForeground = true
                    foregroundPackage = pkg
                    refreshVideoPresence()
                    Log.i(TAG, "debug simulated foreground=$pkg")
                } else {
                    debugSimulatedForeground = false
                    usageMonitor.setSimulatedForeground(null)
                    foregroundPackage = usageMonitor.foregroundPackage
                    refreshVideoPresence()
                    Log.i(TAG, "debug simulated foreground cleared")
                }
                publishRuntime()
            }
            ACTION_DEBUG_DUMP -> emitStateLog("debug_dump")
        }
    }

    private fun handleDebugAdvance(intent: Intent) {
        if (!isDebuggable()) return
        val minutes = intent.getDoubleExtra("minutes", 1.0)
        if (minutes <= 0) return
        debugClockOffsetMs += (minutes * MINUTE_MS).toLong()
        val beforeGate = engine.stats.gateTriggers
        val beforeWatched = engine.watchedMin
        val beforeParent = engine.parentMin
        val watching = activeInVideo && prefs.guarded && !forceLockActive && quizPhase == QuizPhase.NONE && !overlay.isInteractiveShowing
        val events = advance(engine, minutes, watching = watching)
        val childDelta = (engine.watchedMin - beforeWatched) * MINUTE_MS
        val parentDelta = (engine.parentMin - beforeParent) * MINUTE_MS
        if (childDelta > 0) pendingChildMs += childDelta
        if (parentDelta > 0) pendingParentMs += parentDelta
        processEngineEvents(events, beforeGate, "debug_advance")
        if (pendingChildMs >= 1000 || pendingParentMs >= 1000 || engine.watchedMin > beforeWatched) {
            flushUsage(force = true)
        }
        if (overlay.currentKind == OverlayKind.REST_COUNTDOWN && engine.restActive && engine.restEndsAt != null) {
            val remaining = max(0.0, (engine.restEndsAt!! - engine.clockMs) / 1000.0)
            overlay.updateRestCountdown(formatCountdown(remaining))
        }
        syncOverlayToState()
        logState("debugAdvance:$minutes")
        persist()
        publishRuntime()
    }

    private fun handleDebugSimulate(intent: Intent) {
        if (!isDebuggable()) return
        val pkg = intent.getStringExtra("pkg")
        if (!pkg.isNullOrBlank()) {
            debugExtraPackages = debugExtraPackages + pkg
            debugSimulatedForeground = true
            foregroundPackage = pkg
            refreshVideoPresence()
            Log.i(TAG, "debug simulated foreground=$pkg")
        } else {
            debugSimulatedForeground = false
            foregroundPackage = usageMonitor.foregroundPackage
            refreshVideoPresence()
            Log.i(TAG, "debug simulated foreground cleared")
        }
        logState("debugSimulate")
        publishRuntime()
    }

    private fun handleDebugOffline(intent: Intent) {
        if (!isDebuggable()) return
        val offline = intent.getBooleanExtra("on", true)
        api.debugOffline = offline
        if (offline) {
            online = false
            lastNetworkError = "调试模拟离线"
            Log.i(TAG, "debug offline on")
            logState("debugOfflineOn")
        } else {
            Log.i(TAG, "debug offline off")
            logState("debugOfflineOff")
            requestImmediateRefresh()
        }
        publishRuntime()
    }

    private fun handleDebugAnswer(intent: Intent) {
        if (!isDebuggable()) return
        if (quizPhase != QuizPhase.QUESTION) {
            Log.w(TAG, "debug answer ignored phase=$quizPhase")
            return
        }
        val question = currentQuestion ?: return
        val correct = intent.getBooleanExtra("correct", false)
        val index = if (correct) {
            if (currentQuestionOnline) {
                questionBank.findById(question.id)?.correctIndex ?: intent.getIntExtra("index", 0)
            } else {
                question.correctIndex
            }
        } else {
            intent.getIntExtra("index", if (question.correctIndex == 0) 1 else 0)
        }
        Log.i(TAG, "debug answer correct=$correct index=$index questionId=${question.id}")
        onOptionSelected(index)
    }

    private fun emitStateLog(reason: String) {
        logState(reason)
    }

    private fun isDebuggable(): Boolean =
        (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0

    private val overlayCallbacks = object : OverlayController.Callbacks {
        override fun onOption(index: Int) = onOptionSelected(index)
        override fun onListen() {
            val question = currentQuestion
            if (quizPhase == QuizPhase.QUESTION && question != null) {
                val text = question.audio?.prompt
                if (text != null) playAssetAudio(text) else Log.i(TAG, "listen requested id=${question.id}")
            }
        }
        override fun onRest() = handleRestButton()
        override fun onRestContinue() = handleRestContinue()
        override fun onRestConfirm() = handleRestConfirm()
        override fun onWrongNext() = nextQuestionAfterWrong()
        override fun onFeedbackConfirm() = handleFeedbackConfirm()
        override fun onBack() = handleBackFromOverlay()
        override fun onOverlayFailure(message: String) {
            overlayError = message
            Log.e(TAG, "overlay failure: $message")
            publishRuntime()
        }
    }

    class ClockCalibrator(private val prefs: AppPrefs) {
        private var baseServerMs: Long
        private var baseElapsedMs: Long
        private var baseWallMs: Long

        init {
            val savedServer = prefs.clockServerMs
            val savedWall = prefs.clockSavedWallMs
            val nowWall = System.currentTimeMillis()
            val nowElapsed = SystemClock.elapsedRealtime()
            if (savedServer > 0L && savedWall > 0L) {
                baseServerMs = savedServer
                baseWallMs = savedWall
                val wallDelta = nowWall - savedWall
                baseElapsedMs = nowElapsed - wallDelta
            } else {
                baseServerMs = nowWall
                baseWallMs = nowWall
                baseElapsedMs = nowElapsed
                persist()
            }
        }

        fun nowMs(): Long = baseServerMs + (SystemClock.elapsedRealtime() - baseElapsedMs)

        fun syncFromServer(serverTimeIso: String) {
            val ms = parseIsoUtc(serverTimeIso) ?: return
            baseServerMs = ms
            baseElapsedMs = SystemClock.elapsedRealtime()
            baseWallMs = System.currentTimeMillis()
            persist()
        }

        private fun persist() {
            prefs.clockServerMs = baseServerMs
            prefs.clockSavedWallMs = baseWallMs
        }
    }

    companion object {
        const val TAG = "QuizPause"
        const val ACTION_DEBUG_SIMULATE = "com.quizpause.tv.action.DEBUG_SIMULATE"
        const val ACTION_DEBUG_ADVANCE = "com.quizpause.tv.action.DEBUG_ADVANCE"
        const val ACTION_DEBUG_ANSWER = "com.quizpause.tv.action.DEBUG_ANSWER"
        const val ACTION_DEBUG_OFFLINE = "com.quizpause.tv.action.DEBUG_OFFLINE"
        const val ACTION_DEBUG_DUMP = "com.quizpause.tv.action.DEBUG_DUMP"

        private const val CHANNEL_ID = "quizpause_guard"
        private const val NOTIFICATION_ID = 42
        private const val TICK_MS = 1000L
        private const val NETWORK_INTERVAL_MS = 3000L

        val DEFAULT_MANAGED_PACKAGES = setOf(
            "com.sony.dtv.smartmediaapp",
            "com.sony.dtv.tvx",
            "com.xiaodianshi.tv.yst",
            "com.gitv.tv",
            "com.gitvdemo.video",
            "com.qiyi.video.tv",
            "com.ktcp.video",
            "com.tvb.youku",
            "com.cibn.tv",
            "com.sohu.tv",
            "com.hunantv.imgo.tv",
            "com.google.android.youtube.tv",
            "com.android.tv",
            "com.brouken.player",
        )

        @Volatile
        var instance: GuardService? = null
            private set

        fun start(context: Context) {
            val intent = Intent(context, GuardService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun startDebug(context: Context, action: String, configure: (Intent.() -> Unit)? = null) {
            val intent = Intent(context, GuardService::class.java).setAction(action)
            configure?.invoke(intent)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }
    }
}
