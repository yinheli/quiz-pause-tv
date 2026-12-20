package com.quizpause.tv.core

import kotlin.math.abs
import kotlin.math.max

data class QrMatrix(
    val size: Int,
    val modules: Array<BooleanArray>,
    val version: Int,
    val mask: Int,
) {
    fun isDark(x: Int, y: Int): Boolean =
        x in 0 until size && y in 0 until size && modules[y][x]
}

object QrCode {
    private data class BlockSpec(
        val total: Int,
        val ecPerBlock: Int,
        val g1Blocks: Int,
        val g1Data: Int,
        val g2Blocks: Int,
        val g2Data: Int,
    ) {
        val dataCodewords: Int get() = g1Blocks * g1Data + g2Blocks * g2Data
    }

    private val M_SPECS = arrayOf(
        null,
        BlockSpec(26, 10, 1, 16, 0, 0),
        BlockSpec(44, 16, 1, 28, 0, 0),
        BlockSpec(70, 26, 1, 44, 0, 0),
        BlockSpec(100, 18, 2, 32, 0, 0),
        BlockSpec(134, 24, 2, 43, 0, 0),
        BlockSpec(172, 16, 4, 27, 0, 0),
        BlockSpec(196, 18, 4, 31, 0, 0),
        BlockSpec(242, 22, 2, 38, 2, 39),
        BlockSpec(292, 22, 3, 36, 2, 37),
        BlockSpec(346, 26, 4, 43, 1, 44),
        BlockSpec(404, 30, 1, 50, 4, 51),
        BlockSpec(466, 22, 6, 36, 2, 37),
        BlockSpec(532, 22, 8, 37, 1, 38),
    )

    private val ALIGNMENT = arrayOf(
        intArrayOf(),
        intArrayOf(),
        intArrayOf(6, 18),
        intArrayOf(6, 22),
        intArrayOf(6, 26),
        intArrayOf(6, 30),
        intArrayOf(6, 34),
        intArrayOf(6, 22, 38),
        intArrayOf(6, 24, 42),
        intArrayOf(6, 26, 46),
        intArrayOf(6, 28, 50),
        intArrayOf(6, 30, 54),
        intArrayOf(6, 32, 58),
        intArrayOf(6, 34, 62),
    )

    private val GF_EXP = IntArray(512)
    private val GF_LOG = IntArray(256)

    init {
        var x = 1
        for (i in 0 until 255) {
            GF_EXP[i] = x
            GF_LOG[x] = i
            x = x shl 1
            if (x and 0x100 != 0) x = x xor 0x11D
        }
        for (i in 255 until 512) GF_EXP[i] = GF_EXP[i - 255]
    }

    private fun gfMul(a: Int, b: Int): Int {
        if (a == 0 || b == 0) return 0
        return GF_EXP[(GF_LOG[a] + GF_LOG[b]) % 255]
    }

    private fun encode(text: String): QrMatrix {
        val bytes = text.toByteArray(Charsets.UTF_8)
        var version = -1
        var spec: BlockSpec? = null
        for (v in 1 until M_SPECS.size) {
            val s = M_SPECS[v] ?: continue
            val countBits = if (v <= 9) 8 else 16
            val neededBits = 4 + countBits + bytes.size * 8
            if (neededBits <= s.dataCodewords * 8) {
                version = v
                spec = s
                break
            }
        }
        require(version > 0 && spec != null) { "QR payload too long" }

        val dataCodewords = buildDataCodewords(bytes, version, spec)
        val blocks = splitBlocks(dataCodewords, spec)
        val allCodewords = interleave(blocks, spec.ecPerBlock)
        return buildMatrix(version, allCodewords)
    }

