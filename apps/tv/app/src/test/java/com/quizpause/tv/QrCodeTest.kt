package com.quizpause.tv

import com.quizpause.tv.core.Json
import com.quizpause.tv.core.QrCode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class QrCodeTest {
    @Test
    fun parsesJsonPrimitivesAndNestedStructures() {
        val parsed = TestSupport.mapOf(Json.parse("""{"a":1,"b":"x","c":[true,null,2.5],"d":{"k":"v"}}"""))
        assertEquals(1L, parsed["a"])
        assertEquals("x", parsed["b"])
        val c = TestSupport.listOf(parsed["c"])
        assertEquals(true, c[0])
        assertEquals(null, c[1])
        assertEquals(2.5, (c[2] as Number).toDouble(), 0.0)
        assertEquals("v", TestSupport.mapOf(parsed["d"])["k"])
        val roundtrip = Json.parse(Json.stringify(parsed))
        TestSupport.assertJsonClose(roundtrip, parsed, 0.0)
    }

    @Test
    fun encodesVersionOnePayloadWithFinderAndTimingPatterns() {
        val matrix = QrCode.encodeToMatrix("HELLO WORLD")
        assertEquals(1, matrix.version)
        assertEquals(21, matrix.size)
        for (y in 0 until 7) {
            for (x in 0 until 7) {
                val ring = x == 0 || x == 6 || y == 0 || y == 6
                val inner = x in 2..4 && y in 2..4
                assertEquals("finder ($x,$y)", ring || inner, matrix.isDark(x, y))
            }
        }
        for (i in 8 until matrix.size - 8) {
            assertEquals("timing row $i", i % 2 == 0, matrix.isDark(i, 6))
            assertEquals("timing col $i", i % 2 == 0, matrix.isDark(6, i))
        }
        assertTrue("dark module", matrix.isDark(8, matrix.size - 8))
    }

    @Test
    fun choosesHigherVersionForLongerPayloadsAndIsDeterministic() {
        val short = QrCode.encodeToMatrix("quizpause://bind?ticketId=tkt_1&pairCode=482916")
        val long = QrCode.encodeToMatrix("quizpause://bind?ticketId=tkt_" + "a".repeat(120) + "&pairCode=482916")
        assertTrue(short.version >= 3)
        assertTrue(long.version > short.version)
        assertEquals(17 + 4 * short.version, short.size)
        assertEquals(17 + 4 * long.version, long.size)
        val again = QrCode.encodeToMatrix("quizpause://bind?ticketId=tkt_1&pairCode=482916")
        assertEquals(short.mask, again.mask)
        assertEquals(short.version, again.version)
        for (y in 0 until short.size) {
            for (x in 0 until short.size) {
                assertEquals(short.isDark(x, y), again.isDark(x, y))
            }
        }
    }
}
