package com.quizpause.tv.core

class ApiException(
    val code: String,
    override val message: String,
    val httpStatus: Int,
    val serverTime: String? = null,
) : Exception(message)

data class BindingTicket(
    val ticketId: String,
    val pairCode: String,
    val qrPayload: String,
    val pollToken: String,
    val expiresAt: String,
    val ttlSeconds: Int,
)

sealed class BindingPollResult {
    data class Pending(val expiresAt: String, val serverTime: String) : BindingPollResult()
    data class Bound(
        val deviceId: String,
        val deviceToken: String,
        val familyId: String,
        val boundAt: String,
        val serverTime: String,
        val config: ConfigSnapshot,
    ) : BindingPollResult()
}

data class MembershipDto(
    val plan: String,
    val active: Boolean,
    val expiresAt: String?,
    val updatedAt: String,
)

data class FamilyInfo(
    val id: String,
    val childNickname: String?,
    val ageTier: String,
    val membership: MembershipDto,
)

data class DeviceIdentity(
    val id: String,
    val name: String,
    val guarded: Boolean,
    val suspendReason: String?,
    val boundAt: String,
)

data class ManagedApp(
    val packageName: String,
    val displayName: String,
    val source: String,
)

data class BypassSnapshotDto(
    val revision: Int,
    val active: Boolean,
    val unlockId: String?,
    val startedAt: String?,
    val endsAt: String?,
    val remainingSeconds: Int,
    val grantedMinutes: Int?,
)

data class TodaySummaryDto(
    val day: String,
    val watchedSeconds: Int,
    val parentSeconds: Int,
    val allowedSeconds: Int,
    val remainingSeconds: Int,
    val continuousSeconds: Int,
    val k: Int,
    val locked: Boolean,
    val lockReason: String?,
    val gateOpen: Boolean,
    val gateSuspended: Boolean,
    val restActive: Boolean,
    val restEndsAt: String?,
)

data class ConfigSnapshot(
    val serverTime: String,
    val epoch: Int,
    val device: DeviceIdentity,
    val family: FamilyInfo,
    val mode: String,
    val rules: RuleParams,
    val customRulesActive: Boolean,
    val managedApps: List<ManagedApp>,
    val bypass: BypassSnapshotDto,
    val today: TodaySummaryDto?,
)

data class QuizOption(
    val label: String,
    val icon: String?,
    val correct: Boolean?,
)

data class VisualDto(
    val type: String,
    val icon: String,
    val count: Int?,
    val groups: List<Int>?,
)

data class AudioDto(
    val prompt: String?,
    val explain: String?,
)

data class QuizQuestion(
    val id: String,
    val tier: String,
    val level: String,
    val prompt: String,
    val optionStyle: String,
    val options: List<QuizOption>,
    val explain: String,
    val visual: VisualDto?,
    val audio: AudioDto?,
) {
    val correctIndex: Int
        get() = options.indexOfFirst { it.correct == true }.coerceAtLeast(0)
}

data class RewardDto(
    val kBefore: Int,
    val kAfter: Int,
    val allowedBeforeSeconds: Int,
    val allowedAfterSeconds: Int,
    val gainMinutes: Int,
    val gainSeconds: Int,
    val truncated: Boolean,
    val hardCapMinutes: Int,
    val remainingSeconds: Int,
)

data class QuizAnswerResult(
    val attemptId: String,
    val questionId: String,
    val correct: Boolean,
    val correctIndex: Int,
    val explain: String,
    val reward: RewardDto?,
)

data class SyncUsage(
    val usageId: String,
    val kind: String,
    val seconds: Int,
    val sessionId: String? = null,
) {
    fun toMap(): Map<String, Any?> = linkedMapOf(
        "usageId" to usageId,
        "kind" to kind,
        "seconds" to seconds,
    ).also { map -> if (sessionId != null) map["sessionId"] = sessionId }
}

data class SyncEvent(
    val clientEventId: String,
    val type: String,
    val occurredAt: String,
    val data: Map<String, Any?>,
) {
    fun toMap(): Map<String, Any?> = linkedMapOf(
        "clientEventId" to clientEventId,
        "type" to type,
        "occurredAt" to occurredAt,
        "data" to data,
    )
}