    private fun buildDataCodewords(bytes: ByteArray, version: Int, spec: BlockSpec): IntArray {
        val bits = BitBuffer()
        bits.append(0b0100, 4)
        bits.append(bytes.size, if (version <= 9) 8 else 16)
        for (b in bytes) bits.append(b.toInt() and 0xFF, 8)
        val capacityBits = spec.dataCodewords * 8
        val terminator = minOf(4, capacityBits - bits.length)
        if (terminator > 0) bits.append(0, terminator)
        while (bits.length % 8 != 0) bits.append(0, 1)
        val out = ArrayList<Int>()
        val raw = bits.toBytes()
        for (b in raw) out.add(b)
        var pad = 0xEC
        while (out.size < spec.dataCodewords) {
            out.add(pad)
            pad = if (pad == 0xEC) 0x11 else 0xEC
        }
        return out.take(spec.dataCodewords).toIntArray()
    }

    private data class Block(val data: IntArray, val ec: IntArray)

    private fun splitBlocks(data: IntArray, spec: BlockSpec): List<Block> {
        val blocks = ArrayList<Block>()
        var offset = 0
        fun add(count: Int, dataLen: Int) {
            repeat(count) {
                val chunk = data.copyOfRange(offset, offset + dataLen)
                offset += dataLen
                val ec = reedSolomonRemainder(chunk, spec.ecPerBlock)
                blocks.add(Block(chunk, ec))
            }
        }
        add(spec.g1Blocks, spec.g1Data)
        add(spec.g2Blocks, spec.g2Data)
        require(offset == data.size)
        return blocks
    }

    private fun interleave(blocks: List<Block>, ecPerBlock: Int): IntArray {
        val result = ArrayList<Int>(blocks.sumOf { it.data.size + it.ec.size })
        val maxData = blocks.maxOfOrNull { it.data.size } ?: 0
        for (i in 0 until maxData) {
            for (block in blocks) {
                if (i < block.data.size) result.add(block.data[i])
            }
        }
        for (i in 0 until ecPerBlock) {
            for (block in blocks) {
                if (i < block.ec.size) result.add(block.ec[i])
            }
        }
        return result.toIntArray()
    }

    private fun reedSolomonRemainder(data: IntArray, degree: Int): IntArray {
        val divisor = IntArray(degree)
        divisor[degree - 1] = 1
        var root = 1
        for (i in 0 until degree) {
            for (j in 0 until degree) {
                divisor[j] = gfMul(divisor[j], root)
                if (j + 1 < degree) divisor[j] = divisor[j] xor divisor[j + 1]
            }
            root = gfMul(root, 0x02)
        }
        val result = IntArray(degree)
        for (b in data) {
            val factor = b xor result[0]
            if (degree - 1 >= 0) System.arraycopy(result, 1, result, 0, degree - 1)
            result[degree - 1] = 0
            for (i in 0 until degree) {
                result[i] = result[i] xor gfMul(divisor[i], factor)
            }
        }
        return result
    }

    private class BitBuffer {
        private val bits = ArrayList<Boolean>()
        val length: Int get() = bits.size

        fun append(value: Int, length: Int) {
            for (i in length - 1 downTo 0) bits.add(((value ushr i) and 1) != 0)
        }

        fun toBytes(): IntArray {
            val out = IntArray((bits.size + 7) / 8)
            for (i in bits.indices) {
                if (bits[i]) out[i ushr 3] = out[i ushr 3] or (1 shl (7 - (i and 7)))
            }
            return out
        }

        fun get(index: Int): Boolean = if (index in bits.indices) bits[index] else false
    }

    private class Grid(val version: Int, val size: Int) {
        val modules = Array(size) { BooleanArray(size) }
        val isFunction = Array(size) { BooleanArray(size) }

        fun setFunction(x: Int, y: Int, dark: Boolean) {
            if (x in 0 until size && y in 0 until size) {
                modules[y][x] = dark
                isFunction[y][x] = true
            }
        }

        fun drawFinder(cx: Int, cy: Int) {
            for (dy in -4..4) {
                for (dx in -4..4) {
                    val dist = max(abs(dx), abs(dy))
                    val dark = dist != 2 && dist != 4
                    setFunction(cx + dx, cy + dy, dark)
                }
            }
        }

        fun drawAlignment(cx: Int, cy: Int) {
            for (dy in -2..2) {
                for (dx in -2..2) {
                    val dist = max(abs(dx), abs(dy))
                    setFunction(cx + dx, cy + dy, dist != 1)
                }
            }
        }

