package com.quizpause.tv.ui

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.graphics.drawable.StateListDrawable
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import com.quizpause.tv.R
import kotlin.math.min

object TvColors {
    val cream = Color.parseColor("#FFF2D8")
    val cream2 = Color.parseColor("#FFD9A8")
    val ink = Color.parseColor("#3A2A20")
    val muted = Color.parseColor("#806957")
    val accent = Color.parseColor("#E8653B")
    val accentDeep = Color.parseColor("#A64520")
    val accentSoft = Color.parseColor("#FFD5B0")
    val card = Color.parseColor("#FFFBF2")
    val sun = Color.parseColor("#FFC857")
    val sky = Color.parseColor("#8FD3E8")
    val leaf = Color.parseColor("#6FA977")
    val green = Color.parseColor("#5C9468")
    val greenSoft = Color.parseColor("#DCF0D7")
    val warn = Color.parseColor("#A5661D")
    val warnSoft = Color.parseColor("#FFE7BA")
    val focus = Color.parseColor("#9E3F1C")
    val nightInk = Color.parseColor("#FFF3DA")
    val nightMuted = Color.parseColor("#D9C8C0")
    val nightBg = Color.parseColor("#252B55")
    val nightBg2 = Color.parseColor("#493765")
    val scrim = Color.parseColor("#B828180E")
    val lineSoft = Color.parseColor("#383A2A20")
    val lineSubtle = Color.parseColor("#253A2A20")
    val optionBg = Color.parseColor("#FFFBF2")
    val focusFill = Color.parseColor("#FFE8D2")
}