data class DeviceRuntimeStateInput(
    val continuousSeconds: Int,
    val wrongStreak: Int,
    val gateOpen: Boolean,
    val gateSuspended: Boolean,
    val restActive: Boolean,
    val restEndsAt: String?,
    val locked: Boolean,
    val lockReason: String?,
) {
    fun toMap(): Map<String, Any?> = linkedMapOf(
        "continuousSeconds" to continuousSeconds,
        "wrongStreak" to wrongStreak,
        "gateOpen" to gateOpen,
        "gateSuspended" to gateSuspended,
        "restActive" to restActive,
        "restEndsAt" to restEndsAt,
        "locked" to locked,
        "lockReason" to lockReason,
    )
}

data class DeviceSyncRequest(
    val day: String,
    val utcOffsetMinutes: Int,
    val batchId: String,
    val appliedEpoch: Int,
    val usage: List<SyncUsage>,
    val events: List<SyncEvent>,
    val state: DeviceRuntimeStateInput,
) {
    fun toMap(): Map<String, Any?> = linkedMapOf(
        "day" to day,
        "utcOffsetMinutes" to utcOffsetMinutes,
        "batchId" to batchId,
        "appliedEpoch" to appliedEpoch,
        "usage" to usage.map { it.toMap() },
        "events" to events.map { it.toMap() },
        "state" to state.toMap(),
    )
}

data class DeviceSyncResponse(
    val serverTime: String,
    val day: String,
    val acceptedUsageIds: List<String>,
    val acceptedEventIds: List<String>,
    val duplicateUsageIds: List<String>,
    val duplicateEventIds: List<String>,
    val config: ConfigSnapshot,
)

object ModelParser {
    fun parseBindingTicket(map: Map<String, Any?>): BindingTicket = BindingTicket(
        ticketId = map.str("ticketId").orEmpty(),
        pairCode = map.str("pairCode").orEmpty(),
        qrPayload = map.str("qrPayload").orEmpty(),
        pollToken = map.str("pollToken").orEmpty(),
        expiresAt = map.str("expiresAt").orEmpty(),
        ttlSeconds = map.int("ttlSeconds") ?: BindingCopy.ttlSeconds,
    )

    fun parseBindingPoll(map: Map<String, Any?>): BindingPollResult {
        return when (val status = map.str("status")) {
            "bound" -> BindingPollResult.Bound(
                deviceId = map.str("deviceId").orEmpty(),
                deviceToken = map.str("deviceToken").orEmpty(),
                familyId = map.str("familyId").orEmpty(),
                boundAt = map.str("boundAt").orEmpty(),
                serverTime = map.str("serverTime").orEmpty(),
                config = parseConfig(map.map("config") ?: emptyMap()),
            )
            else -> BindingPollResult.Pending(
                expiresAt = map.str("expiresAt").orEmpty(),
                serverTime = map.str("serverTime").orEmpty(),
            )
        }
    }

    fun parseConfig(map: Map<String, Any?>): ConfigSnapshot {
        val deviceMap = map.map("device") ?: emptyMap()
        val familyMap = map.map("family") ?: emptyMap()
        val membershipMap = familyMap.map("membership") ?: emptyMap()
        val bypassMap = map.map("bypass") ?: emptyMap()
        val apps = map.list("managedApps").orEmpty().mapNotNull { item ->
            val appMap = item.asJsonMap() ?: return@mapNotNull null
            ManagedApp(
                packageName = appMap.str("packageName").orEmpty(),
                displayName = appMap.str("displayName").orEmpty(),
                source = appMap.str("source") ?: "builtin",
            )
        }
        val todayMap = map.map("today")
        val today = todayMap?.let {
            TodaySummaryDto(
                day = it.str("day").orEmpty(),
                watchedSeconds = it.int("watchedSeconds") ?: 0,
                parentSeconds = it.int("parentSeconds") ?: 0,
                allowedSeconds = it.int("allowedSeconds") ?: 0,
                remainingSeconds = it.int("remainingSeconds") ?: 0,
                continuousSeconds = it.int("continuousSeconds") ?: 0,
                k = it.int("k") ?: 0,
                locked = it.bool("locked") ?: false,
                lockReason = it.str("lockReason"),
                gateOpen = it.bool("gateOpen") ?: false,
                gateSuspended = it.bool("gateSuspended") ?: false,
                restActive = it.bool("restActive") ?: false,
                restEndsAt = it.str("restEndsAt"),
            )
        }
        return ConfigSnapshot(
            serverTime = map.str("serverTime").orEmpty(),
            epoch = map.int("epoch") ?: 0,
            device = DeviceIdentity(
                id = deviceMap.str("id").orEmpty(),
                name = deviceMap.str("name") ?: "客厅电视",
                guarded = deviceMap.bool("guarded") ?: true,
                suspendReason = deviceMap.str("suspendReason"),
                boundAt = deviceMap.str("boundAt").orEmpty(),
            ),
            family = FamilyInfo(
                id = familyMap.str("id").orEmpty(),
                childNickname = familyMap.str("childNickname"),
                ageTier = familyMap.str("ageTier") ?: "6-8",
                membership = MembershipDto(
                    plan = membershipMap.str("plan") ?: "free",
                    active = membershipMap.bool("active") ?: false,
                    expiresAt = membershipMap.str("expiresAt"),
                    updatedAt = membershipMap.str("updatedAt").orEmpty(),
                ),
            ),
            mode = map.str("mode") ?: MODE_CHALLENGE,
            rules = parseRuleParams(map["rules"]),
            customRulesActive = map.bool("customRulesActive") ?: false,
            managedApps = apps,
            bypass = BypassSnapshotDto(
                revision = bypassMap.int("revision") ?: 0,
                active = bypassMap.bool("active") ?: false,
                unlockId = bypassMap.str("unlockId"),
                startedAt = bypassMap.str("startedAt"),
                endsAt = bypassMap.str("endsAt"),
                remainingSeconds = bypassMap.int("remainingSeconds") ?: 0,
                grantedMinutes = bypassMap.int("grantedMinutes"),
            ),
            today = today,
        )
    }

