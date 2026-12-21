package com.quizpause.tv.service

import android.content.Context
import android.graphics.PixelFormat
import android.os.Build
import android.util.Log
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.TextView
import com.quizpause.tv.core.AnswerCorrectCopy
import com.quizpause.tv.core.LockCopy
import com.quizpause.tv.core.QuizQuestion
import com.quizpause.tv.core.RestCopy
import com.quizpause.tv.ui.OverlayViews
import com.quizpause.tv.ui.UiKit

enum class OverlayKind {
    NONE,
    QUESTION,
    REST_CONFIRM,
    WRONG,
    CORRECT,
    REST_COUNTDOWN,
    LOCK,
}

class OverlayController(
    private val context: Context,
    private val callbacks: Callbacks,
    private val interruption: InterruptionController,
) {
    interface Callbacks {
        fun onOption(index: Int)
        fun onListen()
        fun onRest()
        fun onRestContinue()
        fun onRestConfirm()
        fun onWrongNext()
        fun onFeedbackConfirm()
        fun onBack()
        fun onOverlayFailure(message: String)
    }

    private val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private var container: OverlayFrame? = null
    private var attached = false
    private var kind = OverlayKind.NONE
    private var interactionHeld = false
    private var countdownView: TextView? = null
    private var bypassView: View? = null
    private var bypassAttached = false
    private var bypassLabel: String? = null
    private var lastFailureLogAt = 0L

    val currentKind: OverlayKind get() = kind
    val isInteractiveShowing: Boolean get() = attached && kind != OverlayKind.NONE

    fun showLoading() {
        val content = OverlayViews.loadingCard(context)
        setContent(OverlayKind.QUESTION, content, null)
    }

    fun showQuestion(question: QuizQuestion) {
        val content = OverlayViews.questionCard(
            context,
            question,
            multiTap = { index -> callbacks.onOption(index) },
            listen = { callbacks.onListen() },
            rest = { callbacks.onRest() },
            focusFirst = { view -> focusView(view) },
        )
        setContent(OverlayKind.QUESTION, content, null)
    }

    fun showWrong(question: QuizQuestion, wrongStreak: Int) {
        val content = OverlayViews.wrongFeedbackCard(
            context,
            question,
            wrongStreak,
            onNext = { callbacks.onWrongNext() },
            focusNext = { view -> focusView(view) },
        )
        setContent(OverlayKind.WRONG, content, null)
    }

    fun showCorrect(copy: AnswerCorrectCopy, hardCapMinutes: Int, remainingMinutes: Double) {
        val content = OverlayViews.correctFeedbackCard(
            context,
            copy,
            hardCapMinutes,
            remainingMinutes,
            autoHint = true,
        )
        setContent(OverlayKind.CORRECT, content, null)
    }

    fun showRestConfirm() {
        val content = OverlayViews.restConfirmCard(
            context,
            onContinue = { callbacks.onRestContinue() },
            onRest = { callbacks.onRestConfirm() },
            focusFirst = { view -> focusView(view) },
        )
        setContent(OverlayKind.REST_CONFIRM, content, null)
    }

    fun showRestCountdown(copy: RestCopy) {
        val countdown = TextView(context)
        val content = OverlayViews.restCountdownView(context, copy, countdown)
        countdownView = countdown
        setContent(OverlayKind.REST_COUNTDOWN, content, null)
    }

    fun updateRestCountdown(label: String) {
        countdownView?.text = label
    }

    fun showLock(copy: LockCopy) {
        val content = OverlayViews.lockView(context, copy)
        setContent(OverlayKind.LOCK, content, null)
    }

    fun hideInteractive(resumePlayback: Boolean = false) {
        if (!attached) return
        val root = container
        attached = false
        kind = OverlayKind.NONE
        countdownView = null
        container = null
        try {
            if (root != null) windowManager.removeView(root)
        } catch (e: Exception) {
            Log.w(TAG, "overlay remove failed", e)
        }
        if (interactionHeld) {
            interactionHeld = false
            interruption.release(resumePlayback)
        }
        Log.i(TAG, "overlay removed")
    }

    fun showBypassBadge(text: String) {
        if (bypassAttached && bypassLabel == text) return
        hideBypassBadge()
        val view = OverlayViews.bypassBadge(context, text)
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.END
            x = UiKit.dp(context, 44f)
            y = UiKit.dp(context, 32f)
        }
        try {
            windowManager.addView(view, params)
            bypassView = view
            bypassAttached = true
            bypassLabel = text
        } catch (e: Exception) {
            Log.w(TAG, "bypass badge add failed", e)
        }
    }

    fun hideBypassBadge() {
        val view = bypassView
        bypassView = null
        val was = bypassAttached
        bypassAttached = false
        bypassLabel = null
        if (was && view != null) {
            try {
                windowManager.removeView(view)
            } catch (e: Exception) {
                Log.w(TAG, "bypass badge remove failed", e)
            }
        }
    }

    private fun focusView(view: View) {
        container?.post { view.requestFocus() }
    }

    private fun setContent(newKind: OverlayKind, content: View, focusTarget: View?) {
        val root = ensureContainer()
        if (root == null) return
        kind = newKind
        root.removeAllViews()
        root.addView(content, FrameLayout.LayoutParams(-1, -1))
        root.requestFocus()
        if (focusTarget != null) root.post { focusTarget.requestFocus() } else findFirstFocusable(content)?.let { target ->
            root.post { target.requestFocus() }
        }
        if (!interactionHeld) {
            interruption.acquire()
            interactionHeld = true
        }
        Log.i(TAG, "overlay shown kind=$newKind")
    }

    private fun findFirstFocusable(view: View): View? {
        if (view.isFocusable && view.visibility == View.VISIBLE) return view
        if (view is android.view.ViewGroup) {
            for (i in 0 until view.childCount) {
                findFirstFocusable(view.getChildAt(i))?.let { return it }
            }
        }
        return null
    }

    private fun ensureContainer(): OverlayFrame? {
        if (attached && container != null) return container
        val root = OverlayFrame(context)
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            overlayWindowType(),
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS or
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        return try {
            windowManager.addView(root, params)
            container = root
            attached = true
            root
        } catch (e: Exception) {
            Log.e(TAG, "overlay add failed", e)
            val now = System.currentTimeMillis()
            if (now - lastFailureLogAt > 4000) {
                lastFailureLogAt = now
                callbacks.onOverlayFailure("无法显示提醒：请开启「显示在其他应用上层」权限")
            }
            null
        }
    }

    private fun overlayWindowType(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

    private inner class OverlayFrame(context: Context) : FrameLayout(context) {
        init {
            isFocusable = true
            isFocusableInTouchMode = true
            keepScreenOn = true
        }

        override fun dispatchKeyEvent(event: KeyEvent): Boolean {
            val key = event.keyCode
            if (key == KeyEvent.KEYCODE_BACK) {
                if (kind == OverlayKind.QUESTION || kind == OverlayKind.REST_CONFIRM) {
                    if (event.action == KeyEvent.ACTION_UP) callbacks.onBack()
                }
                return true
            }
            if (key in blockedMediaKeys) return true
            if (key in blockedOverlayKeys) return true
            if (kind == OverlayKind.LOCK || kind == OverlayKind.REST_COUNTDOWN) {
                return true
            }
            if (kind == OverlayKind.CORRECT || kind == OverlayKind.WRONG) {
                if (key == KeyEvent.KEYCODE_DPAD_CENTER || key == KeyEvent.KEYCODE_ENTER ||
                    key == KeyEvent.KEYCODE_BUTTON_A || key == KeyEvent.KEYCODE_SPACE
                ) {
                    if (event.action == KeyEvent.ACTION_UP) callbacks.onFeedbackConfirm()
                }
                return true
            }
            return super.dispatchKeyEvent(event)
        }
    }

    companion object {
        private const val TAG = "QuizPause"
        private val blockedMediaKeys = setOf(
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
            KeyEvent.KEYCODE_MEDIA_PLAY,
            KeyEvent.KEYCODE_MEDIA_PAUSE,
            KeyEvent.KEYCODE_MEDIA_STOP,
            KeyEvent.KEYCODE_MEDIA_NEXT,
            KeyEvent.KEYCODE_MEDIA_PREVIOUS,
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD,
            KeyEvent.KEYCODE_MEDIA_REWIND,
        )
        private val blockedOverlayKeys = setOf(
            KeyEvent.KEYCODE_MENU,
            KeyEvent.KEYCODE_TV_CONTENTS_MENU,
            KeyEvent.KEYCODE_SETTINGS,
            KeyEvent.KEYCODE_ESCAPE,
        )
    }
}
