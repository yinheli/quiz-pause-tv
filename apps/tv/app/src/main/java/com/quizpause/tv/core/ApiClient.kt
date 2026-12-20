package com.quizpause.tv.core

import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID

class ApiClient(
    baseUrlProvider: () -> String = { "http://10.0.2.2:8787" },
) {
    private val baseUrlProvider = baseUrlProvider

    private fun baseUrl(): String = baseUrlProvider().trim().trimEnd('/')

    fun createBindingTicket(
        installationId: String,
        deviceName: String,
        model: String,
        androidVersion: String,
        appVersion: String,
        idempotencyKey: String = UUID.randomUUID().toString(),
    ): BindingTicket {
        val body = linkedMapOf<String, Any?>(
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
        return ModelParser.parseBindingTicket(response.asJsonMap() ?: emptyMap())
    }

    fun pollBindingTicket(ticketId: String, pollToken: String): BindingPollResult {
        val response = request(
            method = "GET",
            path = "/api/tv/binding-tickets/$ticketId",
            token = pollToken,
        )
        return ModelParser.parseBindingPoll(response.asJsonMap() ?: emptyMap())
    }

    fun refreshBindingTicket(ticketId: String, pollToken: String): BindingTicket {
        val response = request(
            method = "POST",
            path = "/api/tv/binding-tickets/$ticketId/refresh",
            token = pollToken,
            body = emptyMap<String, Any?>(),
        )
        return ModelParser.parseBindingTicket(response.asJsonMap() ?: emptyMap())
    }

    fun getConfig(deviceToken: String): ConfigSnapshot {
        val response = request(
            method = "GET",
            path = "/api/tv/config",
            token = deviceToken,
        )
        return ModelParser.parseConfig(response.asJsonMap() ?: emptyMap())
    }

    fun sync(deviceToken: String, request: DeviceSyncRequest): DeviceSyncResponse {
        val response = request(
            method = "POST",
            path = "/api/tv/sync",
            token = deviceToken,
            body = request.toMap(),
            idempotencyKey = null,
        )
        return ModelParser.parseSyncResponse(response.asJsonMap() ?: emptyMap())
    }

    fun getNextQuestion(
        deviceToken: String,
        day: String,
        utcOffsetMinutes: Int,
        level: String,
        excludeQuestionIds: List<String>,
    ): QuizQuestion {
        val body = linkedMapOf<String, Any?>(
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
        val map = response.asJsonMap() ?: emptyMap()
        return ModelParser.parseQuestion(map.map("question") ?: emptyMap())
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
        val body = linkedMapOf<String, Any?>(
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
        return ModelParser.parseAnswerResult(response.asJsonMap() ?: emptyMap())
    }

    private fun request(
        method: String,
        path: String,
        token: String? = null,
        body: Any? = null,
        idempotencyKey: String? = null,
    ): Any? {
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
                val payload = Json.stringify(body).toByteArray(Charsets.UTF_8)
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

        val parsed = if (responseText.isBlank()) null else runCatching { Json.parse(responseText) }.getOrNull()
        if (status in 200..299) {
            return parsed
        }
        val error = (parsed as? Map<*, *>)?.get("error") as? Map<*, *>
        val code = (error?.get("code") as? String) ?: "HTTP_$status"
        val message = (error?.get("message") as? String) ?: "请求失败（$status）"
        val map = parsed.asJsonMap()
        val serverTime = map?.str("serverTime") ?: headerServerTime
        throw ApiException(code, message, status, serverTime)
    }
}
