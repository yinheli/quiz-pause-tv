package com.quizpause.tv

import com.quizpause.tv.core.Json
import com.quizpause.tv.core.asJsonList
import com.quizpause.tv.core.asJsonMap
import java.io.File
import kotlin.math.abs

object TestSupport {
    fun repoRoot(): File {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        var depth = 0
        while (dir != null && depth < 8) {
            if (File(dir, "packages/rules/vectors").isDirectory) return dir
            dir = dir.parentFile
            depth += 1
        }
        val env = System.getenv("GITHUB_WORKSPACE")
        if (env != null && File(env, "packages/rules/vectors").isDirectory) return File(env)
        error("cannot locate repository root from ${System.getProperty("user.dir")}")
    }

    fun readJson(relative: String): Any? =
        Json.parse(File(repoRoot(), relative).readText(Charsets.UTF_8))

    fun assertJsonClose(actual: Any?, expected: Any?, tolerance: Double, path: String = "$") {
        if (expected is Number) {
            if (actual !is Number) {
                throw AssertionError("$path: expected number $expected, got $actual")
            }
            val diff = abs(actual.toDouble() - expected.toDouble())
            if (diff > tolerance) {
                throw AssertionError("$path: expected $expected, got $actual (diff=$diff > $tolerance)")
            }
            return
        }
        if (expected == null) {
            if (actual != null) throw AssertionError("$path: expected null, got $actual")
            return
        }
        if (expected is Boolean || expected is String) {
            if (actual != expected) throw AssertionError("$path: expected $expected, got $actual")
            return
        }
        if (expected is List<*>) {
            if (actual !is List<*>) throw AssertionError("$path: expected array, got $actual")
            if (actual.size != expected.size) {
                throw AssertionError("$path: expected array size ${expected.size}, got ${actual.size}")
            }
            for (i in expected.indices) {
                assertJsonClose(actual[i], expected[i], tolerance, "$path[$i]")
            }
            return
        }
        if (expected is Map<*, *>) {
            if (actual !is Map<*, *>) throw AssertionError("$path: expected object, got $actual")
            for ((key, value) in expected) {
                if (!actual.containsKey(key)) throw AssertionError("$path.$key: missing key")
                assertJsonClose(actual[key], value, tolerance, "$path.$key")
            }
            return
        }
        if (actual != expected) throw AssertionError("$path: expected $expected, got $actual")
    }

    @Suppress("UNCHECKED_CAST")
    fun mapOf(value: Any?): Map<String, Any?> =
        value.asJsonMap() ?: error("expected object but got $value")

    @Suppress("UNCHECKED_CAST")
    fun listOf(value: Any?): List<Any?> =
        value.asJsonList() ?: error("expected array but got $value")
}
