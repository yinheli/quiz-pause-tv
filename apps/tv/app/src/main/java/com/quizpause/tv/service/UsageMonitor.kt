package com.quizpause.tv.service

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.util.Log

class UsageMonitor(
    private val context: Context,
    private val onForegroundChanged: (String?) -> Unit,
) {
    private val handler = Handler(Looper.getMainLooper())
    private val usageStats = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    private var running = false
    private var lastEnd = 0L

    var foregroundPackage: String? = null
        private set

    private val poll = object : Runnable {
        override fun run() {
            if (!running) return
            pollOnce()
            handler.postDelayed(this, POLL_MS)
        }
    }

    fun start() {
        if (running) return
        running = true
        lastEnd = System.currentTimeMillis()
        val initial = findCurrentForeground()
        if (initial != null) {
            foregroundPackage = initial
            onForegroundChanged(initial)
        }
        handler.post(poll)
    }

    fun stop() {
        running = false
        handler.removeCallbacks(poll)
    }

    fun setSimulatedForeground(pkg: String?) {
        if (pkg == foregroundPackage) return
        foregroundPackage = pkg
        onForegroundChanged(pkg)
    }

    private fun pollOnce() {
        val now = System.currentTimeMillis()
        try {
            val events = usageStats.queryEvents(lastEnd, now)
            val event = UsageEvents.Event()
            var latest: String? = null
            while (events.hasNextEvent()) {
                events.getNextEvent(event)
                if (event.eventType == EVENT_FOREGROUND) {
                    latest = event.packageName
                }
            }
            lastEnd = now
            if (latest != null && latest != foregroundPackage) {
                foregroundPackage = latest
                onForegroundChanged(latest)
                Log.i(TAG, "foreground=$latest")
            }
        } catch (e: Exception) {
            Log.w(TAG, "usageStats poll failed", e)
        }
    }

    private fun findCurrentForeground(): String? {
        return try {
            val now = System.currentTimeMillis()
            val events = usageStats.queryEvents(now - INITIAL_LOOKBACK_MS, now)
            val event = UsageEvents.Event()
            var latest: String? = null
            while (events.hasNextEvent()) {
                events.getNextEvent(event)
                if (event.eventType == EVENT_FOREGROUND) {
                    latest = event.packageName
                }
            }
            latest
        } catch (e: Exception) {
            Log.w(TAG, "initial usageStats query failed", e)
            null
        }
    }

    companion object {
        private const val TAG = "QuizPause"
        private const val POLL_MS = 500L
        private const val INITIAL_LOOKBACK_MS = 12 * 60 * 60 * 1000L
        private const val EVENT_FOREGROUND = 1

        fun hasUsageAccess(context: Context): Boolean {
            val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
            val op = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                AppOpsManager.OPSTR_GET_USAGE_STATS
            } else {
                "android:get_usage_stats"
            }
            return try {
                appOps.checkOpNoThrow(op, Process.myUid(), context.packageName) == AppOpsManager.MODE_ALLOWED
            } catch (e: Exception) {
                false
            }
        }
    }
}