    fun parseSyncResponse(map: Map<String, Any?>): DeviceSyncResponse {
        val accepted = map.map("accepted") ?: emptyMap()
        val duplicates = map.map("duplicates") ?: emptyMap()
        return DeviceSyncResponse(
            serverTime = map.str("serverTime").orEmpty(),
            day = map.str("day").orEmpty(),
            acceptedUsageIds = accepted.list("usageIds").orEmpty().map { it.toString() },
            acceptedEventIds = accepted.list("eventIds").orEmpty().map { it.toString() },
            duplicateUsageIds = duplicates.list("usageIds").orEmpty().map { it.toString() },
            duplicateEventIds = duplicates.list("eventIds").orEmpty().map { it.toString() },
            config = parseConfig(map.map("config") ?: emptyMap()),
        )
    }

    fun parseQuestion(map: Map<String, Any?>): QuizQuestion {
        val options = map.list("options").orEmpty().mapNotNull { item ->
            val optionMap = item.asJsonMap() ?: return@mapNotNull null
            QuizOption(
                label = optionMap.str("label").orEmpty(),
                icon = optionMap.str("icon"),
                correct = optionMap.bool("correct"),
            )
        }
        val visualMap = map.map("visual")
        val visual = visualMap?.let {
            VisualDto(
                type = it.str("type") ?: "items",
                icon = it.str("icon").orEmpty(),
                count = it.int("count"),
                groups = it.list("groups").orEmpty().mapNotNull { value -> (value as? Number)?.toInt() },
            )
        }
        val audioMap = map.map("audio")
        val audio = audioMap?.let {
            AudioDto(prompt = it.str("prompt"), explain = it.str("explain"))
        }
        return QuizQuestion(
            id = map.str("id").orEmpty(),
            tier = map.str("tier") ?: "6-8",
            level = map.str("level") ?: "normal",
            prompt = map.str("prompt").orEmpty(),
            optionStyle = map.str("optionStyle") ?: "text",
            options = options,
            explain = map.str("explain").orEmpty(),
            visual = visual,
            audio = audio,
        )
    }

    fun parseAnswerResult(map: Map<String, Any?>): QuizAnswerResult {
        val rewardMap = map.map("reward")
        val reward = rewardMap?.let {
            RewardDto(
                kBefore = it.int("kBefore") ?: 0,
                kAfter = it.int("kAfter") ?: 0,
                allowedBeforeSeconds = it.int("allowedBeforeSeconds") ?: 0,
                allowedAfterSeconds = it.int("allowedAfterSeconds") ?: 0,
                gainMinutes = it.int("gainMinutes") ?: 0,
                gainSeconds = it.int("gainSeconds") ?: 0,
                truncated = it.bool("truncated") ?: false,
                hardCapMinutes = it.int("hardCapMinutes") ?: 0,
                remainingSeconds = it.int("remainingSeconds") ?: 0,
            )
        }
        return QuizAnswerResult(
            attemptId = map.str("attemptId").orEmpty(),
            questionId = map.str("questionId").orEmpty(),
            correct = map.bool("correct") ?: false,
            correctIndex = map.int("correctIndex") ?: 0,
            explain = map.str("explain").orEmpty(),
            reward = reward,
        )
    }
}
