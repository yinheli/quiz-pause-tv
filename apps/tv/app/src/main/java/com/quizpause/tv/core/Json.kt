package com.quizpause.tv.core

object Json {
    fun parse(text: String): Any? = Parser(text).parseValue()

    fun stringify(value: Any?): String = StringBuilder().also { write(it, value) }.toString()

    private fun write(out: StringBuilder, value: Any?) {
        when (value) {
            null -> out.append("null")
            is String -> writeString(out, value)
            is Boolean -> out.append(if (value) "true" else "false")
            is Int, is Long -> out.append(value.toString())
            is Float, is Double -> {
                val number = (value as Number).toDouble()
                if (number.isFinite() && number == number.toLong().toDouble()) {
                    out.append(number.toLong().toString())
                } else if (number.isFinite()) {
                    out.append(number.toString())
                } else {
                    out.append("null")
                }
            }
            is Map<*, *> -> {
                out.append('{')
                var first = true
                for ((key, item) in value) {
                    if (!first) out.append(',')
                    first = false
                    writeString(out, key.toString())
                    out.append(':')
                    write(out, item)
                }
                out.append('}')
            }
            is Iterable<*> -> {
                out.append('[')
                var first = true
                for (item in value) {
                    if (!first) out.append(',')
                    first = false
                    write(out, item)
                }
                out.append(']')
            }
            is Array<*> -> write(out, value.toList())
            else -> writeString(out, value.toString())
        }
    }

    private fun writeString(out: StringBuilder, value: String) {
        out.append('"')
        for (ch in value) {
            when (ch) {
                '"' -> out.append("\\\"")
                '\\' -> out.append("\\\\")
                '\n' -> out.append("\\n")
                '\r' -> out.append("\\r")
                '\t' -> out.append("\\t")
                '\b' -> out.append("\\b")
                '\u000c' -> out.append("\\f")
                else -> {
                    if (ch.code < 0x20) {
                        out.append(String.format("\\u%04x", ch.code))
                    } else {
                        out.append(ch)
                    }
                }
            }
        }
        out.append('"')
    }

    private class Parser(private val source: String) {
        private var index = 0

        fun parseValue(): Any? {
            skipWhitespace()
            if (index >= source.length) throw IllegalArgumentException("unexpected end of json")
            return when (val ch = source[index]) {
                '{' -> parseObject()
                '[' -> parseArray()
                '"' -> parseString()
                't' -> parseLiteral("true", true)
                'f' -> parseLiteral("false", false)
                'n' -> parseLiteral("null", null)
                '-', in '0'..'9' -> parseNumber()
                else -> throw IllegalArgumentException("unexpected character $ch at $index")
            }
        }

        private fun parseObject(): Map<String, Any?> {
            index += 1
            val result = LinkedHashMap<String, Any?>()
            skipWhitespace()
            if (peek() == '}') {
                index += 1
                return result
            }
            while (true) {
                skipWhitespace()
                if (peek() != '"') throw IllegalArgumentException("expected string key at $index")
                val key = parseString()
                skipWhitespace()
                expect(':')
                val value = parseValue()
                result[key] = value
                skipWhitespace()
                when (peek()) {
                    ',' -> index += 1
                    '}' -> {
                        index += 1
                        return result
                    }
                    else -> throw IllegalArgumentException("expected , or } at $index")
                }
            }
        }

        private fun parseArray(): List<Any?> {
            index += 1
            val result = ArrayList<Any?>()
            skipWhitespace()
            if (peek() == ']') {
                index += 1
                return result
            }
            while (true) {
                result.add(parseValue())
                skipWhitespace()
                when (peek()) {
                    ',' -> index += 1
                    ']' -> {
                        index += 1
                        return result
                    }
                    else -> throw IllegalArgumentException("expected , or ] at $index")
                }
            }
        }

        private fun parseString(): String {
            expect('"')
            val out = StringBuilder()
            while (index < source.length) {
                val ch = source[index++]
                when (ch) {
                    '"' -> return out.toString()
                    '\\' -> {
                        if (index >= source.length) throw IllegalArgumentException("unterminated escape")
                        when (val esc = source[index++]) {
                            '"' -> out.append('"')
                            '\\' -> out.append('\\')
                            '/' -> out.append('/')
                            'b' -> out.append('\b')
                            'f' -> out.append('\u000c')
                            'n' -> out.append('\n')
                            'r' -> out.append('\r')
                            't' -> out.append('\t')
                            'u' -> {
                                if (index + 4 > source.length) throw IllegalArgumentException("bad unicode escape")
                                out.append(source.substring(index, index + 4).toInt(16).toChar())
                                index += 4
                            }
                            else -> throw IllegalArgumentException("bad escape $esc")
                        }
                    }
                    else -> out.append(ch)
                }
            }
            throw IllegalArgumentException("unterminated string")
        }

        private fun parseNumber(): Number {
            val start = index
            if (peek() == '-') index += 1
            while (index < source.length && source[index].isDigit()) index += 1
            var isFloat = false
            if (index < source.length && source[index] == '.') {
                isFloat = true
                index += 1
                while (index < source.length && source[index].isDigit()) index += 1
            }
            if (index < source.length && (source[index] == 'e' || source[index] == 'E')) {
                isFloat = true
                index += 1
                if (index < source.length && (source[index] == '+' || source[index] == '-')) index += 1
                while (index < source.length && source[index].isDigit()) index += 1
            }
            val raw = source.substring(start, index)
            return if (isFloat) raw.toDouble() else raw.toLong()
        }

        private fun parseLiteral(text: String, result: Any?): Any? {
            if (!source.startsWith(text, index)) throw IllegalArgumentException("bad literal at $index")
            index += text.length
            return result
        }

        private fun skipWhitespace() {
            while (index < source.length && source[index].isWhitespace()) index += 1
        }

        private fun peek(): Char {
            if (index >= source.length) throw IllegalArgumentException("unexpected end of json")
            return source[index]
        }

        private fun expect(ch: Char) {
            if (peek() != ch) throw IllegalArgumentException("expected $ch at $index")
            index += 1
        }
    }
}

@Suppress("UNCHECKED_CAST")
fun Any?.asJsonMap(): Map<String, Any?>? = this as? Map<String, Any?>

@Suppress("UNCHECKED_CAST")
fun Any?.asJsonList(): List<Any?>? = this as? List<Any?>

fun Map<String, Any?>.str(key: String): String? = this[key] as? String
fun Map<String, Any?>.bool(key: String): Boolean? = this[key] as? Boolean
fun Map<String, Any?>.num(key: String): Double? = (this[key] as? Number)?.toDouble()
fun Map<String, Any?>.int(key: String): Int? = (this[key] as? Number)?.toInt()
fun Map<String, Any?>.long(key: String): Long? = (this[key] as? Number)?.toLong()
fun Map<String, Any?>.map(key: String): Map<String, Any?>? = (this[key] as? Map<*, *>)?.entries?.associate { it.key.toString() to it.value }
fun Map<String, Any?>.list(key: String): List<Any?>? = this[key] as? List<Any?>
