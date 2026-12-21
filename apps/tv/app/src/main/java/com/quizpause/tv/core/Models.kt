package com.quizpause.tv.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

class ApiException(
    val code: String,
    override val message: String,
    val httpStatus: Int,
    val serverTime: String? = null,
) : Exception(message)

@Serializable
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

@Serializable
data class MembershipDto(
    val plan: String,
    val active: Boolean,
    val expiresAt: String?,
    val updatedAt: String,
)

@Serializable
data class FamilyInfo(
    val id: String,
    val childNickname: String?,
    val ageTier: String,
    val membership: MembershipDto,
)

@Serializable
data class DeviceIdentity(
    val id: String,
    val name: String,
    val guarded: Boolean,
    val suspendReason: String?,
    val boundAt: String,
    val strictLockEnabled: Boolean = false,
)

@Serializable
data class ForceLockDto(
    val revision: Int = 0,
    val active: Boolean = false,
    val lockId: String? = null,
    val startedAt: String? = null,
)

@Serializable
data class ManagedApp(
    val packageName: String,
    val displayName: String,
    val source: String,
)

@Serializable
data class BypassSnapshotDto(
    val revision: Int,
    val active: Boolean,
    val unlockId: String?,
    val startedAt: String?,
    val endsAt: String?,
    val remainingSeconds: Int,
    val grantedMinutes: Int?,
)

@Serializable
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

@Serializable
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
    val forceLock: ForceLockDto = ForceLockDto(),
)

@Serializable
data class QuizOption(
    val label: String,
    val icon: String?,
    val correct: Boolean?,
)

@Serializable
data class VisualDto(
    val type: String,
    val icon: String,
    val count: Int?,
    val groups: List<Int>?,
)

@Serializable
data class AudioDto(
    val prompt: String?,
    val explain: String?,
)

@Serializable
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

@Serializable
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

@Serializable
data class QuizAnswerResult(
    val attemptId: String,
    val questionId: String,
    val correct: Boolean,
    val correctIndex: Int,
    val explain: String,
    val reward: RewardDto?,
)

@Serializable
data class SyncUsage(
    val usageId: String,
    val kind: String,
    val seconds: Int,
    val sessionId: String? = null,
)

@Serializable
data class SyncEvent(
    val clientEventId: String,
    val type: String,
    val occurredAt: String,
    val data: JsonObject,
)

@Serializable
data class DeviceRuntimeStateInput(
    val continuousSeconds: Int,
    val wrongStreak: Int,
    val gateOpen: Boolean,
    val gateSuspended: Boolean,
    val restActive: Boolean,
    val restEndsAt: String?,
    val locked: Boolean,
    val lockReason: String?,
    val guardStatus: String,
)

@Serializable
data class DeviceSyncRequest(
    val day: String,
    val utcOffsetMinutes: Int,
    val batchId: String,
    val appliedEpoch: Int,
    val usage: List<SyncUsage>,
    val events: List<SyncEvent>,
    val state: DeviceRuntimeStateInput,
)

@Serializable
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
    fun parseBindingTicket(map: JsonObject): BindingTicket = BindingTicket(
        ticketId = map.str("ticketId").orEmpty(),
        pairCode = map.str("pairCode").orEmpty(),
        qrPayload = map.str("qrPayload").orEmpty(),
        pollToken = map.str("pollToken").orEmpty(),
        expiresAt = map.str("expiresAt").orEmpty(),
        ttlSeconds = map.int("ttlSeconds") ?: BindingCopy.ttlSeconds,
    )

    fun parseBindingPoll(map: JsonObject): BindingPollResult {
        return when (map.str("status")) {
            "bound" -> BindingPollResult.Bound(
                deviceId = map.str("deviceId").orEmpty(),
                deviceToken = map.str("deviceToken").orEmpty(),
                familyId = map.str("familyId").orEmpty(),
                boundAt = map.str("boundAt").orEmpty(),
                serverTime = map.str("serverTime").orEmpty(),
                config = parseConfig(map.map("config") ?: EmptyJsonObject),
            )
            else -> BindingPollResult.Pending(
                expiresAt = map.str("expiresAt").orEmpty(),
                serverTime = map.str("serverTime").orEmpty(),
            )
        }
    }

    fun parseConfig(map: JsonObject): ConfigSnapshot {
        val deviceMap = map.map("device") ?: EmptyJsonObject
        val familyMap = map.map("family") ?: EmptyJsonObject
        val membershipMap = familyMap.map("membership") ?: EmptyJsonObject
        val bypassMap = map.map("bypass") ?: EmptyJsonObject
        val forceLockMap = map.map("forceLock") ?: EmptyJsonObject
        val apps = map.list("managedApps").orEmpty().mapNotNull { item ->
            val appMap = item.asJsonObject() ?: return@mapNotNull null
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
                strictLockEnabled = deviceMap.bool("strictLockEnabled") ?: false,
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
            forceLock = ForceLockDto(
                revision = forceLockMap.int("revision") ?: 0,
                active = forceLockMap.bool("active") ?: false,
                lockId = forceLockMap.str("lockId"),
                startedAt = forceLockMap.str("startedAt"),
            ),
        )
    }

    fun parseSyncResponse(map: JsonObject): DeviceSyncResponse {
        val accepted = map.map("accepted") ?: EmptyJsonObject
        val duplicates = map.map("duplicates") ?: EmptyJsonObject
        return DeviceSyncResponse(
            serverTime = map.str("serverTime").orEmpty(),
            day = map.str("day").orEmpty(),
            acceptedUsageIds = accepted.list("usageIds").orEmpty().map { it.asDisplayString() },
            acceptedEventIds = accepted.list("eventIds").orEmpty().map { it.asDisplayString() },
            duplicateUsageIds = duplicates.list("usageIds").orEmpty().map { it.asDisplayString() },
            duplicateEventIds = duplicates.list("eventIds").orEmpty().map { it.asDisplayString() },
            config = parseConfig(map.map("config") ?: EmptyJsonObject),
        )
    }

    fun parseQuestion(map: JsonObject): QuizQuestion {
        val options = map.list("options").orEmpty().mapNotNull { item ->
            val optionMap = item.asJsonObject() ?: return@mapNotNull null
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
                groups = it.list("groups").orEmpty().mapNotNull { value -> value.asIntOrNull() },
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

    fun parseAnswerResult(map: JsonObject): QuizAnswerResult {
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
