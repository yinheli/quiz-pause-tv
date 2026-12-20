package com.quizpause.tv.core

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

val AppJson: Json = Json {
    ignoreUnknownKeys = true
    explicitNulls = true
    isLenient = false
    encodeDefaults = false
}

val EmptyJsonObject: JsonObject = JsonObject(emptyMap())

fun parseJson(text: String): JsonElement = AppJson.parseToJsonElement(text)

fun encodeJson(value: JsonElement): String = AppJson.encodeToString(JsonElement.serializer(), value)

fun jsonObjectOf(vararg pairs: Pair<String, Any?>): JsonObject =
    JsonObject(LinkedHashMap<String, JsonElement>().apply {
        for ((key, value) in pairs) put(key, value.toJsonElement())
    })

fun jsonArrayOf(values: Iterable<Any?>): JsonArray =
    JsonArray(values.map { it.toJsonElement() })

fun Any?.toJsonElement(): JsonElement = when (this) {
    null -> JsonNull
    is JsonElement -> this
    is String -> JsonPrimitive(this)
    is Boolean -> JsonPrimitive(this)
    is Int -> JsonPrimitive(this)
    is Long -> JsonPrimitive(this)
    is Double -> when {
        !isFinite() -> JsonNull
        this == toLong().toDouble() -> JsonPrimitive(toLong())
        else -> JsonPrimitive(this)
    }
    is Float -> (this as Number).toDouble().toJsonElement()
    is Iterable<*> -> JsonArray(map { it.toJsonElement() })
    is Array<*> -> JsonArray(map { it.toJsonElement() })
    else -> JsonPrimitive(toString())
}

fun JsonElement?.asJsonObject(): JsonObject? = this as? JsonObject

fun JsonElement?.asJsonArray(): JsonArray? = this as? JsonArray

fun JsonElement?.asStringOrNull(): String? {
    val primitive = this as? JsonPrimitive ?: return null
    return if (primitive.isString) primitive.content else null
}

fun JsonElement?.asBooleanOrNull(): Boolean? {
    val primitive = this as? JsonPrimitive ?: return null
    if (primitive.isString) return null
    return primitive.booleanOrNull
}

fun JsonElement?.asDoubleOrNull(): Double? {
    val primitive = this as? JsonPrimitive ?: return null
    if (primitive.isString) return null
    return primitive.content.toDoubleOrNull()
}

fun JsonElement?.asLongOrNull(): Long? {
    val primitive = this as? JsonPrimitive ?: return null
    if (primitive.isString) return null
    val raw = primitive.content
    return raw.toLongOrNull() ?: raw.toDoubleOrNull()?.toLong()
}

fun JsonElement?.asIntOrNull(): Int? = asLongOrNull()?.toInt()

fun JsonElement?.asDisplayString(): String {
    val primitive = this as? JsonPrimitive
    return if (primitive != null) primitive.content else toString()
}

fun JsonObject.str(key: String): String? = this[key].asStringOrNull()
fun JsonObject.bool(key: String): Boolean? = this[key].asBooleanOrNull()
fun JsonObject.num(key: String): Double? = this[key].asDoubleOrNull()
fun JsonObject.int(key: String): Int? = this[key].asIntOrNull()
fun JsonObject.long(key: String): Long? = this[key].asLongOrNull()
fun JsonObject.map(key: String): JsonObject? = this[key].asJsonObject()
fun JsonObject.list(key: String): JsonArray? = this[key].asJsonArray()
