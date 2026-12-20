package com.quizpause.tv

import com.quizpause.tv.core.BypassState
import com.quizpause.tv.core.FACTORY_RULES
import com.quizpause.tv.core.ModelParser
import com.quizpause.tv.core.asBooleanOrNull
import com.quizpause.tv.core.asDisplayString
import com.quizpause.tv.core.asDoubleOrNull
import com.quizpause.tv.core.asJsonArray
import com.quizpause.tv.core.encodeJson
import com.quizpause.tv.core.int
import com.quizpause.tv.core.jsonObjectOf
import com.quizpause.tv.core.map
import com.quizpause.tv.core.createState
import com.quizpause.tv.core.engineStateFromPersist
import com.quizpause.tv.core.parseJson
import com.quizpause.tv.core.str
import com.quizpause.tv.core.toPersistJson
import kotlinx.serialization.json.JsonNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class JsonTest {
    @Test
    fun parsesAndEncodesNestedJsonWithKotlinxSerialization() {
        val parsed = TestSupport.mapOf(
            parseJson("""{"a":1,"b":"x","c":[true,null,2.5],"d":{"k":"v"}}"""),
        )
        assertEquals("x", parsed.str("b"))
        assertEquals(1, parsed.int("a"))
        val c = TestSupport.listOf(parsed["c"])
        assertEquals(true, c[0].asBooleanOrNull())
        assertTrue(c[1] is JsonNull)
        assertEquals(2.5, c[2].asDoubleOrNull() ?: 0.0, 0.0)
        assertEquals("v", parsed.map("d")?.str("k"))

        val encoded = encodeJson(parsed)
        assertTrue("integral numbers should not gain .0: $encoded", "\"a\":1" in encoded)
        val roundtrip = TestSupport.mapOf(parseJson(encoded))
        TestSupport.assertJsonClose(roundtrip, parsed, 0.0)
    }

    @Test
    fun encodesNullableValuesAndNormalizesIntegralDoubles() {
        val encoded = encodeJson(
            jsonObjectOf(
                "whole" to 20.0,
                "fraction" to 2.5,
                "none" to null,
                "list" to listOf(1, 0.0),
            ),
        )
        assertEquals("""{"whole":20,"fraction":2.5,"none":null,"list":[1,0]}""", encoded)
    }

    @Test
    fun modelParserUsesContractDefaultsForMissingAndNullFields() {
        val config = ModelParser.parseConfig(
            TestSupport.mapOf(
                parseJson(
                    """{"serverTime":"2026-12-20T12:05:00.000Z","rules":null,"managedApps":[],"device":{},"family":{"membership":{}},"bypass":{}}""",
                ),
            ),
        )
        assertEquals("2026-12-20T12:05:00.000Z", config.serverTime)
        assertEquals(0, config.epoch)
        assertEquals("客厅电视", config.device.name)
        assertEquals(true, config.device.guarded)
        assertEquals("free", config.family.membership.plan)
        assertEquals(false, config.family.membership.active)
        assertEquals("6-8", config.family.ageTier)
        assertEquals(20, config.rules.D)
        assertEquals(false, config.customRulesActive)
        assertFalse(config.bypass.active)
        assertTrue(config.managedApps.isEmpty())

        val list = parseJson("""["a",null,2]""").asJsonArray()
        assertEquals("a", list?.get(0)?.asDisplayString())
        assertEquals("null", list?.get(1)?.asDisplayString())
        assertEquals("2", list?.get(2)?.asDisplayString())
    }

    @Test
    fun engineStatePersistRoundTripPreservesFieldsAndNulls() {
        val state = createState(clockMs = 123456.0, mode = "gentle", rules = FACTORY_RULES, configEpoch = 4)
        state.watchedMin = 5.0
        state.lockReason = null
        state.bypass = BypassState(active = true, startedAt = 10.0, endsAt = 20.0, minutes = 10.0, logId = 2)
        val encoded = encodeJson(state.toPersistJson())
        val restored = engineStateFromPersist(TestSupport.mapOf(parseJson(encoded)))
        assertNotNull(restored)
        assertEquals(123456.0, restored!!.clockMs, 0.0)
        assertEquals("gentle", restored.mode)
        assertEquals(4, restored.configEpoch)
        assertEquals(5.0, restored.watchedMin, 0.0)
        assertNull(restored.lockReason)
        assertNull(restored.restEndsAt)
        assertEquals(2, restored.bypass?.logId)
        assertEquals(10.0, restored.bypass?.minutes ?: 0.0, 0.0)
        assertTrue(encoded.contains("\"restEndsAt\":null"))
    }
}