object UiKit {
    fun dp(context: Context, value: Float): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, context.resources.displayMetrics).toInt()

    fun typeface(weight: Int): Typeface = when {
        weight >= 900 -> Typeface.create("sans-serif-black", Typeface.BOLD)
        weight >= 800 -> Typeface.create("sans-serif", Typeface.BOLD)
        weight >= 700 -> Typeface.create("sans-serif-medium", Typeface.BOLD)
        weight >= 600 -> Typeface.create("sans-serif-medium", Typeface.NORMAL)
        else -> Typeface.create("sans-serif", Typeface.NORMAL)
    }

    fun rounded(
        fillColor: Int,
        radiusPx: Float,
        strokeColor: Int? = null,
        strokeWidthPx: Int = 0,
    ): GradientDrawable = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        setColor(fillColor)
        cornerRadius = radiusPx
        if (strokeColor != null && strokeWidthPx > 0) setStroke(strokeWidthPx, strokeColor)
    }

    fun sticker(
        context: Context,
        fillColor: Int,
        strokeColor: Int,
        strokeDp: Float,
        radiusDp: Float,
        shadowColor: Int = TvColors.lineSoft,
        shadowDp: Float = 4f,
        shadowOffsetDp: Float = 0f,
    ): Drawable {
        val radius = dp(context, radiusDp).toFloat()
        val stroke = dp(context, strokeDp)
        val shadow = dp(context, shadowDp)
        val shadowOffset = dp(context, shadowOffsetDp)
        val shadowDrawable = rounded(shadowColor, radius)
        val front = rounded(fillColor, radius, strokeColor, stroke)
        val layers = LayerDrawable(arrayOf(shadowDrawable, front))
        layers.setLayerInset(0, 0, shadow, 0, -shadowOffset)
        layers.setLayerInset(1, 0, 0, 0, shadow)
        return layers
    }

    fun selector(
        context: Context,
        normalFill: Int,
        focusedFill: Int,
        normalStroke: Int,
        focusedStroke: Int,
        radiusDp: Float,
        strokeDp: Float = 3f,
        focusedStrokeDp: Float = 5f,
        shadowDp: Float = 4f,
        shadowColor: Int = TvColors.lineSoft,
    ): Drawable {
        val normal = sticker(context, normalFill, normalStroke, strokeDp, radiusDp, shadowColor, shadowDp)
        val focused = sticker(context, focusedFill, focusedStroke, focusedStrokeDp, radiusDp, shadowColor, shadowDp)
        return StateListDrawable().apply {
            addState(intArrayOf(android.R.attr.state_focused), focused)
            addState(intArrayOf(), normal)
        }
    }

    fun applyFocusEffect(context: Context, view: View) {
        view.isFocusable = true
        view.isFocusableInTouchMode = false
        view.setOnFocusChangeListener { v, hasFocus ->
            val scale = if (hasFocus) 1.035f else 1f
            v.animate().scaleX(scale).scaleY(scale)
                .translationY(if (hasFocus) -dp(context, 2f).toFloat() else 0f)
                .setDuration(110).start()
        }
    }

    fun text(
        context: Context,
        content: String,
        sizeSp: Float,
        color: Int = TvColors.ink,
        weight: Int = 600,
        gravity: Int = Gravity.START,
        lineSpacingMultiplier: Float = 1.25f,
    ): TextView = TextView(context).apply {
        text = content
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
        setTextColor(color)
        typeface = typeface(weight)
        this.gravity = gravity
        setLineSpacing(0f, lineSpacingMultiplier)
        includeFontPadding = false
        setTextIsSelectable(false)
    }

    fun button(
        context: Context,
        label: String,
        sizeSp: Float = 24f,
        primary: Boolean = false,
        compact: Boolean = false,
    ): Button {
        val normalFill = if (primary) TvColors.accent else TvColors.card
        val focusedFill = if (primary) TvColors.focus else TvColors.focusFill
        val normalText = if (primary) Color.WHITE else TvColors.ink
        val focusedText = if (primary) Color.WHITE else TvColors.accentDeep
        val bgSelector = selector(
            context,
            normalFill,
            focusedFill,
            TvColors.ink,
            TvColors.focus,
            radiusDp = 18f,
            strokeDp = 3f,
            focusedStrokeDp = 5f,
        )
        val colors = ColorStateList(
            arrayOf(intArrayOf(android.R.attr.state_focused), intArrayOf()),
            intArrayOf(focusedText, normalText),
        )
        return Button(context).apply {
            text = label
            isAllCaps = false
            setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
            typeface = typeface(900)
            setTextColor(colors)
            background = bgSelector
            stateListAnimator = null
            minHeight = 0
            minWidth = 0
            includeFontPadding = false
            isSingleLine = false
            gravity = Gravity.CENTER
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
            val h = if (compact) 18f else 24f
            val v = if (compact) 10f else 14f
            setPadding(dp(context, h), dp(context, v), dp(context, h), dp(context, v))
            applyFocusEffect(context, this)
        }
    }

    fun cardLayout(
        context: Context,
        fill: Int = TvColors.card,
        radiusDp: Float = 30f,
        strokeDp: Float = 4f,
        paddingDp: Float = 28f,
        shadowDp: Float = 8f,
    ): LinearLayout = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        background = sticker(context, fill, TvColors.ink, strokeDp, radiusDp, TvColors.lineSoft, shadowDp)
        setPadding(dp(context, paddingDp), dp(context, paddingDp), dp(context, paddingDp), dp(context, paddingDp))
    }

    fun chip(
        context: Context,
        content: String,
        sizeSp: Float = 18f,
        fill: Int = TvColors.card,
        textColor: Int = TvColors.ink,
        strokeColor: Int = TvColors.ink,
    ): TextView = TextView(context).apply {
        text = content
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
        typeface = typeface(800)
        setTextColor(textColor)
        background = sticker(context, fill, strokeColor, 2f, 999f, TvColors.lineSoft, 3f)
        setPadding(dp(context, 14f), dp(context, 8f), dp(context, 14f), dp(context, 11f))
        includeFontPadding = false
        gravity = Gravity.CENTER
    }

    fun iconView(context: Context, resId: Int, sizeDp: Float, tint: Int? = null): ImageView =
        ImageView(context).apply {
            setImageResource(resId)
            scaleType = ImageView.ScaleType.FIT_CENTER
            if (tint != null) setColorFilter(tint)
            layoutParams = LinearLayout.LayoutParams(dp(context, sizeDp), dp(context, sizeDp))
        }

    fun questionIconRes(key: String?): Int = when (key) {
        "circleRed" -> R.drawable.q_icon_circle_red
        "circleBlue" -> R.drawable.q_icon_circle_blue
        "squareYellow" -> R.drawable.q_icon_square_yellow
        "triangleGreen" -> R.drawable.q_icon_triangle_green
        "starYellow" -> R.drawable.q_icon_star_yellow
        "sun" -> R.drawable.q_icon_sun
        "moon" -> R.drawable.q_icon_moon
        "apple" -> R.drawable.q_icon_apple
        "carrot" -> R.drawable.q_icon_carrot
        "balloon" -> R.drawable.q_icon_balloon
        "fish" -> R.drawable.q_icon_fish
        "bird" -> R.drawable.q_icon_bird
        "elephant" -> R.drawable.q_icon_elephant
        else -> 0
    }

    fun uiIconRes(name: String): Int = when (name) {
        "leaf" -> R.drawable.ic_ui_leaf
        "shield" -> R.drawable.ic_ui_shield
        "refresh" -> R.drawable.ic_ui_refresh
        "speaker" -> R.drawable.ic_ui_speaker
        "moonLine" -> R.drawable.ic_ui_moonline
        "unlock" -> R.drawable.ic_ui_unlock
        "check" -> R.drawable.ic_ui_check
        "overlay" -> R.drawable.ic_ui_overlay
        "usage" -> R.drawable.ic_ui_usage
        "moon" -> R.drawable.ic_ui_moon
        "tv" -> R.drawable.ic_ui_tv
        "clock" -> R.drawable.ic_ui_clock
        else -> R.drawable.ic_ui_leaf
    }

    fun editText(context: Context, hint: String, value: String): EditText =
        EditText(context).apply {
            setText(value)
            this.hint = hint
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
            setTextColor(TvColors.ink)
            setHintTextColor(TvColors.muted)
            typeface = typeface(600)
            background = sticker(context, Color.WHITE, TvColors.ink, 2.5f, 14f, TvColors.lineSoft, 3f)
            setPadding(dp(context, 16f), dp(context, 12f), dp(context, 16f), dp(context, 12f))
            isSingleLine = true
            setSelectAllOnFocus(true)
        }

    fun spacer(context: Context, heightDp: Float): View = View(context).apply {
        layoutParams = LinearLayout.LayoutParams(1, dp(context, heightDp))
    }

    fun space(context: Context, widthDp: Float): View = View(context).apply {
        layoutParams = LinearLayout.LayoutParams(dp(context, widthDp), 1)
    }

    fun formatProgressPercent(watched: Double, hardCap: Int): Int {
        if (hardCap <= 0) return 0
        return (watched / hardCap * 100).toInt().coerceIn(0, 100)
    }

    fun backgroundWarm(context: Context): Drawable = WarmBackgroundDrawable()
    fun backgroundNight(context: Context): Drawable = NightBackgroundDrawable()
}

