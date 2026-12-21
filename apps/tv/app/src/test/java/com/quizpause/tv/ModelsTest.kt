package com.quizpause.tv

import com.quizpause.tv.core.AppJson
import com.quizpause.tv.core.DeviceRuntimeStateInput
import com.quizpause.tv.core.DeviceSyncRequest
import com.quizpause.tv.core.ModelParser
import com.quizpause.tv.core.SyncEvent
import com.quizpause.tv.core.SyncUsage
import com.quizpause.tv.core.asBooleanOrNull
import com.quizpause.tv.core.asDisplayString
import com.quizpause.tv.core.int
import com.quizpause.tv.core.jsonObjectOf
import com.quizpause.tv.core.str
import kotlinx.serialization.json.JsonNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ModelsTest {
    @Test
    fun parsesBindingTicketAndConfigSnapshotFromContractShape() {
        val ticket = ModelParser.parseBindingTicket(
            TestSupport.mapOf(
                TestSupport.readJson("apps/tv/app/src/test/resources/binding-ticket.json"),
            ),
        )
        assertEquals("tkt_abc", ticket.ticketId)
        assertEquals("048291", ticket.pairCode)
        assertEquals("qpb_poll", ticket.pollToken)
        assertEquals(600, ticket.ttlSeconds)
        assertTrue(ticket.qrPayload.startsWith("quizpause://bind?"))

        val config = ModelParser.parseConfig(
            TestSupport.mapOf(
                TestSupport.readJson("apps/tv/app/src/test/resources/config-snapshot.json"),
            ),
        )
        assertEquals(3, config.epoch)
        assertEquals("challenge", config.mode)
        assertEquals(20, config.rules.D)
        assertEquals(30, config.rules.H)
        assertEquals("3-5", config.family.ageTier)
        assertEquals("果果", config.family.childNickname)
        assertEquals(1, config.managedApps.size)
        assertEquals("com.example.video", config.managedApps[0].packageName)
        assertEquals(2, config.bypass.revision)
        assertTrue(config.bypass.active)
        assertEquals(30, config.bypass.grantedMinutes)
        assertTrue(config.device.guarded)
        assertTrue(config.device.strictLockEnabled)
        assertEquals(4, config.forceLock.revision)
        assertTrue(config.forceLock.active)
        assertEquals("flk_1", config.forceLock.lockId)
        assertEquals("2026-12-20T12:03:00.000Z", config.forceLock.startedAt)
        assertEquals("2026-12-20", config.today?.day)
    }

    @Test
    fun parsesSyncResponseAndSerializesSyncRequest() {
        val response = ModelParser.parseSyncResponse(
            TestSupport.mapOf(
                TestSupport.readJson("apps/tv/app/src/test/resources/sync-response.json"),
            ),
        )
        assertEquals("2026-12-20", response.day)
        assertEquals(listOf("use_1"), response.acceptedUsageIds)
        assertEquals(listOf("evt_1"), response.acceptedEventIds)
        assertEquals(listOf("use_old"), response.duplicateUsageIds)
        assertTrue(response.duplicateEventIds.isEmpty())
        assertEquals(3, response.config.epoch)
        assertFalse(response.config.device.strictLockEnabled)
        assertEquals(0, response.config.forceLock.revision)
        assertFalse(response.config.forceLock.active)

        val request = DeviceSyncRequest(
            day = "2026-12-20",
            utcOffsetMinutes = 480,
            batchId = "bat_1",
            appliedEpoch = 3,
            usage = listOf(SyncUsage("use_1", "child", 30, "ses_1")),
            events = listOf(
                SyncEvent(
                    "evt_1",
                    "gate_open",
                    "2026-12-20T12:05:00.000Z",
                    jsonObjectOf("gateId" to "gate_1"),
                ),
            ),
            state = DeviceRuntimeStateInput(
                continuousSeconds = 300,
                wrongStreak = 0,
                gateOpen = false,
                gateSuspended = false,
                restActive = false,
                restEndsAt = null,
                locked = false,
                lockReason = null,
                guardStatus = "watching",
            ),
        )
        val body = TestSupport.mapOf(AppJson.encodeToJsonElement(DeviceSyncRequest.serializer(), request))
        assertEquals("2026-12-20", body.str("day"))
        assertEquals(480, body.int("utcOffsetMinutes"))
        assertEquals(3, body.int("appliedEpoch"))
        val usage = TestSupport.mapOf(TestSupport.listOf(body["usage"]).first())
        assertEquals("ses_1", usage.str("sessionId"))
        val events = TestSupport.mapOf(TestSupport.listOf(body["events"]).first())
        assertEquals("gate_1", TestSupport.mapOf(events["data"]).str("gateId"))
        val state = TestSupport.mapOf(body["state"])
        assertEquals(JsonNull, state["restEndsAt"])
        assertEquals(JsonNull, state["lockReason"])
        assertEquals("watching", state.str("guardStatus"))
        assertFalse(state["locked"].asBooleanOrNull() ?: true)
        val parentRequest = DeviceSyncRequest(
            day = "2026-12-20",
            utcOffsetMinutes = 480,
            batchId = "bat_2",
            appliedEpoch = 3,
            usage = listOf(SyncUsage("use_2", "parent", 15)),
            events = emptyList(),
            state = request.state,
        )
        val parentUsage = TestSupport.mapOf(
            TestSupport.listOf(
                TestSupport.mapOf(
                    AppJson.encodeToJsonElement(DeviceSyncRequest.serializer(), parentRequest),
                )["usage"],
            ).first(),
        )
        assertFalse(parentUsage.containsKey("sessionId"))
        assertEquals(15, parentUsage.int("seconds"))
        assertEquals("15", parentUsage["seconds"].asDisplayString())
    }
}