        fun drawFormatBits(mask: Int) {
            val data = (0 shl 3) or mask
            var rem = data
            for (i in 0 until 10) {
                rem = (rem shl 1) xor ((rem ushr 9) * 0x537)
            }
            val bits = ((data shl 10) or rem) xor 0x5412
            fun bit(i: Int) = ((bits ushr i) and 1) != 0
            for (i in 0..5) setFunction(8, i, bit(i))
            setFunction(8, 7, bit(6))
            setFunction(8, 8, bit(7))
            setFunction(7, 8, bit(8))
            for (i in 9..14) setFunction(14 - i, 8, bit(i))
            for (i in 0..7) setFunction(size - 1 - i, 8, bit(i))
            for (i in 8..14) setFunction(8, size - 15 + i, bit(i))
            setFunction(8, size - 8, true)
        }

        fun drawVersionBits(version: Int) {
            if (version < 7) return
            var rem = version
            for (i in 0 until 12) {
                rem = (rem shl 1) xor ((rem ushr 11) * 0x1F25)
            }
            val bits = (version shl 12) or rem
            for (i in 0 until 18) {
                val bit = ((bits ushr i) and 1) != 0
                val a = size - 11 + i % 3
                val b = i / 3
                setFunction(a, b, bit)
                setFunction(b, a, bit)
            }
        }
    }

    private fun buildMatrix(version: Int, codewords: IntArray): QrMatrix {
        val size = 17 + version * 4
        val grid = Grid(version, size)
        grid.drawFinder(3, 3)
        grid.drawFinder(size - 4, 3)
        grid.drawFinder(3, size - 4)
        for (i in 8 until size - 8) {
            grid.setFunction(6, i, i % 2 == 0)
            grid.setFunction(i, 6, i % 2 == 0)
        }
        val alignments = ALIGNMENT[version]
        for ((i, cy) in alignments.withIndex()) {
            for ((j, cx) in alignments.withIndex()) {
                if ((i == 0 && j == 0) || (i == 0 && j == alignments.size - 1) ||
                    (i == alignments.size - 1 && j == 0)
                ) continue
                grid.drawAlignment(cx, cy)
            }
        }
        grid.drawFormatBits(0)
        grid.drawVersionBits(version)

        val bits = BitBuffer()
        for (cw in codewords) bits.append(cw, 8)

        var bitIndex = 0
        var right = size - 1
        while (right >= 1) {
            if (right == 6) right -= 1
            for (vert in 0 until size) {
                for (j in 0..1) {
                    val x = right - j
                    val upward = ((right + 1) and 2) == 0
                    val y = if (upward) size - 1 - vert else vert
                    if (!grid.isFunction[y][x]) {
                        grid.modules[y][x] = bits.get(bitIndex)
                        bitIndex += 1
                    }
                }
            }
            right -= 2
        }

        var bestMask = 0
        var bestPenalty = Int.MAX_VALUE
        for (mask in 0 until 8) {
            val candidate = applyMask(grid.modules, grid.isFunction, mask)
            val penalty = penaltyScore(candidate)
            if (penalty < bestPenalty) {
                bestPenalty = penalty
                bestMask = mask
            }
        }
        val finalModules = applyMask(grid.modules, grid.isFunction, bestMask)
        val formatted = withFormatBits(finalModules, bestMask)
        return QrMatrix(size, formatted, version, bestMask)
    }

    private fun maskBit(mask: Int, x: Int, y: Int): Boolean = when (mask) {
        0 -> (x + y) % 2 == 0
        1 -> y % 2 == 0
        2 -> x % 3 == 0
        3 -> (x + y) % 3 == 0
        4 -> (y / 2 + x / 3) % 2 == 0
        5 -> (x * y) % 2 + (x * y) % 3 == 0
        6 -> ((x * y) % 2 + (x * y) % 3) % 2 == 0
        7 -> ((x + y) % 2 + (x * y) % 3) % 2 == 0
        else -> false
    }

