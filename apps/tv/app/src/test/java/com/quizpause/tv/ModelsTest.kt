package com.quizpause.tv

import com.quizpause.tv.core.DeviceRuntimeStateInput
import com.quizpause.tv.core.DeviceSyncRequest
import com.quizpause.tv.core.ModelParser
import com.quizpause.tv.core.SyncEvent
import com.quizpause.tv.core.SyncUsage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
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

        val request = DeviceSyncRequest(
            day = "2026-12-20",
            utcOffsetMinutes = 480,
            batchId = "bat_1",
            appliedEpoch = 3,
            usage = listOf(SyncUsage("use_1", "child", 30, "ses_1")),
            events = listOf(SyncEvent("evt_1", "gate_open", "2026-12-20T12:05:00.000Z", mapOf("gateId" to "gate_1"))),
            state = DeviceRuntimeStateInput(
                continuousSeconds = 300,
                wrongStreak = 0,
                gateOpen = false,
                gateSuspended = false,
                restActive = false,
                restEndsAt = null,
                locked = false,
                lockReason = null,
            ),
        )
        val body = request.toMap()
        assertEquals("2026-12-20", body["day"])
        assertEquals(480, body["utcOffsetMinutes"])
        assertEquals(3, body["appliedEpoch"])
        val usage = TestSupport.listOf(body["usage"]).first()
        assertEquals("ses_1", TestSupport.mapOf(usage)["sessionId"])
        val events = TestSupport.listOf(body["events"]).first()
        assertEquals("gate_1", TestSupport.mapOf(TestSupport.mapOf(events)["data"])["gateId"])
        val state = TestSupport.mapOf(body["state"])
        assertNull(state["restEndsAt"])
        assertFalse(state["locked"] as Boolean)
    }
}
