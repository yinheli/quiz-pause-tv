package com.quizpause.tv.service

import android.app.AppOpsManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import android.widget.Toast

object Permissions {
    fun canDrawOverlays(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return Settings.canDrawOverlays(context)
        }
        return try {
            val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
            appOps.checkOpNoThrow(
                "android:system_alert_window",
                Process.myUid(),
                context.packageName,
            ) == AppOpsManager.MODE_ALLOWED
        } catch (e: Exception) {
            true
        }
    }

    fun hasUsageAccess(context: Context): Boolean = UsageMonitor.hasUsageAccess(context)

    fun openOverlaySettings(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            Toast.makeText(context, "当前系统在安装时已授予悬浮窗权限", Toast.LENGTH_LONG).show()
            return false
        }
        return try {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:${context.packageName}"),
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            true
        } catch (e: ActivityNotFoundException) {
            try {
                context.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                true
            } catch (e2: Exception) {
                Toast.makeText(context, "无法打开悬浮窗权限设置，请手动查找", Toast.LENGTH_LONG).show()
                false
            }
        } catch (e: Exception) {
            Toast.makeText(context, "无法打开悬浮窗权限设置，请手动查找", Toast.LENGTH_LONG).show()
            false
        }
    }

    fun openUsageSettings(context: Context): Boolean {
        try {
            context.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return true
        } catch (e: Exception) {
            // Sony Bravia Android 9 has no handler for the generic usage-access intent.
        }
        try {
            val appsSettings = Intent()
                .setComponent(
                    ComponentName(
                        "com.android.tv.settings",
                        "com.sony.dtv.settings.device.apps.AppsActivity",
                    ),
                )
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(appsSettings)
            Toast.makeText(
                context,
                "请在「权限 → 特殊应用权限 → 使用情况访问」中允许答题续看",
                Toast.LENGTH_LONG,
            ).show()
            return true
        } catch (e: Exception) {
            Toast.makeText(context, "无法打开使用情况访问设置，请手动查找", Toast.LENGTH_LONG).show()
            return false
        }
    }
}