    private fun applyMask(
        modules: Array<BooleanArray>,
        isFunction: Array<BooleanArray>,
        mask: Int,
    ): Array<BooleanArray> {
        val size = modules.size
        val out = Array(size) { BooleanArray(size) }
        for (y in 0 until size) {
            for (x in 0 until size) {
                out[y][x] = if (!isFunction[y][x] && maskBit(mask, x, y)) !modules[y][x] else modules[y][x]
            }
        }
        return out
    }

    private fun withFormatBits(matrix: Array<BooleanArray>, mask: Int): Array<BooleanArray> {
        val size = matrix.size
        val out = Array(size) { matrix[it].clone() }
        val data = mask
        var rem = data
        for (i in 0 until 10) rem = (rem shl 1) xor ((rem ushr 9) * 0x537)
        val bits = ((data shl 10) or rem) xor 0x5412
        fun bit(i: Int) = ((bits ushr i) and 1) != 0
        fun set(x: Int, y: Int, dark: Boolean) {
            if (x in 0 until size && y in 0 until size) out[y][x] = dark
        }
        for (i in 0..5) set(8, i, bit(i))
        set(8, 7, bit(6))
        set(8, 8, bit(7))
        set(7, 8, bit(8))
        for (i in 9..14) set(14 - i, 8, bit(i))
        for (i in 0..7) set(size - 1 - i, 8, bit(i))
        for (i in 8..14) set(8, size - 15 + i, bit(i))
        set(8, size - 8, true)
        return out
    }

    private fun penaltyScore(modules: Array<BooleanArray>): Int {
        val size = modules.size
        var penalty = 0
        for (y in 0 until size) {
            var runColor = modules[y][0]
            var runLen = 1
            for (x in 1 until size) {
                if (modules[y][x] == runColor) {
                    runLen += 1
                } else {
                    if (runLen >= 5) penalty += 3 + (runLen - 5)
                    runColor = modules[y][x]
                    runLen = 1
                }
            }
            if (runLen >= 5) penalty += 3 + (runLen - 5)
        }
        for (x in 0 until size) {
            var runColor = modules[0][x]
            var runLen = 1
            for (y in 1 until size) {
                if (modules[y][x] == runColor) {
                    runLen += 1
                } else {
                    if (runLen >= 5) penalty += 3 + (runLen - 5)
                    runColor = modules[y][x]
                    runLen = 1
                }
            }
            if (runLen >= 5) penalty += 3 + (runLen - 5)
        }
        for (y in 0 until size - 1) {
            for (x in 0 until size - 1) {
                val c = modules[y][x]
                if (modules[y][x + 1] == c && modules[y + 1][x] == c && modules[y + 1][x + 1] == c) {
                    penalty += 3
                }
            }
        }
        val patternA = booleanArrayOf(
            true, false, true, true, true, false, true, false, false, false, false,
        )
        val patternB = booleanArrayOf(
            false, false, false, false, true, false, true, true, true, false, true,
        )
        fun matchesRow(y: Int, start: Int, pattern: BooleanArray): Boolean {
            for (i in pattern.indices) {
                if (modules[y][start + i] != pattern[i]) return false
            }
            return true
        }
        fun matchesCol(x: Int, start: Int, pattern: BooleanArray): Boolean {
            for (i in pattern.indices) {
                if (modules[start + i][x] != pattern[i]) return false
            }
            return true
        }
        for (y in 0 until size) {
            for (start in 0..size - 11) {
                if (matchesRow(y, start, patternA) || matchesRow(y, start, patternB)) penalty += 40
            }
        }
        for (x in 0 until size) {
            for (start in 0..size - 11) {
                if (matchesCol(x, start, patternA) || matchesCol(x, start, patternB)) penalty += 40
            }
        }
        var dark = 0
        for (y in 0 until size) for (x in 0 until size) if (modules[y][x]) dark += 1
        val total = size * size
        val percent = dark * 100.0 / total
        penalty += (abs(percent - 50.0) / 5.0).toInt() * 10
        return penalty
    }

    fun encodeToMatrix(text: String): QrMatrix = encode(text)
}
