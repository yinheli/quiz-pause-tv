package com.quizpause.tv

import com.quizpause.tv.core.asJsonArray
import com.quizpause.tv.core.asJsonObject
import com.quizpause.tv.core.parseJson
import java.io.File
import kotlin.math.abs
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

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

    fun readJson(relative: String): JsonElement =
        parseJson(File(repoRoot(), relative).readText(Charsets.UTF_8))

    fun assertJsonClose(actual: JsonElement?, expected: JsonElement?, tolerance: Double, path: String = "$") {
        val expectedElement = expected
        val actualElement = actual
        if (expectedElement == null || expectedElement is JsonNull) {
            if (actualElement != null && actualElement !is JsonNull) {
                throw AssertionError("$path: expected null, got $actualElement")
            }
            return
        }
        if (actualElement == null || actualElement is JsonNull) {
            throw AssertionError("$path: expected $expectedElement, got null")
        }
        when (expectedElement) {
            is JsonPrimitive -> {
                if (expectedElement.isString) {
                    if (actualElement !is JsonPrimitive || !actualElement.isString || actualElement.content != expectedElement.content) {
                        throw AssertionError("$path: expected $expectedElement, got $actualElement")
                    }
                    return
                }
                val expectedBoolean = expectedElement.booleanOrNull
                if (expectedBoolean != null) {
                    val actualBoolean = (actualElement as? JsonPrimitive)
                        ?.takeIf { !it.isString }
                        ?.booleanOrNull
                    if (actualBoolean != expectedBoolean) {
                        throw AssertionError("$path: expected $expectedElement, got $actualElement")
                    }
                    return
                }
                val expectedNumber = expectedElement.content.toDoubleOrNull()
                    ?: throw AssertionError("$path: expected primitive $expectedElement")
                val actualNumber = (actualElement as? JsonPrimitive)
                    ?.takeIf { !it.isString }
                    ?.content
                    ?.toDoubleOrNull()
                    ?: throw AssertionError("$path: expected number $expectedNumber, got $actualElement")
                val diff = abs(actualNumber - expectedNumber)
                if (diff > tolerance) {
                    throw AssertionError(
                        "$path: expected $expectedNumber, got $actualNumber (diff=$diff > $tolerance)",
                    )
                }
            }
            is JsonArray -> {
                if (actualElement !is JsonArray) {
                    throw AssertionError("$path: expected array, got $actualElement")
                }
                if (actualElement.size != expectedElement.size) {
                    throw AssertionError(
                        "$path: expected array size ${expectedElement.size}, got ${actualElement.size}",
                    )
                }
                for (i in expectedElement.indices) {
                    assertJsonClose(actualElement[i], expectedElement[i], tolerance, "$path[$i]")
                }
            }
            is JsonObject -> {
                if (actualElement !is JsonObject) {
                    throw AssertionError("$path: expected object, got $actualElement")
                }
                for ((key, value) in expectedElement) {
                    if (!actualElement.containsKey(key)) {
                        throw AssertionError("$path.$key: missing key")
                    }
                    assertJsonClose(actualElement[key], value, tolerance, "$path.$key")
                }
            }
            else -> {
                if (actualElement != expectedElement) {
                    throw AssertionError("$path: expected $expectedElement, got $actualElement")
                }
            }
        }
    }

    fun mapOf(value: JsonElement?): JsonObject =
        value.asJsonObject() ?: error("expected object but got $value")

    fun listOf(value: JsonElement?): JsonArray =
        value.asJsonArray() ?: error("expected array but got $value")
}
