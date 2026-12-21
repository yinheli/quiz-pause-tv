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
    val muted = Color.parseColor("#755C48")
    val accent = Color.parseColor("#E8653B")
    val accentDeep = Color.parseColor("#A64520")
    val accentSoft = Color.parseColor("#FFD5B0")
    val track = Color.parseColor("#FFE1C9")
    val card = Color.parseColor("#FFFBF2")
    val sun = Color.parseColor("#FFC857")
    val sky = Color.parseColor("#8FD3E8")
    val leaf = Color.parseColor("#6FA977")
    val green = Color.parseColor("#5C9468")
    val greenSoft = Color.parseColor("#DCF0D7")
    val warn = Color.parseColor("#A5661D")
    val warnSoft = Color.parseColor("#FFE7BA")
    val focus = Color.parseColor("#9D3E1F")
    val nightInk = Color.parseColor("#FFF3DA")
    val nightMuted = Color.parseColor("#D9C8C0")
    val nightSun = Color.parseColor("#FFE3A6")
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

class PillProgressView(context: Context) : View(context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)

    var progress: Int = 0
        set(value) {
            field = value.coerceIn(0, 100)
            invalidate()
        }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return
        val radius = h / 2f
        paint.color = TvColors.track
        canvas.drawRoundRect(0f, 0f, w, h, radius, radius, paint)
        if (progress <= 0) return
        val fillWidth = (w * progress / 100f).coerceAtLeast(h)
        paint.color = TvColors.accent
        canvas.drawRoundRect(0f, 0f, fillWidth, h, radius, radius, paint)
    }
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

