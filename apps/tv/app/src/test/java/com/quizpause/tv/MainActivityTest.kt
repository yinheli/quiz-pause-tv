package com.quizpause.tv

import org.junit.Assert.assertNotNull
import org.junit.Test

class MainActivityTest {
    @Test
    fun activityClassIsPresent() {
        assertNotNull(Class.forName("com.quizpause.tv.MainActivity"))
    }
}