class WarmBackgroundDrawable : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

    override fun draw(canvas: Canvas) {
        val bounds = bounds
        val w = bounds.width().toFloat()
        val h = bounds.height().toFloat()
        paint.shader = android.graphics.LinearGradient(
            0f, 0f, w, h,
            intArrayOf(TvColors.cream, TvColors.cream2),
            null,
            android.graphics.Shader.TileMode.CLAMP,
        )
        canvas.drawRect(bounds, paint)
        paint.shader = null
        paint.color = Color.argb(60, 255, 255, 255)
        canvas.drawCircle(w * 0.88f, h * 0.1f, w * 0.06f, paint)
        paint.color = Color.argb(120, 255, 213, 176)
        canvas.drawCircle(w * 0.86f, h * 0.14f, w * 0.15f, paint)
        paint.color = Color.argb(18, 58, 42, 32)
        val step = 34f * density
        var y = step / 2
        while (y < h) {
            var x = step / 2
            while (x < w) {
                canvas.drawCircle(x, y, 2.2f * density, paint)
                x += step
            }
            y += step
        }
    }

    private val density: Float get() = 1f

    override fun setAlpha(alpha: Int) {
        paint.alpha = alpha
    }

    override fun setColorFilter(colorFilter: ColorFilter?) {
        paint.colorFilter = colorFilter
    }

    override fun getOpacity(): Int = PixelFormat.OPAQUE
}

class NightBackgroundDrawable : Drawable() {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

    override fun draw(canvas: Canvas) {
        val bounds = bounds
        val w = bounds.width().toFloat()
        val h = bounds.height().toFloat()
        paint.shader = android.graphics.LinearGradient(
            0f, 0f, w, h,
            intArrayOf(TvColors.nightBg, TvColors.nightBg2),
            null,
            android.graphics.Shader.TileMode.CLAMP,
        )
        canvas.drawRect(bounds, paint)
        paint.shader = null
        paint.color = Color.argb(50, 255, 235, 180)
        canvas.drawCircle(w * 0.78f, h * 0.18f, w * 0.055f, paint)
        paint.color = Color.argb(20, 255, 255, 255)
        val step = 38f
        var y = 20f
        while (y < h) {
            var x = 18f
            while (x < w) {
                canvas.drawCircle(x, y, 2f, paint)
                x += step
            }
            y += step
        }
        paint.color = Color.argb(140, 255, 233, 189)
        val stars = arrayOf(
            floatArrayOf(0.12f, 0.18f, 2.4f),
            floatArrayOf(0.24f, 0.34f, 2f),
            floatArrayOf(0.80f, 0.22f, 3f),
            floatArrayOf(0.88f, 0.44f, 2f),
            floatArrayOf(0.16f, 0.72f, 2.6f),
            floatArrayOf(0.72f, 0.78f, 2.2f),
            floatArrayOf(0.42f, 0.12f, 1.8f),
            floatArrayOf(0.62f, 0.62f, 1.8f),
        )
        for (star in stars) {
            canvas.drawCircle(w * star[0], h * star[1], star[2], paint)
        }
    }

