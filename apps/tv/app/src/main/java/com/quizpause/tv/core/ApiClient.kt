package com.quizpause.tv.core

import com.quizpause.tv.BuildConfig
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import kotlinx.serialization.json.JsonElement

class ApiClient(
    baseUrlProvider: () -> String = { BuildConfig.API_BASE_URL },
) {
    @Volatile
    var debugOffline: Boolean = false

    private val baseUrlProvider = baseUrlProvider

    private fun baseUrl(): String = baseUrlProvider().trim().trimEnd('/')

    fun openEventStream(token: String, onEvent: () -> Unit, isCancelled: () -> Boolean) {
        if (debugOffline) throw ApiException("NETWORK_ERROR", "调试模拟离线", 0)
        val connection = try {
            (URL(baseUrl() + "/api/tv/events").openConnection() as HttpURLConnection)
        } catch (e: Exception) {
            throw ApiException("NETWORK_ERROR", "无法连接服务器", 0)
        }
        try {
            connection.requestMethod = "GET"
            connection.connectTimeout = 3000
            connection.readTimeout = 35000
            connection.useCaches = false
            connection.setRequestProperty("Accept", "text/event-stream")
            connection.setRequestProperty("Authorization", "Bearer $token")
            val status = connection.responseCode
            if (status !in 200..299) {
                throw ApiException("NETWORK_ERROR", "SSE 连接失败（$status）", status)
            }
            connection.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
                while (!isCancelled()) {
                    val line = reader.readLine() ?: break
                    if (line.startsWith("data:")) onEvent()
                }
            }
        } catch (e: ApiException) {
            throw e
        } catch (e: Exception) {
            if (isCancelled()) return
            throw ApiException("NETWORK_ERROR", e.message ?: "SSE 连接失败", 0)
        } finally {
            connection.disconnect()
        }
    }

    fun createBindingTicket(
        installationId: String,
        deviceName: String,
        model: String,
        androidVersion: String,
        appVersion: String,
        idempotencyKey: String = UUID.randomUUID().toString(),
    ): BindingTicket {
        val body = jsonObjectOf(
            "installationId" to installationId,
            "deviceName" to deviceName,
            "model" to model,
            "androidVersion" to androidVersion,
            "appVersion" to appVersion,
        )
        val response = request(
            method = "POST",
            path = "/api/tv/binding-tickets",
            body = body,
            token = null,
            idempotencyKey = idempotencyKey,
        )
        return ModelParser.parseBindingTicket(response.asJsonObject() ?: EmptyJsonObject)
    }

    fun pollBindingTicket(ticketId: String, pollToken: String): BindingPollResult {
        val response = request(
            method = "GET",
            path = "/api/tv/binding-tickets/$ticketId",
            token = pollToken,
        )
        return ModelParser.parseBindingPoll(response.asJsonObject() ?: EmptyJsonObject)
    }

    fun refreshBindingTicket(ticketId: String, pollToken: String): BindingTicket {
        val response = request(
            method = "POST",
            path = "/api/tv/binding-tickets/$ticketId/refresh",
            token = pollToken,
            body = EmptyJsonObject,
        )
        return ModelParser.parseBindingTicket(response.asJsonObject() ?: EmptyJsonObject)
    }

    fun getConfig(deviceToken: String): ConfigSnapshot {
        val response = request(
            method = "GET",
            path = "/api/tv/config",
            token = deviceToken,
        )
        return ModelParser.parseConfig(response.asJsonObject() ?: EmptyJsonObject)
    }

    fun sync(deviceToken: String, request: DeviceSyncRequest): DeviceSyncResponse {
        val response = request(
            method = "POST",
            path = "/api/tv/sync",
            token = deviceToken,
            body = AppJson.encodeToJsonElement(DeviceSyncRequest.serializer(), request),
            idempotencyKey = null,
        )
        return ModelParser.parseSyncResponse(response.asJsonObject() ?: EmptyJsonObject)
    }

    fun getNextQuestion(
        deviceToken: String,
        day: String,
        utcOffsetMinutes: Int,
        level: String,
        excludeQuestionIds: List<String>,
    ): QuizQuestion {
        val body = jsonObjectOf(
            "day" to day,
            "utcOffsetMinutes" to utcOffsetMinutes,
            "level" to level,
            "excludeQuestionIds" to excludeQuestionIds.take(50),
        )
        val response = request(
            method = "POST",
            path = "/api/quiz/next",
            token = deviceToken,
            body = body,
        )
        val map = response.asJsonObject() ?: EmptyJsonObject
        return ModelParser.parseQuestion(map.map("question") ?: EmptyJsonObject)
    }

    fun answerQuiz(
        deviceToken: String,
        attemptId: String,
        questionId: String,
        optionIndex: Int,
        day: String,
        utcOffsetMinutes: Int,
        gateId: String,
    ): QuizAnswerResult {
        val body = jsonObjectOf(
            "attemptId" to attemptId,
            "questionId" to questionId,
            "optionIndex" to optionIndex,
            "day" to day,
            "utcOffsetMinutes" to utcOffsetMinutes,
            "gateId" to gateId,
        )
        val response = request(
            method = "POST",
            path = "/api/quiz/answer",
            token = deviceToken,
            body = body,
        )
        return ModelParser.parseAnswerResult(response.asJsonObject() ?: EmptyJsonObject)
    }

    private fun request(
        method: String,
        path: String,
        token: String? = null,
        body: JsonElement? = null,
        idempotencyKey: String? = null,
    ): JsonElement? {
        if (debugOffline) throw ApiException("NETWORK_ERROR", "调试模拟离线", 0)
        val connection = try {
            (URL(baseUrl() + path).openConnection() as HttpURLConnection)
        } catch (e: Exception) {
            throw ApiException("NETWORK_ERROR", "无法连接服务器", 0)
        }
        var status = 0
        var responseText = ""
        var headerServerTime: String? = null
        try {
            connection.requestMethod = method
            connection.connectTimeout = 3000
            connection.readTimeout = 4500
            connection.useCaches = false
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
            if (idempotencyKey != null) connection.setRequestProperty("Idempotency-Key", idempotencyKey)
            if (method != "GET" && body != null) {
                connection.doOutput = true
                val payload = encodeJson(body).toByteArray(Charsets.UTF_8)
                connection.setFixedLengthStreamingMode(payload.size)
                connection.outputStream.use { it.write(payload) }
            }
            status = connection.responseCode
            headerServerTime = connection.getHeaderField("X-Server-Time")
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            if (stream != null) {
                responseText = BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText() }
            }
        } catch (e: ApiException) {
            throw e
        } catch (e: Exception) {
            throw ApiException("NETWORK_ERROR", e.message ?: "网络连接失败", status)
        } finally {
            connection.disconnect()
        }

        val parsed = if (responseText.isBlank()) null else runCatching { parseJson(responseText) }.getOrNull()
        if (status in 200..299) {
            return parsed
        }
        val root = parsed.asJsonObject()
        val error = root?.map("error")
        val code = error?.str("code") ?: "HTTP_$status"
        val message = error?.str("message") ?: "请求失败（$status）"
        val serverTime = root?.str("serverTime") ?: headerServerTime
        throw ApiException(code, message, status, serverTime)
    }
}
