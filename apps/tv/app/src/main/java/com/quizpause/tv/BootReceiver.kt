package com.quizpause.tv

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import com.quizpause.tv.core.AppPrefs
import com.quizpause.tv.service.GuardService

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val prefs = AppPrefs(context)
        if (!prefs.isBound) return
        try {
            GuardService.start(context)
        } catch (e: Exception) {
            android.util.Log.w(GuardService.TAG, "boot autostart failed", e)
        }
    }
}