    override fun setAlpha(alpha: Int) {
        paint.alpha = alpha
    }

    override fun setColorFilter(colorFilter: ColorFilter?) {
        paint.colorFilter = colorFilter
    }

    override fun getOpacity(): Int = PixelFormat.OPAQUE
}

class MascotView(context: Context, var mood: String = "hello") : View(context) {
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG)

    init {
        fill.style = Paint.Style.FILL
        stroke.style = Paint.Style.STROKE
        stroke.strokeJoin = Paint.Join.ROUND
        stroke.strokeCap = Paint.Cap.ROUND
    }

    private val outline = Color.parseColor("#3A2A20")
    private val body = Color.parseColor("#F5AC76")
    private val belly = Color.parseColor("#FFE8C9")
    private val sprout = Color.parseColor("#7BB482")
    private val cheek = Color.parseColor("#F28B82")

    override fun onDraw(canvas: Canvas) {
        val scale = min(width, height) / 220f
        canvas.save()
        canvas.translate((width - 200f * scale) / 2f, (height - 200f * scale) / 2f)
        canvas.scale(scale, scale)

        if (mood == "wave" || mood == "hello") {
            val arm = Path().apply {
                moveTo(160f, 122f)
                cubicTo(178f, 112f, 186f, 92f, 186f, 72f)
            }
            canvas.drawPath(arm, strokePaint(outline, 20f))
            canvas.drawPath(arm, strokePaint(body, 10f))
            drawCircle(canvas, 186f, 66f, 15f, body, 6f)
        }
        if (mood == "cheer") {
            val left = Path().apply {
                moveTo(44f, 122f)
                cubicTo(26f, 110f, 16f, 88f, 16f, 68f)
            }
            val right = Path().apply {
                moveTo(156f, 122f)
                cubicTo(174f, 110f, 184f, 88f, 184f, 68f)
            }
            canvas.drawPath(left, strokePaint(outline, 20f))
            canvas.drawPath(left, strokePaint(body, 10f))
            canvas.drawPath(right, strokePaint(outline, 20f))
            canvas.drawPath(right, strokePaint(body, 10f))
            drawCircle(canvas, 16f, 62f, 15f, body, 6f)
            drawCircle(canvas, 184f, 62f, 15f, body, 6f)
        }
        drawOval(canvas, 66f, 178f, 22f, 12f, body, outline, 6f)
        drawOval(canvas, 134f, 178f, 22f, 12f, body, outline, 6f)
        val stem = Path().apply {
            moveTo(100f, 62f)
            lineTo(100f, 28f)
        }
        canvas.drawPath(stem, strokePaint(outline, 12f))
        canvas.drawPath(stem, strokePaint(sprout, 6f))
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
        drawPath(canvas, leftLeaf, sprout, outline, 6f)
        drawPath(canvas, rightLeaf, sprout, outline, 6f)
        val bodyPath = Path().apply {
            moveTo(100f, 48f)
            cubicTo(146f, 48f, 174f, 82f, 174f, 122f)
            cubicTo(174f, 162f, 142f, 184f, 100f, 184f)
            cubicTo(58f, 184f, 26f, 162f, 26f, 122f)
            cubicTo(26f, 82f, 54f, 48f, 100f, 48f)
            close()
        }
        drawPath(canvas, bodyPath, body, outline, 6f)
        drawOval(canvas, 100f, 138f, 52f, 34f, belly, null, 0f)
        drawOval(canvas, 54f, 126f, 11f, 7f, Color.argb(140, 242, 139, 130), null, 0f)
        drawOval(canvas, 146f, 126f, 11f, 7f, Color.argb(140, 242, 139, 130), null, 0f)

        when (mood) {
            "wave" -> {
                drawOval(canvas, 76f, 107f, 7f, 9.5f, outline, null, 0f)
                drawCircle(canvas, 73.5f, 103f, 2.6f, Color.WHITE, null, 0f)
                canvas.drawPath(Path().apply {
                    moveTo(114f, 108f)
                    quadTo(124f, 98f, 134f, 108f)
                }, strokePaint(outline, 6.5f))
                drawMouthOpen(canvas)
            }
            "cheer" -> {
                canvas.drawPath(Path().apply {
                    moveTo(64f, 110f)
                    quadTo(76f, 96f, 88f, 110f)
                }, strokePaint(outline, 6.5f))
                canvas.drawPath(Path().apply {
                    moveTo(112f, 110f)
                    quadTo(124f, 96f, 136f, 110f)
                }, strokePaint(outline, 6.5f))
                drawMouthOpen(canvas)
            }
            "sleep" -> {
                canvas.drawPath(Path().apply {
                    moveTo(64f, 108f)
                    quadTo(76f, 116f, 88f, 108f)
                }, strokePaint(outline, 6.5f))
                canvas.drawPath(Path().apply {
                    moveTo(112f, 108f)
                    quadTo(124f, 116f, 136f, 108f)
                }, strokePaint(outline, 6.5f))
                canvas.drawPath(Path().apply {
                    moveTo(94f, 135f)
                    quadTo(100f, 140f, 106f, 135f)
                }, strokePaint(outline, 6f))
            }
            else -> {
                drawOval(canvas, 76f, 107f, 7f, 9.5f, outline, null, 0f)
                drawCircle(canvas, 73.5f, 103f, 2.6f, Color.WHITE, null, 0f)
                drawOval(canvas, 124f, 107f, 7f, 9.5f, outline, null, 0f)
                drawCircle(canvas, 121.5f, 103f, 2.6f, Color.WHITE, null, 0f)
                canvas.drawPath(Path().apply {
                    moveTo(88f, 131f)
                    quadTo(100f, 141f, 112f, 131f)
                }, strokePaint(outline, 6f))
            }
        }
        if (mood == "cheer") {
            drawSparkle(canvas, 28f, 42f, 14f, TvColors.sun)
            drawSparkle(canvas, 174f, 38f, 10f, sprout)
            drawSparkle(canvas, 184f, 138f, 8f, cheek)
        }
        canvas.restore()
    }

    private fun drawMouthOpen(canvas: Canvas) {
        val mouth = Path().apply {
            moveTo(87f, 128f)
            quadTo(100f, 138f, 113f, 128f)
            quadTo(110f, 149f, 100f, 150f)
            quadTo(90f, 149f, 87f, 128f)
            close()
        }
        fill.color = Color.parseColor("#5C3A2A")
        canvas.drawPath(mouth, fill)
        canvas.drawPath(mouth, strokePaint(outline, 5f))
        fill.color = cheek
        canvas.drawOval(93f, 142f, 107f, 149f, fill)
    }

    private fun strokePaint(color: Int, width: Float): Paint = Paint(stroke).apply {
        this.color = color
        strokeWidth = width
    }

    private fun drawCircle(canvas: Canvas, cx: Float, cy: Float, r: Float, fillColor: Int, strokeW: Float?, sw: Float = 6f) {
        fill.color = fillColor
        if (strokeW != null) {
            stroke.color = outline
            stroke.strokeWidth = strokeW
            canvas.drawCircle(cx, cy, r, fill)
            canvas.drawCircle(cx, cy, r, stroke)
        } else {
            canvas.drawCircle(cx, cy, r, fill)
        }
    }

    private fun drawOval(
        canvas: Canvas,
        cx: Float,
        cy: Float,
        rx: Float,
        ry: Float,
        fillColor: Int,
        strokeColor: Int? = outline,
        strokeW: Float = 6f,
    ) {
        fill.color = fillColor
        canvas.drawOval(cx - rx, cy - ry, cx + rx, cy + ry, fill)
        if (strokeColor != null && strokeW > 0f) {
            stroke.color = strokeColor
            stroke.strokeWidth = strokeW
            canvas.drawOval(cx - rx, cy - ry, cx + rx, cy + ry, stroke)
        }
    }

    private fun drawPath(canvas: Canvas, path: Path, fillColor: Int, strokeColor: Int, strokeW: Float) {
        fill.color = fillColor
        canvas.drawPath(path, fill)
        stroke.color = strokeColor
        stroke.strokeWidth = strokeW
        canvas.drawPath(path, stroke)
    }

    private fun drawSparkle(canvas: Canvas, x: Float, y: Float, r: Float, color: Int) {
        val k = r * 0.28f
        val path = Path().apply {
            moveTo(x, y - r)
            lineTo(x + k, y - k)
            lineTo(x + r, y)
            lineTo(x + k, y + k)
            lineTo(x, y + r)
            lineTo(x - k, y + k)
            lineTo(x - r, y)
            lineTo(x - k, y - k)
            close()
        }
        fill.color = color
        canvas.drawPath(path, fill)
        stroke.color = outline
        stroke.strokeWidth = 3.5f
        canvas.drawPath(path, stroke)
    }
}
