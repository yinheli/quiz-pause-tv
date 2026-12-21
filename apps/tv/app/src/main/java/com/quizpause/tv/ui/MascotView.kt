package com.quizpause.tv.ui

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.view.View
import kotlin.math.min

class MascotView(context: Context, var mood: String = "hello") : View(context) {
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeJoin = Paint.Join.ROUND
        strokeCap = Paint.Cap.ROUND
    }

    private val outline = Color.parseColor("#3A2A20")
    private val body = Color.parseColor("#F5AC76")
    private val belly = Color.parseColor("#FFE8C9")
    private val sprout = Color.parseColor("#7BB482")
    private val cheek = Color.parseColor("#F28B82")
    private val sun = Color.parseColor("#FFC857")
    private val sunSpark = Color.parseColor("#FFD166")
    private val skySpark = Color.parseColor("#8FD3E8")
    private val mouthDark = Color.parseColor("#5C3A2A")

    init {
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    override fun onDraw(canvas: Canvas) {
        val scale = min(width / 212f, height / 206f)
        canvas.save()
        canvas.translate((width - 212f * scale) / 2f, (height - 206f * scale) / 2f)
        canvas.scale(scale, scale)
        canvas.translate(6f, 2f)

        if (mood == "cheer") {
            drawArm(canvas, 44f, 122f, 26f, 110f, 16f, 88f, 16f, 68f, 16f, 62f)
            drawArm(canvas, 156f, 122f, 174f, 110f, 184f, 88f, 184f, 68f, 184f, 62f)
        } else if (mood == "wave" || mood == "hello") {
            drawArm(canvas, 160f, 122f, 178f, 112f, 186f, 92f, 186f, 72f, 186f, 66f)
        }

        drawOval(canvas, 66f, 178f, 22f, 12f, body, outline, 6f)
        drawOval(canvas, 134f, 178f, 22f, 12f, body, outline, 6f)

        canvas.drawPath(
            Path().apply {
                moveTo(100f, 62f)
                cubicTo(100f, 48f, 100f, 38f, 100f, 28f)
            },
            strokePaint(outline, 12f),
        )
        canvas.drawPath(
            Path().apply {
                moveTo(100f, 60f)
                cubicTo(100f, 48f, 100f, 38f, 100f, 29f)
            },
            strokePaint(sprout, 6f),
        )

        val leftLeaf = Path().apply {
            moveTo(100f, 36f)
            cubicTo(86f, 38f, 70f, 29f, 66f, 13f)
            cubicTo(86f, 11f, 100f, 22f, 100f, 36f)
            close()
        }
        val rightLeaf = Path().apply {
            moveTo(100f, 36f)
            cubicTo(114f, 38f, 130f, 29f, 134f, 13f)
            cubicTo(114f, 11f, 100f, 22f, 100f, 36f)
            close()
        }
        drawPath(canvas, leftLeaf, sprout, outline, 6.5f)
        drawPath(canvas, rightLeaf, sprout, outline, 6.5f)
        canvas.drawPath(
            Path().apply {
                moveTo(93f, 30f)
                cubicTo(87f, 24f, 81f, 20f, 74f, 18f)
            },
            strokePaint(outline, 4f, 115),
        )
        canvas.drawPath(
            Path().apply {
                moveTo(107f, 30f)
                cubicTo(113f, 24f, 119f, 20f, 126f, 18f)
            },
            strokePaint(outline, 4f, 115),
        )

        val bodyPath = Path().apply {
            moveTo(100f, 48f)
            cubicTo(146f, 48f, 174f, 82f, 174f, 122f)
            cubicTo(174f, 162f, 142f, 184f, 100f, 184f)
            cubicTo(58f, 184f, 26f, 162f, 26f, 122f)
            cubicTo(26f, 82f, 54f, 48f, 100f, 48f)
            close()
        }
        drawPath(canvas, bodyPath, body, outline, 6.5f)

        fill.alpha = 240
        fill.color = belly
        canvas.drawOval(48f, 104f, 152f, 172f, fill)
        fill.alpha = 255

        canvas.save()
        canvas.rotate(-28f, 63f, 78f)
        fill.alpha = 51
        fill.color = Color.WHITE
        canvas.drawOval(46f, 69f, 80f, 87f, fill)
        fill.alpha = 255
        canvas.restore()

        fill.alpha = 140
        fill.color = cheek
        canvas.drawOval(43f, 119f, 65f, 133f, fill)
        canvas.drawOval(135f, 119f, 157f, 133f, fill)
        fill.alpha = 255

        when (mood) {
            "cheer" -> drawCheerFace(canvas)
            "calm" -> drawCalmFace(canvas)
            "sleep" -> drawSleepFace(canvas)
            else -> drawWaveFace(canvas)
        }

        drawOval(canvas, 100f, 19f, 10f, 12f, sun, outline, 5f)

        if (mood == "cheer") {
            drawSparkle(canvas, 28f, 42f, 14f, sunSpark)
            drawSparkle(canvas, 174f, 38f, 10f, sprout)
            drawSparkle(canvas, 184f, 138f, 8f, cheek)
            drawSparkle(canvas, 18f, 132f, 7f, skySpark)
        }
        canvas.restore()
    }

    private fun drawArm(
        canvas: Canvas,
        startX: Float,
        startY: Float,
        c1x: Float,
        c1y: Float,
        c2x: Float,
        c2y: Float,
        endX: Float,
        endY: Float,
        handX: Float,
        handY: Float,
    ) {
        val arm = Path().apply {
            moveTo(startX, startY)
            cubicTo(c1x, c1y, c2x, c2y, endX, endY)
        }
        canvas.drawPath(arm, strokePaint(outline, 20f))
        canvas.drawPath(arm, strokePaint(body, 10f))
        drawOval(canvas, handX, handY, 15f, 15f, body, outline, 6f)
    }

    private fun drawWaveFace(canvas: Canvas) {
        drawEye(canvas, 76f, 107f)
        canvas.drawPath(
            Path().apply {
                moveTo(114f, 108f)
                quadTo(124f, 98f, 134f, 108f)
            },
            strokePaint(outline, 6.5f),
        )
        val mouth = Path().apply {
            moveTo(87f, 128f)
            quadTo(100f, 138f, 113f, 128f)
            quadTo(110f, 149f, 100f, 150f)
            quadTo(90f, 149f, 87f, 128f)
            close()
        }
        drawPath(canvas, mouth, mouthDark, outline, 5f)
        val tongue = Path().apply {
            moveTo(93f, 143f)
            quadTo(100f, 139f, 107f, 143f)
            quadTo(103f, 149f, 100f, 149f)
            quadTo(97f, 149f, 93f, 143f)
            close()
        }
        fill.color = cheek
        canvas.drawPath(tongue, fill)
    }

    private fun drawCalmFace(canvas: Canvas) {
        drawEye(canvas, 76f, 107f)
        drawEye(canvas, 124f, 107f)
        canvas.drawPath(
            Path().apply {
                moveTo(88f, 131f)
                quadTo(100f, 141f, 112f, 131f)
            },
            strokePaint(outline, 6f),
        )
    }

    private fun drawSleepFace(canvas: Canvas) {
        canvas.drawPath(
            Path().apply {
                moveTo(64f, 108f)
                quadTo(76f, 116f, 88f, 108f)
            },
            strokePaint(outline, 6.5f),
        )
        canvas.drawPath(
            Path().apply {
                moveTo(112f, 108f)
                quadTo(124f, 116f, 136f, 108f)
            },
            strokePaint(outline, 6.5f),
        )
        canvas.drawPath(
            Path().apply {
                moveTo(94f, 135f)
                quadTo(100f, 140f, 106f, 135f)
            },
            strokePaint(outline, 6f),
        )
    }

    private fun drawCheerFace(canvas: Canvas) {
        canvas.drawPath(
            Path().apply {
                moveTo(64f, 110f)
                quadTo(76f, 96f, 88f, 110f)
            },
            strokePaint(outline, 6.5f),
        )
        canvas.drawPath(
            Path().apply {
                moveTo(112f, 110f)
                quadTo(124f, 96f, 136f, 110f)
            },
            strokePaint(outline, 6.5f),
        )
        val mouth = Path().apply {
            moveTo(82f, 126f)
            quadTo(100f, 132f, 118f, 126f)
            quadTo(116f, 152f, 100f, 155f)
            quadTo(84f, 152f, 82f, 126f)
            close()
        }
        drawPath(canvas, mouth, mouthDark, outline, 6f)
        fill.color = cheek
        canvas.drawOval(89f, 140f, 111f, 152f, fill)
    }

    private fun drawEye(canvas: Canvas, cx: Float, cy: Float) {
        fill.color = outline
        canvas.drawOval(cx - 7f, cy - 9.5f, cx + 7f, cy + 9.5f, fill)
        fill.color = Color.WHITE
        canvas.drawCircle(cx - 2.5f, cy - 4f, 2.6f, fill)
    }

    private fun strokePaint(color: Int, width: Float, alpha: Int = 255): Paint =
        Paint(stroke).apply {
            this.color = color
            strokeWidth = width
            this.alpha = alpha
        }

    private fun drawOval(
        canvas: Canvas,
        cx: Float,
        cy: Float,
        rx: Float,
        ry: Float,
        fillColor: Int,
        strokeColor: Int? = null,
        strokeW: Float = 6f,
    ) {
        fill.color = fillColor
        canvas.drawOval(cx - rx, cy - ry, cx + rx, cy + ry, fill)
        if (strokeColor != null && strokeW > 0f) {
            stroke.color = strokeColor
            stroke.strokeWidth = strokeW
            stroke.alpha = 255
            canvas.drawOval(cx - rx, cy - ry, cx + rx, cy + ry, stroke)
        }
    }

    private fun drawPath(canvas: Canvas, path: Path, fillColor: Int, strokeColor: Int, strokeW: Float) {
        fill.color = fillColor
        canvas.drawPath(path, fill)
        stroke.color = strokeColor
        stroke.strokeWidth = strokeW
        stroke.alpha = 255
        canvas.drawPath(path, stroke)
    }

    private fun drawSparkle(canvas: Canvas, cx: Float, cy: Float, r: Float, color: Int) {
        val k = r * 0.38f
        val path = Path().apply {
            moveTo(cx, cy - r)
            lineTo(cx + k, cy - k)
            lineTo(cx + r, cy)
            lineTo(cx + k, cy + k)
            lineTo(cx, cy + r)
            lineTo(cx - k, cy + k)
            lineTo(cx - r, cy)
            lineTo(cx - k, cy - k)
            close()
        }
        drawPath(canvas, path, color, outline, 3.5f)
    }
}
