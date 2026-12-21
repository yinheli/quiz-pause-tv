package com.quizpause.tv

import com.quizpause.tv.core.GUARD_STATUS_NOT_WATCHING
import com.quizpause.tv.core.GUARD_STATUS_SCREEN_OFF
import com.quizpause.tv.core.GUARD_STATUS_SCREENSAVER
import com.quizpause.tv.core.GUARD_STATUS_WATCHING
import com.quizpause.tv.core.resolveGuardStatus
import org.junit.Assert.assertEquals
import org.junit.Test

class GuardStatusTest {
    @Test
    fun mapsScreenAndAppStateToGuardStatus() {
        assertEquals(GUARD_STATUS_WATCHING, resolveGuardStatus(screenOn = true, dreaming = false, inManagedApp = true))
        assertEquals(GUARD_STATUS_NOT_WATCHING, resolveGuardStatus(screenOn = true, dreaming = false, inManagedApp = false))
        assertEquals(GUARD_STATUS_SCREEN_OFF, resolveGuardStatus(screenOn = false, dreaming = false, inManagedApp = true))
        assertEquals(GUARD_STATUS_SCREENSAVER, resolveGuardStatus(screenOn = true, dreaming = true, inManagedApp = true))
        assertEquals(GUARD_STATUS_SCREEN_OFF, resolveGuardStatus(screenOn = false, dreaming = true, inManagedApp = false))
    }
}
