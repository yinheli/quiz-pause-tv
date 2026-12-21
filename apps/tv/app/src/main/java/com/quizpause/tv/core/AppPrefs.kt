package com.quizpause.tv.core

import android.content.Context
import java.util.UUID
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonObject

data class QueuedUsage(
    val day: String,
    val usage: SyncUsage,
) {
    fun toJsonObject(): JsonObject = jsonObjectOf(
        "day" to day,
        "usageId" to usage.usageId,
        "kind" to usage.kind,
        "seconds" to usage.seconds,
        "sessionId" to usage.sessionId,
    )
}

data class QueuedEvent(
    val day: String,
    val event: SyncEvent,
) {
    fun toJsonObject(): JsonObject = jsonObjectOf(
        "day" to day,
        "clientEventId" to event.clientEventId,
        "type" to event.type,
        "occurredAt" to event.occurredAt,
        "data" to event.data,
    )
}

class AppPrefs(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("quizpause_tv", Context.MODE_PRIVATE)

    val installationId: String
        get() {
            val existing = prefs.getString("installation_id", null)
            if (!existing.isNullOrBlank()) return existing
            val generated = UUID.randomUUID().toString()
            prefs.edit().putString("installation_id", generated).apply()
            return generated
        }

    var deviceToken: String?
        get() = prefs.getString("device_token", null)
        set(value) {
            prefs.edit().putString("device_token", value).apply()
        }

    var deviceId: String?
        get() = prefs.getString("device_id", null)
        set(value) {
            prefs.edit().putString("device_id", value).apply()
        }

    var familyId: String?
        get() = prefs.getString("family_id", null)
        set(value) {
            prefs.edit().putString("family_id", value).apply()
        }

    var deviceName: String
        get() = prefs.getString("device_name", null) ?: "客厅电视"
        set(value) {
            prefs.edit().putString("device_name", value).apply()
        }

    val isBound: Boolean
        get() = !deviceToken.isNullOrBlank() && !deviceId.isNullOrBlank()

    var appliedEpoch: Int
        get() = prefs.getInt("applied_epoch", 0)
        set(value) {
            prefs.edit().putInt("applied_epoch", value).apply()
        }

    var bypassRevision: Int
        get() = prefs.getInt("bypass_revision", 0)
        set(value) {
            prefs.edit().putInt("bypass_revision", value).apply()
        }

    var strictLockEnabled: Boolean
        get() = prefs.getBoolean("strict_lock_enabled", false)
        set(value) {
            prefs.edit().putBoolean("strict_lock_enabled", value).apply()
        }

    var forceLockActive: Boolean
        get() = prefs.getBoolean("force_lock_active", false)
        set(value) {
            prefs.edit().putBoolean("force_lock_active", value).apply()
        }

    var forceLockRevision: Int
        get() = prefs.getInt("force_lock_revision", 0)
        set(value) {
            prefs.edit().putInt("force_lock_revision", value).apply()
        }

    var ageTier: String
        get() = prefs.getString("age_tier", "6-8") ?: "6-8"
        set(value) {
            prefs.edit().putString("age_tier", value).apply()
        }

    var childNickname: String?
        get() = prefs.getString("child_nickname", null)
        set(value) {
            prefs.edit().putString("child_nickname", value).apply()
        }

    var guarded: Boolean
        get() = prefs.getBoolean("guarded", true)
        set(value) {
            prefs.edit().putBoolean("guarded", value).apply()
        }

    var suspendReason: String?
        get() = prefs.getString("suspend_reason", null)
        set(value) {
            prefs.edit().putString("suspend_reason", value).apply()
        }

    var membershipPlan: String
        get() = prefs.getString("membership_plan", "free") ?: "free"
        set(value) {
            prefs.edit().putString("membership_plan", value).apply()
        }

    var membershipActive: Boolean
        get() = prefs.getBoolean("membership_active", false)
        set(value) {
            prefs.edit().putBoolean("membership_active", value).apply()
        }

    var membershipExpiresAt: String?
        get() = prefs.getString("membership_expires_at", null)
        set(value) {
            prefs.edit().putString("membership_expires_at", value).apply()
        }

    var customRulesActive: Boolean
        get() = prefs.getBoolean("custom_rules_active", false)
        set(value) {
            prefs.edit().putBoolean("custom_rules_active", value).apply()
        }

    var managedAppsJson: String
        get() = prefs.getString("managed_apps", "[]") ?: "[]"
        set(value) {
            prefs.edit().putString("managed_apps", value).apply()
        }

    fun saveManagedApps(apps: List<ManagedApp>) {
        managedAppsJson = AppJson.encodeToString(ListSerializer(ManagedApp.serializer()), apps)
    }

    fun loadManagedApps(): List<ManagedApp> = runCatching {
        AppJson.decodeFromString(ListSerializer(ManagedApp.serializer()), managedAppsJson)
    }.getOrDefault(emptyList())

    var currentDay: String
        get() = prefs.getString("current_day", "") ?: ""
        set(value) {
            prefs.edit().putString("current_day", value).apply()
        }

    var sessionId: String?
        get() = prefs.getString("session_id", null)
        set(value) {
            prefs.edit().putString("session_id", value).apply()
        }

    var clockServerMs: Long
        get() = prefs.getLong("clock_server_ms", 0L)
        set(value) {
            prefs.edit().putLong("clock_server_ms", value).apply()
        }

    var clockSavedWallMs: Long
        get() = prefs.getLong("clock_saved_wall_ms", 0L)
        set(value) {
            prefs.edit().putLong("clock_saved_wall_ms", value).apply()
        }

    var pendingChildMs: Long
        get() = prefs.getLong("pending_child_ms", 0L)
        set(value) {
            prefs.edit().putLong("pending_child_ms", value).apply()
        }

    var pendingParentMs: Long
        get() = prefs.getLong("pending_parent_ms", 0L)
        set(value) {
            prefs.edit().putLong("pending_parent_ms", value).apply()
        }

    fun saveEngine(state: EngineState) {
        prefs.edit().putString("engine_state", encodeJson(state.toPersistJson())).apply()
    }

    fun loadEngine(): EngineState? {
        val raw = prefs.getString("engine_state", null) ?: return null
        return runCatching {
            engineStateFromPersist(parseJson(raw).asJsonObject())
        }.getOrNull()
    }

    fun recentQuestionIds(tier: String): List<String> {
        val raw = prefs.getString("recent_questions_$tier", null) ?: return emptyList()
        return runCatching {
            parseJson(raw).asJsonArray().orEmpty().mapNotNull { it.asStringOrNull() }
        }.getOrDefault(emptyList())
    }

    fun addRecentQuestionId(tier: String, id: String) {
        val next = (recentQuestionIds(tier) + id).takeLast(20)
        prefs.edit().putString("recent_questions_$tier", encodeJson(jsonArrayOf(next))).apply()
    }

    fun loadQueuedUsage(): MutableList<QueuedUsage> {
        val raw = prefs.getString("queued_usage", null) ?: return ArrayList()
        val list = runCatching { parseJson(raw).asJsonArray().orEmpty() }.getOrDefault(emptyList())
        return list.mapNotNull { item ->
            val map = item.asJsonObject() ?: return@mapNotNull null
            val usage = SyncUsage(
                usageId = map.str("usageId") ?: return@mapNotNull null,
                kind = map.str("kind") ?: "child",
                seconds = map.int("seconds") ?: 0,
                sessionId = map.str("sessionId"),
            )
            QueuedUsage(map.str("day") ?: "", usage)
        }.toMutableList()
    }

    fun saveQueuedUsage(list: List<QueuedUsage>) {
        prefs.edit().putString("queued_usage", encodeJson(jsonArrayOf(list.map { it.toJsonObject() }))).apply()
    }

    fun loadQueuedEvents(): MutableList<QueuedEvent> {
        val raw = prefs.getString("queued_events", null) ?: return ArrayList()
        val list = runCatching { parseJson(raw).asJsonArray().orEmpty() }.getOrDefault(emptyList())
        return list.mapNotNull { item ->
            val map = item.asJsonObject() ?: return@mapNotNull null
            val data = map.map("data") ?: EmptyJsonObject
            val event = SyncEvent(
                clientEventId = map.str("clientEventId") ?: return@mapNotNull null,
                type = map.str("type") ?: return@mapNotNull null,
                occurredAt = map.str("occurredAt") ?: "",
                data = data,
            )
            QueuedEvent(map.str("day") ?: "", event)
        }.toMutableList()
    }

    fun saveQueuedEvents(list: List<QueuedEvent>) {
        prefs.edit().putString("queued_events", encodeJson(jsonArrayOf(list.map { it.toJsonObject() }))).apply()
    }

    fun clearDevice() {
        prefs.edit()
            .remove("device_token")
            .remove("device_id")
            .remove("family_id")
            .remove("engine_state")
            .remove("applied_epoch")
            .remove("bypass_revision")
            .remove("queued_usage")
            .remove("queued_events")
            .remove("pending_child_ms")
            .remove("pending_parent_ms")
            .remove("managed_apps")
            .remove("current_day")
            .remove("session_id")
            .remove("server_base_url")
            .remove("strict_lock_enabled")
            .remove("force_lock_active")
            .remove("force_lock_revision")
            .putBoolean("guarded", true)
            .remove("suspend_reason")
            .apply()
        for (tier in listOf("3-5", "6-8", "9-10")) {
            prefs.edit().remove("recent_questions_$tier").apply()
        }
    }

    fun clearAll() {
        prefs.edit().clear().apply()
    }
}
