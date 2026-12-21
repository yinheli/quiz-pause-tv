package com.quizpause.tv

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.os.Build
import android.util.Log
import com.quizpause.tv.core.AppPrefs
import com.quizpause.tv.service.GuardService

class DebugReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent == null) return
        if (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE == 0) return
        val prefs = AppPrefs(context)
        val action = intent.action ?: ""
        val command = intent.getStringExtra("command") ?: actionToCommand(action)
        Log.i(GuardService.TAG, "debug receiver command=$command action=$action")
        when (command) {
            "simulate" -> {
                if (!prefs.isBound) return
                val pkg = intent.getStringExtra("pkg")
                sendService(context, GuardService.ACTION_DEBUG_SIMULATE) { putExtra("pkg", pkg) }
            }
            "advance" -> {
                if (!prefs.isBound) return
                val raw = intent.extras?.get("minutes")
                val minutes = when (raw) {
                    is Number -> raw.toDouble()
                    is String -> raw.toDoubleOrNull() ?: 1.0
                    else -> 1.0
                }
                sendService(context, GuardService.ACTION_DEBUG_ADVANCE) { putExtra("minutes", minutes) }
            }
            "answer" -> {
                if (!prefs.isBound) return
                val correct = intent.getBooleanExtra("correct", false)
                val index = intent.getIntExtra("index", -1)
                sendService(context, GuardService.ACTION_DEBUG_ANSWER) {
                    putExtra("correct", correct)
                    if (index >= 0) putExtra("index", index)
                }
            }
            "dump" -> {
                if (!prefs.isBound) return
                sendService(context, GuardService.ACTION_DEBUG_DUMP)
            }
            "offline" -> {
                val on = intent.getBooleanExtra("on", true)
                sendService(context, GuardService.ACTION_DEBUG_OFFLINE) { putExtra("on", on) }
            }
        }
    }

    private fun actionToCommand(action: String): String? = when (action) {
        "com.quizpause.tv.DEBUG_SIMULATE" -> "simulate"
        "com.quizpause.tv.DEBUG_ADVANCE" -> "advance"
        "com.quizpause.tv.DEBUG_ANSWER" -> "answer"
        "com.quizpause.tv.DEBUG_OFFLINE" -> "offline"
        "com.quizpause.tv.DEBUG_DUMP" -> "dump"
        else -> null
    }

    private fun sendService(context: Context, action: String, configure: Intent.() -> Unit = {}) {
        val serviceIntent = Intent(context, GuardService::class.java).setAction(action).apply(configure)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(serviceIntent)
        } else {
            context.startService(serviceIntent)
        }
    }
}
