package com.quizpause.tv

import com.google.zxing.BinaryBitmap
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import com.quizpause.tv.core.QrCode
import com.quizpause.tv.core.QrMatrix
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class QrCodeTest {
    private val shortPayload = "quizpause://bind?ticketId=tkt_1&pairCode=482916"
    private val longPayload = "quizpause://bind?ticketId=tkt_" + "a".repeat(120) + "&pairCode=482916"

    private fun decode(matrix: QrMatrix): String {
        val quiet = 4
        val scale = 4
        val side = (matrix.size + quiet * 2) * scale
        val pixels = IntArray(side * side) { 0xFFFFFFFF.toInt() }
        for (y in 0 until matrix.size) {
            for (x in 0 until matrix.size) {
                if (!matrix.isDark(x, y)) continue
                val baseX = (x + quiet) * scale
                val baseY = (y + quiet) * scale
                for (dy in 0 until scale) {
                    for (dx in 0 until scale) {
                        pixels[(baseY + dy) * side + baseX + dx] = 0xFF000000.toInt()
                    }
                }
            }
        }
        val source = RGBLuminanceSource(side, side, pixels)
        return QRCodeReader().decode(BinaryBitmap(HybridBinarizer(source))).text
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
        val short = QrCode.encodeToMatrix(shortPayload)
        val long = QrCode.encodeToMatrix(longPayload)
        assertTrue(short.version >= 3)
        assertTrue(long.version > short.version)
        assertEquals(17 + 4 * short.version, short.size)
        assertEquals(17 + 4 * long.version, long.size)
        val again = QrCode.encodeToMatrix(shortPayload)
        assertEquals(short.mask, again.mask)
        assertEquals(short.version, again.version)
        for (y in 0 until short.size) {
            for (x in 0 until short.size) {
                assertEquals(short.isDark(x, y), again.isDark(x, y))
            }
        }
    }

    @Test
    fun decodesShortLongAndRepeatedPayloadsBackToContent() {
        val short = QrCode.encodeToMatrix(shortPayload)
        val long = QrCode.encodeToMatrix(longPayload)
        assertEquals(shortPayload, decode(short))
        assertEquals(longPayload, decode(long))
        val repeated = QrCode.encodeToMatrix(shortPayload)
        assertEquals(shortPayload, decode(repeated))
        assertEquals(short.size, repeated.size)
    }
}
