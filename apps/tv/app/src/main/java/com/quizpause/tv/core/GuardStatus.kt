package com.quizpause.tv.core

const val GUARD_STATUS_WATCHING = "watching"
const val GUARD_STATUS_NOT_WATCHING = "not_watching"
const val GUARD_STATUS_SCREEN_OFF = "screen_off"
const val GUARD_STATUS_SCREENSAVER = "screensaver"

fun resolveGuardStatus(screenOn: Boolean, dreaming: Boolean, inManagedApp: Boolean): String = when {
    !screenOn -> GUARD_STATUS_SCREEN_OFF
    dreaming -> GUARD_STATUS_SCREENSAVER
    inManagedApp -> GUARD_STATUS_WATCHING
    else -> GUARD_STATUS_NOT_WATCHING
}
