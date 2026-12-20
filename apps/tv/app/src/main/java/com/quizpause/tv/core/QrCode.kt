package com.quizpause.tv.core

import com.google.zxing.EncodeHintType
import com.google.zxing.WriterException
import com.google.zxing.common.BitMatrix
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import com.google.zxing.qrcode.encoder.Encoder

class QrMatrix(
    val size: Int,
    val version: Int,
    val mask: Int,
    private val modules: BitMatrix,
) {
    fun isDark(x: Int, y: Int): Boolean =
        x in 0 until size && y in 0 until size && modules.get(x, y)
}

object QrCode {
    private val HINTS = mapOf(
        EncodeHintType.CHARACTER_SET to "UTF-8",
        EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M,
    )

    fun encodeToMatrix(text: String): QrMatrix {
        val code = try {
            Encoder.encode(text, ErrorCorrectionLevel.M, HINTS)
        } catch (e: WriterException) {
            throw IllegalArgumentException("QR payload too long", e)
        }
        val byteMatrix = code.matrix
        val size = byteMatrix.width
        val version = code.version?.versionNumber ?: ((size - 17) / 4)
        val mask = code.maskPattern
        val modules = BitMatrix(size, size)
        for (y in 0 until size) {
            for (x in 0 until size) {
                if (byteMatrix.get(x, y).toInt() == 1) modules.set(x, y)
            }
        }
        return QrMatrix(size, version, mask, modules)
    }
}
