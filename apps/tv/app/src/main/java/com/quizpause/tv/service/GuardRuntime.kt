package com.quizpause.tv.service

import android.os.Handler
import android.os.Looper
import com.quizpause.tv.core.EngineState

data class RuntimeSnapshot(
    val bound: Boolean = false,
    val serverBaseUrl: String = "",
    val guarded: Boolean = true,
    val suspendReason: String? = null,
    val mode: String = "challenge",
    val rules: com.quizpause.tv.core.RuleParams = com.quizpause.tv.core.FACTORY_RULES,
    val ageTier: String = "6-8",
    val childNickname: String? = null,
    val deviceName: String = "客厅电视",
    val membershipPlan: String = "free",
    val membershipActive: Boolean = false,
    val engine: EngineState = com.quizpause.tv.core.createState(),
    val bypassActive: Boolean = false,
    val bypassEndsAtMs: Long = 0L,
    val online: Boolean = true,
    val overlayError: String? = null,
    val inManagedVideo: Boolean = false,
    val lastNetworkError: String? = null,
)

object GuardRuntime {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val listeners = LinkedHashSet<(RuntimeSnapshot) -> Unit>()

    @Volatile
    var snapshot: RuntimeSnapshot = RuntimeSnapshot()
        private set

    fun publish(value: RuntimeSnapshot) {
        snapshot = value
        if (Looper.myLooper() == Looper.getMainLooper()) {
            notifyListeners(value)
        } else {
            mainHandler.post { notifyListeners(value) }
        }
    }

    private fun notifyListeners(value: RuntimeSnapshot) {
        val copy = listeners.toList()
        for (listener in copy) listener(value)
    }

    fun addListener(listener: (RuntimeSnapshot) -> Unit) {
        listeners.add(listener)
    }

    fun removeListener(listener: (RuntimeSnapshot) -> Unit) {
        listeners.remove(listener)
    }
}
