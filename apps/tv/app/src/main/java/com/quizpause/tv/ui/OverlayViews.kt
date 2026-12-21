package com.quizpause.tv.ui
import com.quizpause.tv.R

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import com.quizpause.tv.core.AnswerCorrectCopy
import com.quizpause.tv.core.QuizCopy
import com.quizpause.tv.core.LockCopy
import com.quizpause.tv.core.RestCopy
import com.quizpause.tv.core.QuizQuestion

data class QuizOverlayActions(
    val onOption: (Int) -> Unit,
    val onListen: () -> Unit,
    val onRest: () -> Unit,
    val onRestContinue: () -> Unit,
    val onRestConfirm: () -> Unit,
    val onWrongNext: () -> Unit,
)

object OverlayViews {
    fun scrim(context: Context, dark: Boolean = true): FrameLayout = FrameLayout(context).apply {
        setBackgroundColor(if (dark) Color.parseColor("#B828180E") else Color.parseColor("#6B140E0A"))
    }

    private fun visualView(context: Context, question: QuizQuestion): View? {
        val visual = question.visual ?: return null
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setPadding(0, UiKit.dp(context, 4f), 0, UiKit.dp(context, 10f))
        }
        if (visual.type == "groups" && visual.groups != null) {
            visual.groups.forEachIndexed { index, count ->
                if (index > 0) {
                    row.addView(UiKit.text(context, "+", 32f, TvColors.muted, 900).apply {
                        setPadding(UiKit.dp(context, 8f), 0, UiKit.dp(context, 8f), 0)
                    })
                }
                val group = LinearLayout(context).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                }
                repeat(count) {
                    val icon = UiKit.questionIconRes(visual.icon)
                    if (icon != 0) {
                        group.addView(ImageViewCompat.make(context, icon, 56f, 8f))
                    }
                }
                row.addView(group)
            }
        } else {
            val count = visual.count ?: 0
            repeat(count) {
                val icon = UiKit.questionIconRes(visual.icon)
                if (icon != 0) {
                    row.addView(ImageViewCompat.make(context, icon, 64f, 8f))
                }
            }
        }
        return row
    }

    private object ImageViewCompat {
        fun make(context: Context, resId: Int, sizeDp: Float, marginDp: Float): View =
            UiKit.iconView(context, resId, sizeDp).apply {
                layoutParams = LinearLayout.LayoutParams(UiKit.dp(context, sizeDp), UiKit.dp(context, sizeDp)).apply {
                    marginStart = UiKit.dp(context, marginDp)
                    marginEnd = UiKit.dp(context, marginDp)
                }
            }
    }


    fun loadingCard(context: Context): View {
        val root = FrameLayout(context).apply { setBackgroundColor(Color.parseColor("#B828180E")) }
        val center = FrameLayout(context).apply {
            setPadding(UiKit.dp(context, 56f), UiKit.dp(context, 48f), UiKit.dp(context, 56f), UiKit.dp(context, 40f))
        }
        root.addView(center, FrameLayout.LayoutParams(-1, -1))
        val card = UiKit.cardLayout(context, TvColors.card, 34f, 4f, 36f, 8f)
        center.addView(card, FrameLayout.LayoutParams(UiKit.dp(context, 720f), -2, Gravity.CENTER))
        card.addView(MascotView(context, "wave"), LinearLayout.LayoutParams(UiKit.dp(context, 100f), UiKit.dp(context, 100f)).apply {
            gravity = Gravity.CENTER_HORIZONTAL
        })
        card.addView(UiKit.text(context, QuizCopy.gateKicker, 26f, TvColors.accentDeep, 800, Gravity.CENTER).apply {
            setPadding(0, UiKit.dp(context, 12f), 0, UiKit.dp(context, 6f))
        })
        card.addView(UiKit.text(context, "正在准备题目…", 22f, TvColors.muted, 700, Gravity.CENTER))
        return root
    }

    fun questionCard(
        context: Context,
        question: QuizQuestion,
        multiTap: (Int) -> Unit,
        listen: () -> Unit,
        rest: () -> Unit,
        focusFirst: (View) -> Unit,
    ): View {
        val root = FrameLayout(context).apply {
            setBackgroundColor(Color.parseColor("#B828180E"))
        }
        val scroll = ScrollView(context).apply {
            isFillViewport = true
            overScrollMode = View.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = false
        }
        root.addView(scroll, FrameLayout.LayoutParams(-1, -1))
        val center = FrameLayout(context).apply {
            setPadding(UiKit.dp(context, 48f), UiKit.dp(context, 36f), UiKit.dp(context, 48f), UiKit.dp(context, 28f))
        }
        scroll.addView(center, FrameLayout.LayoutParams(-1, -2, Gravity.CENTER))
        val card = UiKit.cardLayout(context, TvColors.card, 34f, 4f, 28f, 8f)
        val cardWidth = (context.resources.displayMetrics.widthPixels - UiKit.dp(context, 140f))
            .coerceAtMost(UiKit.dp(context, 900f))
        center.addView(card, FrameLayout.LayoutParams(cardWidth, -2, Gravity.CENTER))

        val mascot = MascotView(context, "wave").apply {
            layoutParams = LinearLayout.LayoutParams(UiKit.dp(context, 88f), UiKit.dp(context, 88f)).apply {
                gravity = Gravity.END
            }
        }
        val headerRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val kickerWrap = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
        }
        kickerWrap.addView(UiKit.iconView(context, R.drawable.ic_ui_leaf, 24f))
        kickerWrap.addView(UiKit.text(context, QuizCopy.gateKicker, 21f, TvColors.accentDeep, 800).apply {
            setPadding(UiKit.dp(context, 8f), 0, 0, 0)
        })
        headerRow.addView(kickerWrap)
        if (question.level == "easy") {
            headerRow.addView(UiKit.chip(context, QuizCopy.easyTag, 18f, TvColors.sun, TvColors.ink))
            headerRow.addView(UiKit.space(context, 8f))
        }
        headerRow.addView(mascot)
        card.addView(headerRow, LinearLayout.LayoutParams(-1, -2))

        card.addView(UiKit.text(context, question.prompt, 34f, TvColors.ink, 900, lineSpacingMultiplier = 1.22f).apply {
            setPadding(0, UiKit.dp(context, 4f), 0, UiKit.dp(context, 6f))
        })
        visualView(context, question)?.let { card.addView(it) }

        val optionsContainer = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(context, 10f) }
        }
        val iconStyle = question.optionStyle == "icons"
        val numericStyle = question.optionStyle == "numeric"
        var firstFocus: View? = null
        fun buildOption(index: Int): View {
            val option = question.options[index]
            val vertical = iconStyle || option.icon != null
            val content = LinearLayout(context).apply {
                orientation = if (vertical) LinearLayout.VERTICAL else LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER
                setPadding(UiKit.dp(context, 10f), UiKit.dp(context, 8f), UiKit.dp(context, 10f), UiKit.dp(context, 8f))
            }
            val iconRes = UiKit.questionIconRes(option.icon)
            if (iconRes != 0) {
                val iconSize = if (iconStyle) 72f else 48f
                val icon = UiKit.iconView(context, iconRes, iconSize)
                content.addView(icon, LinearLayout.LayoutParams(UiKit.dp(context, iconSize), UiKit.dp(context, iconSize)).apply {
                    bottomMargin = if (vertical) UiKit.dp(context, 4f) else 0
                    marginEnd = if (vertical) 0 else UiKit.dp(context, 8f)
                })
            }
            val labelSize = when {
                numericStyle -> 40f
                iconStyle -> 20f
                else -> 25f
            }
            val label = UiKit.text(context, option.label, labelSize, TvColors.ink, 800, Gravity.CENTER, 1.15f)
            label.isSingleLine = false
            content.addView(label, LinearLayout.LayoutParams(-1, -2))
            val minHeight = if (iconStyle) 138f else if (question.options.size == 4) 68f else 78f
            val bg = UiKit.selector(
                context,
                TvColors.optionBg,
                TvColors.focusFill,
                TvColors.ink,
                TvColors.focus,
                radiusDp = 22f,
                strokeDp = 3f,
                focusedStrokeDp = 5f,
            )
            content.background = bg
            UiKit.applyFocusEffect(context, content)
            content.isClickable = true
            content.setOnClickListener { multiTap(index) }
            content.tag = minHeight.toInt()
            if (index == 0) firstFocus = content
            return content
        }
        if (question.options.size == 4) {
            val rows = listOf(0..1, 2..3)
            rows.forEachIndexed { rowIndex, range ->
                val row = LinearLayout(context).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER
                    layoutParams = LinearLayout.LayoutParams(-1, -2).apply {
                        topMargin = if (rowIndex == 0) 0 else UiKit.dp(context, 10f)
                    }
                }
                range.forEachIndexed { position, index ->
                    val view = buildOption(index)
                    val minHeight = (view.tag as Int)
                    val params = LinearLayout.LayoutParams(0, UiKit.dp(context, minHeight.toFloat()), 1f).apply {
                        marginStart = if (position == 0) 0 else UiKit.dp(context, 6f)
                        marginEnd = if (position == 1) 0 else UiKit.dp(context, 6f)
                    }
                    row.addView(view, params)
                }
                optionsContainer.addView(row)
            }
        } else {
            val row = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER
            }
            question.options.forEachIndexed { index, _ ->
                val view = buildOption(index)
                val minHeight = (view.tag as Int)
                val params = LinearLayout.LayoutParams(0, UiKit.dp(context, minHeight.toFloat()), 1f).apply {
                    marginStart = if (index == 0) 0 else UiKit.dp(context, 6f)
                    marginEnd = if (index == question.options.lastIndex) 0 else UiKit.dp(context, 6f)
                }
                row.addView(view, params)
            }
            optionsContainer.addView(row)
        }
        card.addView(optionsContainer)

        val actions = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(context, 12f) }
        }
        val hasAudio = question.tier != "9-10" && question.audio != null
        if (hasAudio) {
            val listenButton = UiKit.button(
                context,
                if (question.tier == "3-5") QuizCopy.listenAgain else QuizCopy.listenPrompt,
                20f,
                primary = false,
                compact = true,
            ).apply {
                setCompoundDrawablesWithIntrinsicBounds(R.drawable.ic_ui_speaker, 0, 0, 0)
                compoundDrawablePadding = UiKit.dp(context, 6f)
                setOnClickListener { listen() }
            }
            actions.addView(listenButton)
            actions.addView(UiKit.space(context, 10f))
        }
        actions.addView(View(context), LinearLayout.LayoutParams(0, 1, 1f))
        val restButton = UiKit.button(context, QuizCopy.restButton, 20f, primary = false, compact = true).apply {
            setOnClickListener { rest() }
        }
        actions.addView(restButton)
        card.addView(actions)

        if (question.tier == "3-5" && question.audio != null) {
            val hintRow = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(0, UiKit.dp(context, 10f), 0, 0)
            }
            hintRow.addView(UiKit.iconView(context, R.drawable.ic_ui_speaker, 18f, TvColors.accentDeep))
            hintRow.addView(UiKit.text(context, QuizCopy.voiceHint35, 17f, TvColors.muted, 600).apply {
                setPadding(UiKit.dp(context, 6f), 0, 0, 0)
            })
            card.addView(hintRow)
        }

        focusFirst(firstFocus ?: restButton)
        return root
    }

    fun wrongFeedbackCard(
        context: Context,
        question: QuizQuestion,
        wrongStreak: Int,
        onNext: () -> Unit,
        focusNext: (View) -> Unit,
    ): View {
        val root = FrameLayout(context).apply { setBackgroundColor(Color.parseColor("#B828180E")) }
        val scroll = ScrollView(context).apply {
            isFillViewport = true
            overScrollMode = View.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = false
        }
        root.addView(scroll, FrameLayout.LayoutParams(-1, -1))
        val center = FrameLayout(context).apply {
            setPadding(UiKit.dp(context, 56f), UiKit.dp(context, 48f), UiKit.dp(context, 56f), UiKit.dp(context, 32f))
        }
        scroll.addView(center, FrameLayout.LayoutParams(-1, -2, Gravity.CENTER))
        val card = UiKit.cardLayout(context, TvColors.card, 34f, 4f, 34f, 8f)
        center.addView(card, FrameLayout.LayoutParams(UiKit.dp(context, 820f), -2, Gravity.CENTER))

        val mascot = MascotView(context, "calm").apply {
            layoutParams = LinearLayout.LayoutParams(UiKit.dp(context, 86f), UiKit.dp(context, 86f)).apply {
                gravity = Gravity.END
            }
        }
        val header = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val kicker = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, -2, 1f)
        }
        kicker.addView(UiKit.iconView(context, R.drawable.ic_ui_leaf, 24f))
        kicker.addView(UiKit.text(context, QuizCopy.wrongKicker, 22f, TvColors.accentDeep, 800).apply {
            setPadding(UiKit.dp(context, 8f), 0, 0, 0)
        })
        header.addView(kicker)
        header.addView(mascot)
        card.addView(header)

        val answerBox = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            background = UiKit.sticker(context, TvColors.greenSoft, TvColors.ink, 3f, 22f, TvColors.lineSoft, 4f)
            setPadding(UiKit.dp(context, 22f), UiKit.dp(context, 16f), UiKit.dp(context, 22f), UiKit.dp(context, 18f))
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(context, 10f) }
        }
        val correct = question.options.getOrNull(question.correctIndex)
        answerBox.addView(UiKit.text(context, QuizCopy.correctAnswerLabel, 20f, TvColors.green, 800))
        val valueRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, UiKit.dp(context, 8f), 0, 0)
        }
        val correctIcon = UiKit.questionIconRes(correct?.icon)
        if (correctIcon != 0) {
            valueRow.addView(UiKit.iconView(context, correctIcon, 58f).apply {
                layoutParams = LinearLayout.LayoutParams(UiKit.dp(context, 58f), UiKit.dp(context, 58f)).apply {
                    marginEnd = UiKit.dp(context, 12f)
                }
            })
        }
        valueRow.addView(UiKit.text(context, correct?.label ?: "", 34f, TvColors.ink, 900, lineSpacingMultiplier = 1.15f))
        answerBox.addView(valueRow)
        card.addView(answerBox)

        card.addView(UiKit.text(context, question.explain, 24f, TvColors.muted, 600, lineSpacingMultiplier = 1.45f).apply {
            setPadding(0, UiKit.dp(context, 16f), 0, 0)
        })
        if (wrongStreak >= 2) {
            val note = LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                background = UiKit.sticker(context, TvColors.sun, TvColors.ink, 2f, 999f, TvColors.lineSoft, 3f)
                setPadding(UiKit.dp(context, 14f), UiKit.dp(context, 8f), UiKit.dp(context, 16f), UiKit.dp(context, 12f))
                layoutParams = LinearLayout.LayoutParams(-2, -2).apply { topMargin = UiKit.dp(context, 14f) }
            }
            note.addView(UiKit.iconView(context, R.drawable.ic_ui_leaf, 18f))
            note.addView(UiKit.text(context, QuizCopy.wrongEasyNote, 19f, TvColors.ink, 800).apply {
                setPadding(UiKit.dp(context, 6f), 0, 0, 0)
            })
            card.addView(note)
        }

        val actions = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(context, 18f) }
        }
        val nextButton = UiKit.button(context, QuizCopy.changeQuestion, 23f, primary = true).apply {
            setOnClickListener { onNext() }
        }
        actions.addView(nextButton)
        actions.addView(UiKit.text(context, QuizCopy.wrongAutoHint, 18f, TvColors.muted, 600).apply {
            setPadding(UiKit.dp(context, 16f), 0, 0, 0)
        })
        card.addView(actions)
        focusNext(nextButton)
        return root
    }

    fun correctFeedbackCard(
        context: Context,
        copy: AnswerCorrectCopy,
        hardCap: Int,
        remainingMinutes: Double,
        autoHint: Boolean,
    ): View {
        val root = FrameLayout(context).apply { setBackgroundColor(Color.parseColor("#6B140E0A")) }
        val center = FrameLayout(context).apply {
            setPadding(UiKit.dp(context, 60f), UiKit.dp(context, 48f), UiKit.dp(context, 60f), UiKit.dp(context, 40f))
        }
        root.addView(center, FrameLayout.LayoutParams(-1, -1))
        val card = UiKit.cardLayout(context, TvColors.card, 38f, 4f, 38f, 8f)
        center.addView(card, FrameLayout.LayoutParams(UiKit.dp(context, 720f), -2, Gravity.CENTER))
        val mascot = MascotView(context, "cheer").apply {
            layoutParams = LinearLayout.LayoutParams(UiKit.dp(context, 100f), UiKit.dp(context, 100f)).apply {
                gravity = Gravity.CENTER_HORIZONTAL
            }
        }
        card.addView(mascot)
        card.addView(UiKit.text(context, copy.kicker, 23f, TvColors.green, 800, Gravity.CENTER).apply {
            setPadding(0, UiKit.dp(context, 4f), 0, UiKit.dp(context, 4f))
        })
        card.addView(UiKit.text(context, copy.title, 42f, TvColors.ink, 900, Gravity.CENTER, 1.2f).apply {
            setPadding(0, UiKit.dp(context, 4f), 0, UiKit.dp(context, 6f))
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
        })
        card.addView(UiKit.text(context, copy.subtitle, 22f, TvColors.muted, 700, Gravity.CENTER).apply {
            setPadding(0, 0, 0, UiKit.dp(context, 10f))
        })
        card.addView(UiKit.text(context, QuizCopy.continueHint, 18f, TvColors.muted, 600, Gravity.CENTER).apply {
            alpha = if (autoHint) 0.72f else 1f
        })
        return root
    }

    fun restConfirmCard(
        context: Context,
        onContinue: () -> Unit,
        onRest: () -> Unit,
        focusFirst: (View) -> Unit,
    ): View {
        val root = FrameLayout(context).apply { setBackgroundColor(Color.parseColor("#B828180E")) }
        val center = FrameLayout(context).apply {
            setPadding(UiKit.dp(context, 60f), UiKit.dp(context, 44f), UiKit.dp(context, 60f), UiKit.dp(context, 36f))
        }
        root.addView(center, FrameLayout.LayoutParams(-1, -1))
        val card = UiKit.cardLayout(context, TvColors.card, 34f, 4f, 36f, 8f)
        center.addView(card, FrameLayout.LayoutParams(UiKit.dp(context, 760f), -2, Gravity.CENTER))
        val mascot = MascotView(context, "sleep").apply {
            layoutParams = LinearLayout.LayoutParams(UiKit.dp(context, 96f), UiKit.dp(context, 96f))
        }
        card.addView(mascot)
        val kicker = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, UiKit.dp(context, 4f), 0, 0)
        }
        kicker.addView(UiKit.iconView(context, R.drawable.ic_ui_moonline, 22f))
        kicker.addView(UiKit.text(context, QuizCopy.restConfirmKicker, 21f, TvColors.accentDeep, 800).apply {
            setPadding(UiKit.dp(context, 8f), 0, 0, 0)
        })
        card.addView(kicker)
        card.addView(UiKit.text(context, QuizCopy.restConfirmTitle, 40f, TvColors.ink, 900, lineSpacingMultiplier = 1.2f).apply {
            setPadding(0, UiKit.dp(context, 10f), 0, UiKit.dp(context, 12f))
        })
        card.addView(UiKit.text(context, QuizCopy.restConfirmBody.replace("。", "。\n").trimEnd(), 24f, TvColors.muted, 600, lineSpacingMultiplier = 1.55f))
        val actions = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = UiKit.dp(context, 24f) }
        }
        val continueButton = UiKit.button(context, QuizCopy.restConfirmContinue, 24f, primary = true).apply {
            setOnClickListener { onContinue() }
        }
        val restButton = UiKit.button(context, QuizCopy.restConfirmRest, 23f, primary = false).apply {
            setOnClickListener { onRest() }
        }
        actions.addView(continueButton)
        actions.addView(UiKit.space(context, 14f))
        actions.addView(restButton)
        card.addView(actions)
        focusFirst(continueButton)
        return root
    }

    fun restCountdownView(
        context: Context,
        copy: RestCopy,
        countdownView: TextView,
    ): View {
        val root = FrameLayout(context).apply {
            background = UiKit.backgroundNight(context)
            setOnKeyListener { _, _, _ -> true }
        }
        val center = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(UiKit.dp(context, 80f), UiKit.dp(context, 40f), UiKit.dp(context, 80f), UiKit.dp(context, 40f))
        }
        root.addView(center, FrameLayout.LayoutParams(-1, -1))
        center.addView(MascotView(context, "sleep"), LinearLayout.LayoutParams(UiKit.dp(context, 150f), UiKit.dp(context, 150f)))
        center.addView(UiKit.text(context, copy.title, 48f, TvColors.nightInk, 900, Gravity.CENTER).apply {
            setPadding(0, UiKit.dp(context, 12f), 0, UiKit.dp(context, 10f))
        })
        center.addView(UiKit.text(context, copy.watchedLabel, 26f, TvColors.nightMuted, 600, Gravity.CENTER))
        countdownView.text = copy.countdown
        countdownView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 112f)
        countdownView.setTextColor(TvColors.nightSun)
        countdownView.typeface = UiKit.typeface(900)
        countdownView.gravity = Gravity.CENTER
        countdownView.includeFontPadding = false
        countdownView.setPadding(0, UiKit.dp(context, 8f), 0, UiKit.dp(context, 8f))
        center.addView(countdownView)
        center.addView(UiKit.text(context, copy.hint, 23f, TvColors.nightMuted, 600, Gravity.CENTER))
        return root
    }

    fun lockView(context: Context, copy: LockCopy): View {
        val root = FrameLayout(context).apply {
            background = UiKit.backgroundNight(context)
        }
        val content = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(UiKit.dp(context, 100f), UiKit.dp(context, 36f), UiKit.dp(context, 100f), UiKit.dp(context, 36f))
        }
        root.addView(content, FrameLayout.LayoutParams(-1, -1))
        val art = FrameLayout(context).apply {
            layoutParams = LinearLayout.LayoutParams(UiKit.dp(context, 300f), UiKit.dp(context, 160f))
        }
        val moon = UiKit.iconView(context, R.drawable.ic_ui_moon, 76f).apply {
            layoutParams = FrameLayout.LayoutParams(UiKit.dp(context, 76f), UiKit.dp(context, 76f)).apply {
                gravity = Gravity.END or Gravity.TOP
                topMargin = UiKit.dp(context, 4f)
                marginEnd = UiKit.dp(context, 40f)
            }
        }
        art.addView(moon)
        art.addView(MascotView(context, "sleep"), FrameLayout.LayoutParams(UiKit.dp(context, 130f), UiKit.dp(context, 130f)).apply {
            gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
        })
        content.addView(art)
        if (copy.tag != null) {
            content.addView(UiKit.chip(context, copy.tag, 20f, Color.argb(38, 255, 224, 170), Color.parseColor("#FFE0A8"), Color.parseColor("#FFE0A8")).apply {
                setPadding(UiKit.dp(context, 18f), UiKit.dp(context, 8f), UiKit.dp(context, 18f), UiKit.dp(context, 11f))
                layoutParams = LinearLayout.LayoutParams(-2, -2).apply { bottomMargin = UiKit.dp(context, 16f) }
            })
        }
        content.addView(UiKit.text(context, copy.title, 52f, TvColors.nightInk, 900, Gravity.CENTER, 1.25f).apply {
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
            setPadding(0, UiKit.dp(context, 6f), 0, UiKit.dp(context, 16f))
        })
        content.addView(UiKit.text(context, copy.detail, 24f, TvColors.nightMuted, 600, Gravity.CENTER, 1.5f))
        return root
    }

    fun bypassBadge(context: Context, text: String): View {
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = UiKit.sticker(context, TvColors.card, TvColors.ink, 3f, 999f, TvColors.lineSoft, 4f)
            setPadding(UiKit.dp(context, 14f), UiKit.dp(context, 9f), UiKit.dp(context, 18f), UiKit.dp(context, 13f))
        }
        row.addView(UiKit.iconView(context, R.drawable.ic_ui_unlock, 22f))
        row.addView(UiKit.text(context, text, 19f, TvColors.ink, 800).apply {
            setPadding(UiKit.dp(context, 8f), 0, 0, 0)
        })
        return row
    }
}
