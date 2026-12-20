package com.quizpause.tv.service

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.util.Log

class InterruptionController(private val context: Context) {
    private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private var active = false
    private var mutedByUs = false
    private var focusRequest: AudioFocusRequest? = null
    private val legacyListener = AudioManager.OnAudioFocusChangeListener { change ->
        Log.i(TAG, "audioFocus change=$change")
    }

    @Synchronized
    fun acquire() {
        if (active) return
        active = true
        val result = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val attributes = AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
                    .build()
                val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(attributes)
                    .setOnAudioFocusChangeListener { change ->
                        Log.i(TAG, "audioFocus change=$change")
                    }
                    .build()
                focusRequest = request
                audio.requestAudioFocus(request)
            } else {
                @Suppress("DEPRECATION")
                audio.requestAudioFocus(
                    legacyListener,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT,
                )
            }
        } catch (e: Exception) {
            Log.w(TAG, "audioFocus request failed", e)
            AudioManager.AUDIOFOCUS_REQUEST_FAILED
        }
        Log.i(TAG, "audioFocus request gain=AUDIOFOCUS_GAIN_TRANSIENT result=$result")
        if (result != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            fallbackMute()
        }
    }

    @Synchronized
    fun release() {
        if (!active) return
        active = false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val request = focusRequest
            focusRequest = null
            val result = if (request != null) {
                runCatching { audio.abandonAudioFocusRequest(request) }.getOrDefault(-1)
            } else {
                -1
            }
            Log.i(TAG, "audioFocus abandon result=$result")
        } else {
            @Suppress("DEPRECATION")
            val result = runCatching { audio.abandonAudioFocus(legacyListener) }.getOrDefault(-1)
            Log.i(TAG, "audioFocus abandon result=$result")
        }
        if (mutedByUs) {
            runCatching { audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0) }
            Log.i(TAG, "mute fallback unmuted STREAM_MUSIC")
            mutedByUs = false
        }
    }

    private fun fallbackMute() {
        try {
            if (!audio.isStreamMute(AudioManager.STREAM_MUSIC)) {
                audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, 0)
                mutedByUs = true
                Log.i(TAG, "audioFocus denied; fallback muted STREAM_MUSIC")
            } else {
                Log.i(TAG, "audioFocus denied; STREAM_MUSIC already muted")
            }
        } catch (e: Exception) {
            Log.w(TAG, "fallback mute failed", e)
        }
    }

    companion object {
        private const val TAG = "QuizPause"
    }
}
