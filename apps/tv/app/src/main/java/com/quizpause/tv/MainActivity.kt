package com.quizpause.tv

import android.app.Activity
import android.os.Bundle
import android.view.Gravity
import android.widget.TextView

class MainActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val label = TextView(this).apply {
            text = getString(R.string.placeholder_message)
            gravity = Gravity.CENTER
        }
        setContentView(label)
    }
}
