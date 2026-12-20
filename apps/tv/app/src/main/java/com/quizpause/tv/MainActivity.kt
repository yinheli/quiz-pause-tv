package com.quizpause.tv

import android.app.Activity
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import com.quizpause.tv.core.AnswerCorrectCopy
import com.quizpause.tv.core.ApiClient
import com.quizpause.tv.core.ApiException
import com.quizpause.tv.core.AppPrefs
import com.quizpause.tv.core.BindingCopy
import com.quizpause.tv.core.BindingPollResult
import com.quizpause.tv.core.BindingTicket
import com.quizpause.tv.core.ConfigSnapshot
import com.quizpause.tv.core.EngineState
import com.quizpause.tv.core.Json
import com.quizpause.tv.core.MODE_CHALLENGE
import com.quizpause.tv.core.MODE_GENTLE
import com.quizpause.tv.core.ModelParser
import com.quizpause.tv.core.QuizCopy
import com.quizpause.tv.core.ageTierLabel
import com.quizpause.tv.core.createState
import com.quizpause.tv.core.displayRemainingMinutes
import com.quizpause.tv.core.displayWatchedMinutes
import com.quizpause.tv.core.formatBypassBadge
import com.quizpause.tv.core.formatDateKey
import com.quizpause.tv.core.formatHourMinute
import com.quizpause.tv.core.formatLockCopy
import com.quizpause.tv.core.formatModeRuleCardLine
import com.quizpause.tv.core.formatPairCode
import com.quizpause.tv.core.formatRuleDescription
import com.quizpause.tv.core.formatTodayStatusCopy
import com.quizpause.tv.core.maxAllowedMinutes
import com.quizpause.tv.core.modeName
import com.quizpause.tv.core.parseIsoUtc
import com.quizpause.tv.service.GuardRuntime
import com.quizpause.tv.service.GuardService
import com.quizpause.tv.service.Permissions
import com.quizpause.tv.service.RuntimeSnapshot
import com.quizpause.tv.ui.MascotView
import com.quizpause.tv.ui.QrView
import com.quizpause.tv.ui.TvColors
import com.quizpause.tv.ui.UiKit
import java.util.TimeZone
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private lateinit var prefs: AppPrefs
    private lateinit var api: ApiClient
    private val handler = Handler(Looper.getMainLooper())
    private val ioExecutor: ExecutorService = Executors.newSingleThreadExecutor()

    private lateinit var rootContainer: FrameLayout
    private var screenHost: FrameLayout? = null
    private var currentScreen = ""
    private var homeRoot: View? = null
    private var homeViews: HomeViews? = null

    private var onboardingViews: OnboardingViews? = null
    private var bindingViews: BindingViews? = null

    private var bindingTicket: BindingTicket? = null
    private var bindingLoading = false
    private var bindingPollInFlight = false
    private var bindingOffline = false
    private var bindingError: String? = null
    private var bindingAutoAttempted = false

    private var settingsOpen = false
    private var settingsOverlay: View? = null

    private var uiLoopRunning = false
    private val uiLoop = object : Runnable {
        override fun run() {
            if (!uiLoopRunning) return
            val desired = desiredScreen()
            if (desired != currentScreen) {
                renderScreen(force = true)
            } else if (desired == SCREEN_HOME) {
                updateHome()
            }
            handler.postDelayed(this, UI_LOOP_MS)
        }
    }

    private val bindingPoll = object : Runnable {
        override fun run() {
            if (desiredScreen() != SCREEN_BINDING) return
            val ticket = bindingTicket
            if (ticket != null) {
                pollTicket(ticket)
                handler.postDelayed(this, if (bindingOffline) 3500L else 2000L)
            }
        }
    }

    private val runtimeListener: (RuntimeSnapshot) -> Unit = {
        if (desiredScreen() == SCREEN_HOME) updateHome()
    }

    private data class HomeViews(
        val root: View,
        val statePill: TextView,
        val offlinePill: TextView,
        val eyebrow: TextView,
        val number: TextView,
        val hardCapLabel: TextView,
        val progress: ProgressBar,
        val primaryPill: TextView,
        val modePill: TextView,
        val ruleTitle: TextView,
        val ruleDesc: TextView,
        val ageText: TextView,
        val notes: LinearLayout,
        val foot: TextView,
    )

    private data class OnboardingViews(
        val statusOverlay: TextView,
        val statusUsage: TextView,
        val cardStatus: TextView,
        val manualPath: TextView,
        val detectNote: TextView,
        val grantButton: Button,
        val redetectButton: Button,
        val title: TextView,
        val desc: TextView,
        val permName: TextView,
        val permDesc: TextView,
        val stepText: TextView,
    )

    private data class BindingViews(
        val qrView: QrView,
        val pairCode: TextView,
        val statusText: TextView,
        val refreshButton: Button,
        val serverButton: Button,
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = AppPrefs(this)
        api = ApiClient { prefs.serverBaseUrl }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) !=
            android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 1)
        }
        applyServerFromIntent(intent)
        rootContainer = FrameLayout(this).apply {
            setBackgroundColor(TvColors.cream)
        }
        setContentView(rootContainer)
        if (prefs.isBound) GuardService.start(this)
        GuardRuntime.removeListener(runtimeListener)
        GuardRuntime.addListener(runtimeListener)
        renderScreen(force = true)
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        setIntent(intent)
        applyServerFromIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        applyServerFromIntent(intent)
        if (prefs.isBound) GuardService.start(this)
        renderScreen(force = true)
        uiLoopRunning = true
        handler.removeCallbacks(uiLoop)
        handler.post(uiLoop)
        if (desiredScreen() == SCREEN_BINDING) {
            ensureBindingTicketIfNeeded()
            scheduleBindingPoll()
        }
    }

    override fun onPause() {
        super.onPause()
        uiLoopRunning = false
        handler.removeCallbacks(uiLoop)
        handler.removeCallbacks(bindingPoll)
    }

    override fun onDestroy() {
        GuardRuntime.removeListener(runtimeListener)
        handler.removeCallbacksAndMessages(null)
        ioExecutor.shutdownNow()
        super.onDestroy()
    }

    private fun applyServerFromIntent(intent: Intent?) {
        val value = intent?.getStringExtra("serverUrl") ?: intent?.getStringExtra("qp_server_url") ?: return
        if (value.isBlank()) return
        val normalized = AppPrefs.normalizeBaseUrl(value)
        if (normalized != prefs.serverBaseUrl) {
            prefs.serverBaseUrl = normalized
            resetBindingState()
            Toast.makeText(this, "服务器地址已更新：$normalized", Toast.LENGTH_LONG).show()
        }
    }

    private fun resetBindingState() {
        bindingTicket = null
        bindingLoading = false
        bindingPollInFlight = false
        bindingOffline = false
        bindingError = null
        bindingAutoAttempted = false
        handler.removeCallbacks(bindingPoll)
    }

    private fun desiredScreen(): String {
        val overlayOk = Permissions.canDrawOverlays(this)
        if (!overlayOk) return SCREEN_ONBOARDING_OVERLAY
        val usageOk = Permissions.hasUsageAccess(this)
        if (!usageOk) return SCREEN_ONBOARDING_USAGE
        if (!prefs.isBound) return SCREEN_BINDING
        return SCREEN_HOME
    }

    private fun renderScreen(force: Boolean = false) {
        val desired = desiredScreen()
        if (!force && desired == currentScreen) {
            if (desired == SCREEN_HOME) updateHome()
            return
        }
        val previousScreen = currentScreen
        currentScreen = desired
        Log.i("QuizPause", "screen $desired (from $previousScreen)")
        if (previousScreen == SCREEN_HOME && desired == SCREEN_BINDING) {
            resetBindingState()
        }
        homeRoot = null
        homeViews = null
        onboardingViews = null
        bindingViews = null
        screenHost?.let { rootContainer.removeView(it) }
        val host = FrameLayout(this)
        rootContainer.addView(host, FrameLayout.LayoutParams(-1, -1))
        screenHost = host
        when (desired) {
            SCREEN_ONBOARDING_OVERLAY -> host.addView(buildOnboarding(step = 1))
            SCREEN_ONBOARDING_USAGE -> host.addView(buildOnboarding(step = 2))
            SCREEN_BINDING -> {
                host.addView(buildBindingScreen())
                ensureBindingTicketIfNeeded()
                scheduleBindingPoll()
            }
            else -> {
                val home = buildHome()
                homeRoot = home
                host.addView(home)
                updateHome()
                home.post { home.requestFocus() }
            }
        }
        if (settingsOpen) showSettingsDialog(keepCurrent = true)
    }

    private fun brandView(): LinearLayout {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val mark = FrameLayout(this).apply {
            background = UiKit.sticker(this@MainActivity, TvColors.accent, TvColors.ink, 3f, 14f, TvColors.lineSoft, 4f)
        }
        val leaf = UiKit.iconView(this, R.drawable.ic_ui_leaf, 26f)
        mark.addView(leaf, FrameLayout.LayoutParams(UiKit.dp(this, 26f), UiKit.dp(this, 26f), Gravity.CENTER))
        row.addView(mark, LinearLayout.LayoutParams(UiKit.dp(this, 44f), UiKit.dp(this, 44f)))
        row.addView(UiKit.text(this, "答题续看", 26f, TvColors.ink, 900).apply {
            setPadding(UiKit.dp(this@MainActivity, 12f), 0, 0, 0)
        })
        return row
    }

    private fun dotsView(step: Int): LinearLayout {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 10f) }
        }
        for (i in 1..3) {
            val dot = View(this).apply {
                background = UiKit.sticker(
                    this@MainActivity,
                    when {
                        i < step -> TvColors.sun
                        i == step -> TvColors.accent
                        else -> TvColors.card
                    },
                    TvColors.ink,
                    2f,
                    999f,
                    TvColors.lineSoft,
                    2f,
                )
                layoutParams = LinearLayout.LayoutParams(UiKit.dp(this@MainActivity, 42f), UiKit.dp(this@MainActivity, 10f)).apply {
                    marginEnd = UiKit.dp(this@MainActivity, 9f)
                }
            }
            row.addView(dot)
        }
        return row
    }

    private fun buildOnboarding(step: Int): View {
        val root = FrameLayout(this).apply {
            background = UiKit.backgroundWarm(this@MainActivity)
        }
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(this@MainActivity, 48f), UiKit.dp(this@MainActivity, 22f), UiKit.dp(this@MainActivity, 48f), UiKit.dp(this@MainActivity, 16f))
        }
        root.addView(content, FrameLayout.LayoutParams(-1, -1))
        val top = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        top.addView(brandView())
        top.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        val stepText = UiKit.text(this, "设置守护   第 $step 步 / 共 3 步", 19f, TvColors.ink, 800)
        top.addView(stepText)
        content.addView(top)
        content.addView(dotsView(step))

        val overlayOk = Permissions.canDrawOverlays(this)
        val usageOk = Permissions.hasUsageAccess(this)
        val isOverlayStep = step == 1
        val titleText = if (isOverlayStep) "让到点的提醒，\n能出现在视频上面" else "让电视认出\n正在看的视频应用"
        val descText = if (isOverlayStep) {
            "答题卡、休息倒计时和锁屏都需要显示在正在播放的视频上。没有这项权限，到点就无法提醒，守护不会生效。"
        } else {
            "只有受管的视频应用在前台时才会计时；桌面、设置和其他应用都不算。"
        }
        val permNameText = if (isOverlayStep) "显示在其他应用上层" else "使用情况访问"
        val permDescText = if (isOverlayStep) {
            "允许「答题续看」显示在其他视频应用上方。"
        } else {
            "允许「答题续看」查看当前正在使用的应用。"
        }
        val manualText = if (isOverlayStep) {
            "手动开启：设置 → 应用 → 答题续看 → 显示在其他应用上层 → 允许。"
        } else {
            "手动开启：设置 → 应用 → 特殊应用权限 → 使用情况访问 → 答题续看 → 允许。"
        }

        val main = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(-1, 0, 1f).apply { topMargin = UiKit.dp(this@MainActivity, 10f) }
        }
        val left = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, -2, 1.1f)
        }
        left.addView(UiKit.text(this, titleText, 38f, TvColors.ink, 900, lineSpacingMultiplier = 1.14f))
        left.addView(UiKit.text(this, descText, 19f, TvColors.muted, 600, lineSpacingMultiplier = 1.4f).apply {
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 12f) }
        })
        val statusRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 14f) }
        }
        val statusOverlay = UiKit.chip(this, if (overlayOk) "悬浮窗已开启" else "悬浮窗未开启", 16f).apply {
            layoutParams = LinearLayout.LayoutParams(-2, -2).apply { marginEnd = UiKit.dp(this@MainActivity, 10f) }
        }
        val statusUsage = UiKit.chip(this, if (usageOk) "使用情况已开启" else "使用情况未开启", 16f)
        val granted = if (isOverlayStep) overlayOk else usageOk
        statusRow.addView(statusOverlay)
        statusRow.addView(statusUsage)
        left.addView(statusRow)
        val serverButton = UiKit.button(this, "服务器设置", 17f, primary = false, compact = true).apply {
            layoutParams = LinearLayout.LayoutParams(-2, -2).apply { topMargin = UiKit.dp(this@MainActivity, 12f) }
            setOnClickListener { openSettingsDialog() }
        }
        left.addView(serverButton)
        val manualPath = UiKit.text(this, manualText, 15f, TvColors.warn, 600, lineSpacingMultiplier = 1.35f).apply {
            background = UiKit.sticker(this@MainActivity, TvColors.warnSoft, TvColors.ink, 2f, 12f, TvColors.lineSoft, 3f)
            setPadding(UiKit.dp(this@MainActivity, 11f), UiKit.dp(this@MainActivity, 7f), UiKit.dp(this@MainActivity, 11f), UiKit.dp(this@MainActivity, 9f))
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 10f) }
            visibility = if (!granted) View.VISIBLE else View.GONE
        }
        left.addView(manualPath)

        val right = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = UiKit.sticker(this@MainActivity, TvColors.card, TvColors.ink, 4f, 28f, TvColors.lineSoft, 8f)
            setPadding(UiKit.dp(this@MainActivity, 22f), UiKit.dp(this@MainActivity, 12f), UiKit.dp(this@MainActivity, 22f), UiKit.dp(this@MainActivity, 12f))
            layoutParams = LinearLayout.LayoutParams(0, -2, 0.9f).apply { marginStart = UiKit.dp(this@MainActivity, 42f) }
        }
        val mascotRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val permIcon = FrameLayout(this).apply {
            background = UiKit.sticker(this@MainActivity, TvColors.accentSoft, TvColors.ink, 3f, 18f, TvColors.lineSoft, 4f)
        }
        val iconRes = if (isOverlayStep) R.drawable.ic_ui_overlay else R.drawable.ic_ui_usage
        permIcon.addView(UiKit.iconView(this, iconRes, 34f), FrameLayout.LayoutParams(UiKit.dp(this, 34f), UiKit.dp(this, 34f), Gravity.CENTER))
        mascotRow.addView(permIcon, LinearLayout.LayoutParams(UiKit.dp(this, 64f), UiKit.dp(this, 64f)))
        mascotRow.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        mascotRow.addView(MascotView(this, "wave"), LinearLayout.LayoutParams(UiKit.dp(this, 84f), UiKit.dp(this, 84f)))
        right.addView(mascotRow)
        val permName = UiKit.text(this, permNameText, 23f, TvColors.ink, 900).apply {
            setPadding(0, UiKit.dp(this@MainActivity, 4f), 0, UiKit.dp(this@MainActivity, 2f))
        }
        right.addView(permName)
        val permDesc = UiKit.text(this, permDescText, 17f, TvColors.muted, 600, lineSpacingMultiplier = 1.3f)
        right.addView(permDesc)
        val cardStatus = UiKit.chip(this, if (granted) "已开启" else "还没有开启", 17f).apply {
            layoutParams = LinearLayout.LayoutParams(-2, -2).apply { topMargin = UiKit.dp(this@MainActivity, 10f) }
            setPadding(UiKit.dp(this@MainActivity, 14f), UiKit.dp(this@MainActivity, 8f), UiKit.dp(this@MainActivity, 14f), UiKit.dp(this@MainActivity, 11f))
        }
        right.addView(cardStatus)
        val detectNote = UiKit.text(this, "还没有检测到权限。请按上面的步骤开启，再点一次「重新检测」。", 15f, TvColors.accentDeep, 700, lineSpacingMultiplier = 1.3f).apply {
            visibility = View.GONE
            setPadding(0, UiKit.dp(this@MainActivity, 8f), 0, 0)
        }
        val actions = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 12f) }
        }
        val grantButton = UiKit.button(this, "去开启", 20f, primary = true, compact = true).apply {
            setOnClickListener {
                if (isOverlayStep) Permissions.openOverlaySettings(this@MainActivity)
                else Permissions.openUsageSettings(this@MainActivity)
            }
        }
        val redetectButton = UiKit.button(this, "重新检测", 19f, primary = false, compact = true).apply {
            setOnClickListener {
                val ok = if (isOverlayStep) Permissions.canDrawOverlays(this@MainActivity) else Permissions.hasUsageAccess(this@MainActivity)
                manualPath.visibility = View.VISIBLE
                detectNote.visibility = if (ok) View.GONE else View.VISIBLE
                if (ok) renderScreen(force = true)
            }
        }
        actions.addView(grantButton, LinearLayout.LayoutParams(-2, -2).apply { marginEnd = UiKit.dp(this@MainActivity, 12f) })
        actions.addView(redetectButton, LinearLayout.LayoutParams(-2, -2))
        right.addView(actions)
        right.addView(detectNote)
        main.addView(left)
        main.addView(right)
        content.addView(main)
        onboardingViews = OnboardingViews(
            statusOverlay = statusOverlay,
            statusUsage = statusUsage,
            cardStatus = cardStatus,
            manualPath = manualPath,
            detectNote = detectNote,
            grantButton = grantButton,
            redetectButton = redetectButton,
            title = UiKit.text(this, "", 1f),
            desc = UiKit.text(this, "", 1f),
            permName = permName,
            permDesc = permDesc,
            stepText = stepText,
        )
        root.post { grantButton.requestFocus() }
        return root
    }

    private fun buildBindingScreen(): View {
        val root = FrameLayout(this).apply {
            background = UiKit.backgroundWarm(this@MainActivity)
        }
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(this@MainActivity, 48f), UiKit.dp(this@MainActivity, 22f), UiKit.dp(this@MainActivity, 48f), UiKit.dp(this@MainActivity, 16f))
        }
        root.addView(content, FrameLayout.LayoutParams(-1, -1))
        val top = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        top.addView(brandView())
        top.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        top.addView(UiKit.text(this, "设置守护   第 3 步 / 共 3 步", 19f, TvColors.ink, 800))
        content.addView(top)
        content.addView(dotsView(3))

        val main = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(-1, 0, 1f).apply { topMargin = UiKit.dp(this@MainActivity, 10f) }
        }
        val left = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
        }
        left.addView(UiKit.text(this, BindingCopy.guideTitle, 36f, TvColors.ink, 900, lineSpacingMultiplier = 1.16f))
        left.addView(UiKit.text(this, BindingCopy.guideDesc, 19f, TvColors.muted, 600, lineSpacingMultiplier = 1.4f).apply {
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 12f) }
        })
        val points = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 14f) }
        }
        listOf("1 打开小程序", "2 扫一扫", "3 确认绑定").forEachIndexed { index, label ->
            points.addView(UiKit.chip(this, label, 15f, TvColors.card, TvColors.ink).apply {
                layoutParams = LinearLayout.LayoutParams(-2, -2).apply {
                    marginEnd = UiKit.dp(this@MainActivity, if (index < 2) 10f else 0f)
                }
            })
        }
        left.addView(points)
        left.addView(UiKit.text(this, BindingCopy.guideAssist, 17f, TvColors.muted, 600, lineSpacingMultiplier = 1.4f).apply {
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 14f) }
        })
        val leftActions = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 14f) }
        }
        val serverButton = UiKit.button(this, "服务器设置", 17f, primary = false, compact = true).apply {
            setOnClickListener { openSettingsDialog() }
        }
        leftActions.addView(serverButton)
        left.addView(leftActions)

        val right = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = UiKit.sticker(this@MainActivity, TvColors.card, TvColors.ink, 4f, 30f, TvColors.lineSoft, 8f)
            setPadding(UiKit.dp(this@MainActivity, 20f), UiKit.dp(this@MainActivity, 16f), UiKit.dp(this@MainActivity, 20f), UiKit.dp(this@MainActivity, 16f))
            layoutParams = LinearLayout.LayoutParams(0, -2, 1.05f).apply { marginStart = UiKit.dp(this@MainActivity, 30f) }
        }
        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        headerRow.addView(UiKit.text(this, BindingCopy.qrCaption, 19f, TvColors.muted, 700))
        headerRow.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        headerRow.addView(UiKit.iconView(this, R.drawable.ic_ui_refresh, 22f, TvColors.accentDeep))
        right.addView(headerRow)
        val bodyRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 10f) }
        }
        val qrView = QrView(this).apply {
            layoutParams = LinearLayout.LayoutParams(UiKit.dp(this@MainActivity, 204f), UiKit.dp(this@MainActivity, 204f))
        }
        bodyRow.addView(qrView)
        val info = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, -2, 1f).apply { marginStart = UiKit.dp(this@MainActivity, 22f) }
        }
        info.addView(UiKit.text(this, BindingCopy.pairCaption, 19f, TvColors.muted, 700))
        val pairCode = UiKit.text(this, "--- ---", 34f, TvColors.ink, 900).apply {
            setPadding(0, UiKit.dp(this@MainActivity, 4f), 0, UiKit.dp(this@MainActivity, 2f))
            includeFontPadding = false
        }
        info.addView(pairCode)
        info.addView(UiKit.text(this, BindingCopy.pairNote, 19f, TvColors.muted, 600))
        val statusText = UiKit.text(this, BindingCopy.validity, 16f, TvColors.muted, 600, lineSpacingMultiplier = 1.35f).apply {
            setPadding(0, UiKit.dp(this@MainActivity, 12f), 0, UiKit.dp(this@MainActivity, 10f))
        }
        info.addView(statusText)
        val refreshButton = UiKit.button(this, BindingCopy.refresh, 19f, primary = true, compact = true).apply {
            layoutParams = LinearLayout.LayoutParams(-1, -2)
            setOnClickListener { refreshTicket() }
        }
        info.addView(refreshButton)
        bodyRow.addView(info)
        right.addView(bodyRow)
        val mascot = MascotView(this, "hello").apply {
            layoutParams = LinearLayout.LayoutParams(UiKit.dp(this@MainActivity, 52f), UiKit.dp(this@MainActivity, 52f)).apply {
                gravity = Gravity.END
            }
        }
        right.addView(mascot)
        main.addView(left)
        main.addView(right)
        content.addView(main)

        bindingViews = BindingViews(qrView, pairCode, statusText, refreshButton, serverButton)
        updateBindingUi()
        root.post { refreshButton.requestFocus() }
        return root
    }

    private fun updateBindingUi() {
        val views = bindingViews ?: return
        val ticket = bindingTicket
        views.qrView.setPayload(ticket?.qrPayload)
        views.pairCode.text = if (ticket != null) formatPairCode(ticket.pairCode) else "--- ---"
        val status = when {
            bindingLoading -> "正在生成绑定码…"
            bindingOffline -> BindingCopy.offlineHint
            !bindingError.isNullOrBlank() -> bindingError ?: ""
            ticket != null -> BindingCopy.validity
            else -> BindingCopy.validity
        }
        views.statusText.text = status
        views.statusText.setTextColor(
            if (bindingOffline || !bindingError.isNullOrBlank()) TvColors.warn else TvColors.muted,
        )
        views.refreshButton.text = if (ticket == null) "重新生成绑定码" else BindingCopy.refresh
        views.refreshButton.isEnabled = !bindingLoading
        views.refreshButton.alpha = if (bindingLoading) 0.55f else 1f
    }

    private fun ensureBindingTicketIfNeeded() {
        if (currentScreen != SCREEN_BINDING) return
        if (bindingTicket != null || bindingLoading || bindingAutoAttempted) return
        bindingAutoAttempted = true
        requestNewTicket()
    }

    private fun requestNewTicket() {
        if (bindingLoading) return
        bindingLoading = true
        bindingOffline = false
        bindingError = null
        updateBindingUi()
        val urlBefore = prefs.serverBaseUrl
        ioExecutor.execute {
            val result = runCatching {
                api.createBindingTicket(
                    installationId = prefs.installationId,
                    deviceName = prefs.deviceName,
                    model = Build.MODEL ?: "Android TV",
                    androidVersion = Build.VERSION.RELEASE ?: "",
                    appVersion = appVersionName(),
                )
            }
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                bindingLoading = false
                if (prefs.serverBaseUrl != urlBefore) return@runOnUiThread
                result.fold(
                    onSuccess = { ticket ->
                        bindingTicket = ticket
                        bindingError = null
                        bindingOffline = false
                        bindingPollInFlight = false
                        Log.i("QuizPause", "binding ticket created id=${ticket.ticketId} pairCode=${ticket.pairCode}")
                        updateBindingUi()
                        scheduleBindingPoll()
                    },
                    onFailure = { error ->
                        bindingTicket = null
                        handleBindingError(error)
                    },
                )
            }
        }
    }

    private fun refreshTicket() {
        val ticket = bindingTicket
        if (ticket == null) {
            bindingAutoAttempted = true
            requestNewTicket()
            return
        }
        if (bindingLoading) return
        bindingLoading = true
        bindingOffline = false
        bindingError = null
        updateBindingUi()
        ioExecutor.execute {
            val result = runCatching { api.refreshBindingTicket(ticket.ticketId, ticket.pollToken) }
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                bindingLoading = false
                result.fold(
                    onSuccess = { next ->
                        bindingTicket = next
                        bindingError = null
                        bindingOffline = false
                        bindingPollInFlight = false
                        Log.i("QuizPause", "binding ticket refreshed id=${next.ticketId} pairCode=${next.pairCode}")
                        updateBindingUi()
                        scheduleBindingPoll()
                    },
                    onFailure = { error ->
                        val apiError = error as? ApiException
                        when {
                            apiError?.code == "BINDING_TICKET_ALREADY_CLAIMED" -> {
                                updateBindingUi()
                                pollTicket(ticket)
                            }
                            apiError?.code == "BINDING_TICKET_EXPIRED" ||
                                apiError?.code == "NOT_FOUND" ||
                                apiError?.httpStatus == 410 ||
                                apiError?.httpStatus == 404 -> {
                                bindingTicket = null
                                bindingAutoAttempted = true
                                requestNewTicket()
                            }
                            else -> handleBindingError(error)
                        }
                    },
                )
            }
        }
    }

    private fun scheduleBindingPoll() {
        handler.removeCallbacks(bindingPoll)
        if (currentScreen == SCREEN_BINDING && bindingTicket != null) {
            handler.postDelayed(bindingPoll, 1800)
        }
    }

    private fun pollTicket(ticket: BindingTicket) {
        if (bindingPollInFlight || bindingLoading) return
        bindingPollInFlight = true
        ioExecutor.execute {
            val result = runCatching { api.pollBindingTicket(ticket.ticketId, ticket.pollToken) }
            runOnUiThread {
                bindingPollInFlight = false
                if (isFinishing || isDestroyed) return@runOnUiThread
                if (bindingTicket?.ticketId != ticket.ticketId) return@runOnUiThread
                result.fold(
                    onSuccess = { value ->
                        when (value) {
                            is BindingPollResult.Pending -> {
                                bindingError = null
                                bindingOffline = false
                                updateBindingUi()
                            }
                            is BindingPollResult.Bound -> {
                                onBound(value)
                            }
                        }
                    },
                    onFailure = { error ->
                        val apiError = error as? ApiException
                        when {
                            apiError?.code == "BINDING_TICKET_EXPIRED" ||
                                apiError?.code == "NOT_FOUND" ||
                                apiError?.httpStatus == 410 ||
                                apiError?.httpStatus == 404 -> {
                                bindingTicket = null
                                bindingAutoAttempted = true
                                bindingError = null
                                bindingOffline = false
                                updateBindingUi()
                                requestNewTicket()
                            }
                            else -> handleBindingError(error)
                        }
                    },
                )
            }
        }
    }

    private fun handleBindingError(error: Throwable) {
        val apiError = error as? ApiException
        val network = apiError == null || apiError.code == "NETWORK_ERROR" || apiError.httpStatus == 0 || apiError.httpStatus >= 500
        bindingLoading = false
        if (network) {
            bindingOffline = true
            bindingError = BindingCopy.offlineHint
        } else {
            bindingOffline = false
            bindingError = "绑定暂不可用：${apiError?.message ?: error.message ?: "请稍后重试"}"
        }
        updateBindingUi()
    }

    private fun onBound(result: BindingPollResult.Bound) {
        val config = result.config
        Log.i("QuizPause", "binding bound deviceId=${result.deviceId} epoch=${config.epoch}")
        prefs.deviceToken = result.deviceToken
        prefs.deviceId = result.deviceId
        prefs.familyId = result.familyId
        prefs.appliedEpoch = config.epoch
        prefs.bypassRevision = -1
        prefs.ageTier = config.family.ageTier
        prefs.childNickname = config.family.childNickname
        prefs.membershipPlan = config.family.membership.plan
        prefs.membershipActive = config.family.membership.active
        prefs.membershipExpiresAt = config.family.membership.expiresAt
        prefs.customRulesActive = config.customRulesActive
        prefs.guarded = config.device.guarded
        prefs.suspendReason = config.device.suspendReason
        if (config.device.name.isNotBlank()) prefs.deviceName = config.device.name
        prefs.managedAppsJson = Json.stringify(
            config.managedApps.map {
                linkedMapOf(
                    "packageName" to it.packageName,
                    "displayName" to it.displayName,
                    "source" to it.source,
                )
            },
        )
        val now = System.currentTimeMillis()
        val engine = createState(
            clockMs = now.toDouble(),
            mode = config.mode,
            rules = config.rules,
            configEpoch = config.epoch,
        )
        prefs.saveEngine(engine)
        prefs.currentDay = formatDateKey(now, TimeZone.getDefault().getOffset(now) / 60_000)
        prefs.clockServerMs = parseIsoUtc(config.serverTime) ?: now
        prefs.clockSavedWallMs = now
        prefs.pendingChildMs = 0L
        prefs.pendingParentMs = 0L
        prefs.sessionId = null
        GuardRuntime.publish(
            RuntimeSnapshot(
                bound = true,
                serverBaseUrl = prefs.serverBaseUrl,
                guarded = prefs.guarded,
                suspendReason = prefs.suspendReason,
                mode = engine.mode,
                rules = engine.rules,
                ageTier = prefs.ageTier,
                childNickname = prefs.childNickname,
                deviceName = prefs.deviceName,
                membershipPlan = prefs.membershipPlan,
                membershipActive = prefs.membershipActive,
                engine = engine,
                bypassActive = false,
                bypassEndsAtMs = 0L,
                online = true,
                overlayError = null,
                inManagedVideo = false,
                lastNetworkError = null,
            ),
        )
        bindingTicket = null
        bindingError = null
        bindingOffline = false
        bindingLoading = false
        bindingPollInFlight = false
        bindingAutoAttempted = false
        handler.removeCallbacks(bindingPoll)
        Toast.makeText(this, "已绑定${prefs.deviceName}，守护已开始", Toast.LENGTH_LONG).show()
        GuardService.start(this)
        renderScreen(force = true)
    }

    private fun buildHome(): View {
        val root = FrameLayout(this).apply {
            background = UiKit.backgroundWarm(this@MainActivity)
            isFocusable = true
            isFocusableInTouchMode = true
        }
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(this@MainActivity, 54f), UiKit.dp(this@MainActivity, 32f), UiKit.dp(this@MainActivity, 54f), UiKit.dp(this@MainActivity, 22f))
        }
        root.addView(content, FrameLayout.LayoutParams(-1, -1))
        val top = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        top.addView(brandView())
        top.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        val statePill = UiKit.chip(this, "守护中", 19f, TvColors.greenSoft, TvColors.green)
        val offlinePill = UiKit.chip(this, "离线 · 本地守护", 18f, TvColors.card, TvColors.muted).apply {
            layoutParams = LinearLayout.LayoutParams(-2, -2).apply { marginStart = UiKit.dp(this@MainActivity, 10f) }
        }
        top.addView(statePill)
        top.addView(offlinePill)
        content.addView(top)

        val main = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(-1, 0, 1f).apply { topMargin = UiKit.dp(this@MainActivity, 8f) }
        }
        val left = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, -2, 1.1f)
        }
        val eyebrow = UiKit.text(this, "今天已经看了", 24f, TvColors.muted, 700)
        left.addView(eyebrow)
        val number = UiKit.text(this, "0 分钟", 86f, TvColors.ink, 900).apply {
            setPadding(0, UiKit.dp(this@MainActivity, 2f), 0, UiKit.dp(this@MainActivity, 10f))
            includeFontPadding = false
            maxLines = 1
        }
        left.addView(number)
        val progressLabel = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 2f) }
        }
        progressLabel.addView(UiKit.text(this, "0", 18f, TvColors.muted, 700))
        progressLabel.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        val hardCapLabel = UiKit.text(this, "今天最多 30 分钟", 18f, TvColors.muted, 700)
        progressLabel.addView(hardCapLabel)
        left.addView(progressLabel)
        val progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            progressTintList = ColorStateList.valueOf(TvColors.accent)
            progressBackgroundTintList = ColorStateList.valueOf(TvColors.card)
            minimumHeight = UiKit.dp(this@MainActivity, 16f)
            layoutParams = LinearLayout.LayoutParams(-1, UiKit.dp(this@MainActivity, 26f)).apply {
                topMargin = UiKit.dp(this@MainActivity, 6f)
            }
        }
        left.addView(progress)
        val chips = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 18f) }
        }
        val primaryPill = UiKit.chip(this, "现在还能看 20 分钟", 20f, TvColors.accent, Color.WHITE, TvColors.ink)
        val modePill = UiKit.chip(this, "挑战模式", 19f, TvColors.card, TvColors.ink)
        chips.addView(primaryPill, LinearLayout.LayoutParams(-2, -2).apply { marginEnd = UiKit.dp(this@MainActivity, 10f) })
        chips.addView(modePill)
        left.addView(chips)
        main.addView(left)

        val right = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = UiKit.sticker(this@MainActivity, TvColors.card, TvColors.ink, 4f, 30f, TvColors.lineSoft, 8f)
            setPadding(UiKit.dp(this@MainActivity, 26f), UiKit.dp(this@MainActivity, 24f), UiKit.dp(this@MainActivity, 26f), UiKit.dp(this@MainActivity, 24f))
            layoutParams = LinearLayout.LayoutParams(0, -2, 0.9f).apply { marginStart = UiKit.dp(this@MainActivity, 40f) }
        }
        val ruleHead = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        ruleHead.addView(UiKit.text(this, "当前规则", 18f, TvColors.muted, 800))
        ruleHead.addView(View(this), LinearLayout.LayoutParams(0, 1, 1f))
        ruleHead.addView(MascotView(this, "hello"), LinearLayout.LayoutParams(UiKit.dp(this, 76f), UiKit.dp(this, 76f)))
        right.addView(ruleHead)
        val ruleTitle = UiKit.text(this, "", 29f, TvColors.ink, 900, lineSpacingMultiplier = 1.22f).apply {
            maxLines = 2
        }
        right.addView(ruleTitle)
        val ruleDesc = UiKit.text(this, "", 20f, TvColors.muted, 600, lineSpacingMultiplier = 1.5f).apply {
            setPadding(0, UiKit.dp(this@MainActivity, 8f), 0, 0)
        }
        right.addView(ruleDesc)
        val ageText = UiKit.text(this, "", 18f, TvColors.muted, 700).apply {
            setPadding(0, UiKit.dp(this@MainActivity, 12f), 0, 0)
        }
        right.addView(ageText)
        val notes = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 10f) }
        }
        right.addView(notes)
        main.addView(right)
        content.addView(main)

        val foot = UiKit.text(this, "", 17f, TvColors.muted, 600, Gravity.CENTER).apply {
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 12f) }
        }
        content.addView(foot)
        homeViews = HomeViews(
            root = root,
            statePill = statePill,
            offlinePill = offlinePill,
            eyebrow = eyebrow,
            number = number,
            hardCapLabel = hardCapLabel,
            progress = progress,
            primaryPill = primaryPill,
            modePill = modePill,
            ruleTitle = ruleTitle,
            ruleDesc = ruleDesc,
            ageText = ageText,
            notes = notes,
            foot = foot,
        )
        return root
    }

    private fun currentSnapshot(): RuntimeSnapshot {
        val current = GuardRuntime.snapshot
        if (current.bound || !prefs.isBound) return current
        val engine = prefs.loadEngine() ?: createState()
        return current.copy(
            bound = true,
            serverBaseUrl = prefs.serverBaseUrl,
            guarded = prefs.guarded,
            suspendReason = prefs.suspendReason,
            mode = engine.mode,
            rules = engine.rules,
            ageTier = prefs.ageTier,
            childNickname = prefs.childNickname,
            deviceName = prefs.deviceName,
            membershipPlan = prefs.membershipPlan,
            membershipActive = prefs.membershipActive,
            engine = engine,
        )
    }

    private fun updateHome() {
        val views = homeViews ?: return
        if (currentScreen != SCREEN_HOME) return
        val snapshot = currentSnapshot()
        val engine = snapshot.engine
        val rules = snapshot.rules
        val mode = snapshot.mode
        val bypassActive = snapshot.bypassActive || engine.bypass?.active == true
        val offset = TimeZone.getDefault().getOffset((engine.clockMs.takeIf { it > 0 } ?: System.currentTimeMillis().toDouble()).toLong()) / 60_000
        val bypassEnds = snapshot.bypassEndsAtMs.takeIf { it > 0 } ?: engine.bypass?.endsAt?.toLong() ?: 0L
        val untilLabel = if (bypassEnds > 0) formatHourMinute(bypassEnds, offset) else "--:--"
        val allowed = maxAllowedMinutes(engine)
        val watched = displayWatchedMinutes(engine.watchedMin)
        val copy = formatTodayStatusCopy(
            watchedMinutes = engine.watchedMin,
            allowedMinutes = allowed,
            hardCapMinutes = rules.H,
            locked = engine.locked,
            bypassActive = bypassActive,
            bypassUntilLabel = untilLabel,
            watchedOverride = watched,
        )
        val guarded = snapshot.guarded
        val suspended = !guarded
        styleChip(
            views.statePill,
            when {
                suspended -> "会员已到期，请续费"
                bypassActive -> "家长授权中"
                else -> "守护中"
            },
            when {
                suspended -> TvColors.warnSoft
                bypassActive -> TvColors.warnSoft
                else -> TvColors.greenSoft
            },
            when {
                suspended || bypassActive -> TvColors.warn
                else -> TvColors.green
            },
        )
        views.offlinePill.visibility = if (!snapshot.online) View.VISIBLE else View.GONE
        views.eyebrow.text = copy.title
        views.number.text = copy.value
        views.hardCapLabel.text = copy.hardCapPill
        views.progress.progress = UiKit.formatProgressPercent(engine.watchedMin, rules.H)
        styleChip(
            views.primaryPill,
            if (suspended) "会员已到期，请续费" else copy.primaryPill,
            if (engine.locked && !bypassActive) TvColors.card else TvColors.accent,
            if (engine.locked && !bypassActive) TvColors.ink else Color.WHITE,
        )
        styleChip(views.modePill, modeName(mode), TvColors.card, TvColors.ink)
        views.ruleTitle.text = formatModeRuleCardLine(mode, rules)
        views.ruleDesc.text = formatRuleDescription(mode, rules)
        views.ageText.text = "年龄档：${ageTierLabel(snapshot.ageTier)}"
        views.notes.removeAllViews()
        fun addNote(text: String, fill: Int, color: Int) {
            val note = UiKit.text(this, text, 19f, color, 700, lineSpacingMultiplier = 1.45f).apply {
                background = UiKit.sticker(this@MainActivity, fill, TvColors.ink, 2f, 14f, TvColors.lineSoft, 3f)
                setPadding(UiKit.dp(this@MainActivity, 14f), UiKit.dp(this@MainActivity, 9f), UiKit.dp(this@MainActivity, 14f), UiKit.dp(this@MainActivity, 12f))
                layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 8f) }
            }
            views.notes.addView(note)
        }
        if (suspended) addNote("会员已到期，请续费", TvColors.warnSoft, TvColors.warn)
        if (engine.gateSuspended && !bypassActive && !suspended) {
            addNote("有一道题还在等你，打开视频应用继续答题。", TvColors.accentSoft, TvColors.accentDeep)
        }
        if (engine.locked && !bypassActive && !suspended) {
            addNote("今天已经到上限啦，明天再来。", TvColors.accentSoft, TvColors.accentDeep)
        }
        if (bypassActive) {
            addNote("家长授权中 · 至 $untilLabel\n这段时间不计入孩子的今日额度。", TvColors.accentSoft, TvColors.accentDeep)
        }
        if (!snapshot.overlayError.isNullOrBlank()) {
            addNote(snapshot.overlayError ?: "", TvColors.warnSoft, TvColors.warn)
        }
        views.foot.text = if (bypassActive) {
            "家长授权中 · 至 $untilLabel"
        } else if (suspended) {
            "会员已到期，请续费；绑定与数据保留，续费后恢复守护。"
        } else {
            "打开视频应用就开始计时；离开视频或息屏会暂停。\n长按 OK 设置服务器地址（${snapshot.serverBaseUrl}）"
        }
    }

    private fun styleChip(view: TextView, text: String, fill: Int, textColor: Int) {
        view.text = text
        view.setTextColor(textColor)
        view.background = UiKit.sticker(this, fill, TvColors.ink, 2f, 999f, TvColors.lineSoft, 3f)
    }

    private fun openSettingsDialog() {
        if (settingsOpen) return
        settingsOpen = true
        showSettingsDialog(keepCurrent = false)
    }

    private fun showSettingsDialog(keepCurrent: Boolean) {
        settingsOverlay?.let { rootContainer.removeView(it) }
        val overlay = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#8C1A1008"))
            isFocusable = true
            isFocusableInTouchMode = true
            setOnClickListener { closeSettingsDialog() }
        }
        val center = FrameLayout(this).apply {
            setPadding(UiKit.dp(this@MainActivity, 60f), UiKit.dp(this@MainActivity, 40f), UiKit.dp(this@MainActivity, 60f), UiKit.dp(this@MainActivity, 40f))
        }
        overlay.addView(center, FrameLayout.LayoutParams(-1, -1))
        val card = UiKit.cardLayout(this, TvColors.card, 30f, 4f, 30f, 8f).apply {
            setOnClickListener { }
        }
        center.addView(card, FrameLayout.LayoutParams(UiKit.dp(this@MainActivity, 760f), -2, Gravity.CENTER))
        card.addView(UiKit.text(this, "服务器地址", 34f, TvColors.ink, 900))
        card.addView(UiKit.text(this, "默认模拟器地址 http://10.0.2.2:8787；真机联调可改成电脑在局域网中的地址。", 20f, TvColors.muted, 600, lineSpacingMultiplier = 1.45f).apply {
            setPadding(0, UiKit.dp(this@MainActivity, 8f), 0, UiKit.dp(this@MainActivity, 16f))
        })
        val edit = UiKit.editText(this, AppPrefs.DEFAULT_SERVER_BASE_URL, prefs.serverBaseUrl).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            layoutParams = LinearLayout.LayoutParams(-1, UiKit.dp(this@MainActivity, 58f))
        }
        card.addView(edit)
        val actions = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(this@MainActivity, 20f) }
        }
        val cancel = UiKit.button(this, "取消", 21f, primary = false, compact = true).apply {
            setOnClickListener { closeSettingsDialog() }
        }
        val save = UiKit.button(this, "保存", 21f, primary = true, compact = true).apply {
            setOnClickListener {
                val normalized = AppPrefs.normalizeBaseUrl(edit.text.toString())
                prefs.serverBaseUrl = normalized
                resetBindingState()
                if (prefs.isBound) GuardService.start(this@MainActivity)
                Toast.makeText(this@MainActivity, "服务器地址已保存：$normalized", Toast.LENGTH_LONG).show()
                closeSettingsDialog()
            }
        }
        actions.addView(cancel, LinearLayout.LayoutParams(-2, -2).apply { marginEnd = UiKit.dp(this@MainActivity, 12f) })
        actions.addView(save, LinearLayout.LayoutParams(-2, -2))
        card.addView(actions)
        rootContainer.addView(overlay, FrameLayout.LayoutParams(-1, -1))
        settingsOverlay = overlay
        overlay.setOnKeyListener { _, keyCode, event ->
            if (keyCode == KeyEvent.KEYCODE_BACK) {
                if (event.action == KeyEvent.ACTION_UP) closeSettingsDialog()
                true
            } else {
                false
            }
        }
        edit.post { edit.requestFocus() }
    }

    private fun closeSettingsDialog() {
        settingsOpen = false
        settingsOverlay?.let { rootContainer.removeView(it) }
        settingsOverlay = null
        renderScreen(force = true)
    }

    private fun appVersionName(): String {
        return try {
            packageManager.getPackageInfo(packageName, 0).versionName ?: "0.1.0"
        } catch (e: Exception) {
            "0.1.0"
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (settingsOpen) {
            if (event.keyCode == KeyEvent.KEYCODE_BACK) {
                if (event.action == KeyEvent.ACTION_UP) closeSettingsDialog()
                return true
            }
            return super.dispatchKeyEvent(event)
        }
        if (currentScreen == SCREEN_HOME &&
            (event.keyCode == KeyEvent.KEYCODE_DPAD_CENTER ||
                event.keyCode == KeyEvent.KEYCODE_ENTER ||
                event.keyCode == KeyEvent.KEYCODE_BUTTON_A ||
                event.keyCode == KeyEvent.KEYCODE_SPACE) &&
            event.action == KeyEvent.ACTION_DOWN &&
            event.repeatCount >= 1
        ) {
            openSettingsDialog()
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (settingsOpen) {
            closeSettingsDialog()
            return
        }
        try {
            startActivity(
                Intent(Intent.ACTION_MAIN)
                    .addCategory(Intent.CATEGORY_HOME)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        } catch (e: Exception) {
            super.onBackPressed()
        }
    }

    companion object {
        private const val SCREEN_ONBOARDING_OVERLAY = "onboarding_overlay"
        private const val SCREEN_ONBOARDING_USAGE = "onboarding_usage"
        private const val SCREEN_BINDING = "binding"
        private const val SCREEN_HOME = "home"
        private const val UI_LOOP_MS = 500L
    }
}
