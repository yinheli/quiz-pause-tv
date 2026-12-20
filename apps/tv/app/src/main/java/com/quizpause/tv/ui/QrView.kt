package com.quizpause.tv.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.view.View
import com.quizpause.tv.core.QrCode
import com.quizpause.tv.core.QrMatrix

class QrView(context: Context) : View(context) {
    private var matrix: QrMatrix? = null
    private val backgroundPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
    private val modulePaint = Paint().apply {
        color = Color.parseColor("#2B211A")
        isAntiAlias = false
    }
    private val placeholderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#806957")
        textSize = UiKit.dp(context, 16f).toFloat()
        textAlign = Paint.Align.CENTER
    }
    private val rect = RectF()

    fun setPayload(payload: String?) {
        matrix = if (payload.isNullOrBlank()) null else runCatching { QrCode.encodeToMatrix(payload) }.getOrNull()
        invalidate()
    }

    fun setMatrix(value: QrMatrix?) {
        matrix = value
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        val radius = minOf(w, h) * 0.09f
        rect.set(0f, 0f, w, h)
        canvas.drawRoundRect(rect, radius, radius, backgroundPaint)
        val current = matrix
        if (current == null) {
            canvas.drawText("正在生成绑定码…", w / 2f, h / 2f, placeholderPaint)
            return
        }
        val side = minOf(w, h)
        val padding = side * 0.06f
        val quiet = 4f
        val total = current.size + quiet * 2
        val cell = (side - padding * 2) / total
        val originX = (w - side) / 2f + padding + quiet * cell
        val originY = (h - side) / 2f + padding + quiet * cell
        for (y in 0 until current.size) {
            for (x in 0 until current.size) {
                if (current.isDark(x, y)) {
                    canvas.drawRect(
                        originX + x * cell,
                        originY + y * cell,
                        originX + (x + 1) * cell + 0.35f,
                        originY + (y + 1) * cell + 0.35f,
                        modulePaint,
                    )
                }
            }
        }
    }
}
