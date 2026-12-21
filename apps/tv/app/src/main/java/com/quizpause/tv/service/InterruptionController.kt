package com.quizpause.tv.service

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent

class InterruptionController(private val context: Context) {
    private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val handler = Handler(Looper.getMainLooper())
    private var active = false
    private var mutedByUs = false
    private var pauseKeySent = false
    private var focusRequest: AudioFocusRequest? = null
    private var focusRetry: Runnable? = null
    private val legacyListener = AudioManager.OnAudioFocusChangeListener { change ->
        handleFocusChange(change)
    }

    @Synchronized
    fun acquire() {
        if (active) return
        active = true
        val result = requestFocusLocked()
        Log.i(TAG, "audioFocus request gain=AUDIOFOCUS_GAIN_TRANSIENT result=$result")
        if (result != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            fallbackMute()
        }
        pauseIfPlayingLocked()
    }

    @Synchronized
    fun release(resumePlayback: Boolean = false) {
        if (!active) return
        active = false
        cancelFocusRetryLocked()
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
        if (resumePlayback && pauseKeySent) {
            sendMediaKey(KeyEvent.KEYCODE_MEDIA_PLAY, "play")
        }
        pauseKeySent = false
    }

    private fun requestFocusLocked(): Int {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val request = focusRequest ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
                            .build(),
                    )
                    .setOnAudioFocusChangeListener({ change -> handleFocusChange(change) }, handler)
                    .build()
                    .also { focusRequest = it }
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
    }

    private fun handleFocusChange(change: Int) {
        Log.i(TAG, "audioFocus change=$change")
        if (!active) return
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            scheduleFocusRetry()
        }
    }

    @Synchronized
    private fun scheduleFocusRetry() {
        if (!active || focusRetry != null) return
        val retry = Runnable {
            synchronized(this) {
                focusRetry = null
                if (!active) return@Runnable
                val result = requestFocusLocked()
                Log.i(TAG, "audioFocus retry gain=AUDIOFOCUS_GAIN_TRANSIENT result=$result")
                if (result != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
                    fallbackMute()
                }
                pauseIfPlayingLocked()
            }
        }
        focusRetry = retry
        handler.postDelayed(retry, FOCUS_RETRY_DELAY_MS)
    }

    private fun cancelFocusRetryLocked() {
        focusRetry?.let { handler.removeCallbacks(it) }
        focusRetry = null
    }

    private fun pauseIfPlayingLocked() {
        if (!audio.isMusicActive()) {
            Log.i(TAG, "mediaKey pause skipped; no active playback")
            return
        }
        if (sendMediaKey(KeyEvent.KEYCODE_MEDIA_PAUSE, "pause")) {
            pauseKeySent = true
        }
    }

    private fun sendMediaKey(keyCode: Int, label: String): Boolean {
        return try {
            val now = SystemClock.uptimeMillis()
            val down = KeyEvent(now, now, KeyEvent.ACTION_DOWN, keyCode, 0)
            val up = KeyEvent(now, now, KeyEvent.ACTION_UP, keyCode, 0)
            audio.dispatchMediaKeyEvent(down)
            audio.dispatchMediaKeyEvent(up)
            Log.i(TAG, "mediaKey dispatch $label key=$keyCode")
            true
        } catch (e: Exception) {
            Log.w(TAG, "mediaKey dispatch $label failed key=$keyCode", e)
            false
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
        private const val FOCUS_RETRY_DELAY_MS = 800L
    }
}
