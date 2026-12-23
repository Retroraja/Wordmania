package com.retroraja.wordnoid.ui

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos

/**
 * Lite mode (1.6): smoother play on slow phones (seen lagging on Redmi 12 and Oppo).
 * Flat board tiles (no 3D sides, shadows or moving shine), half the particles, lighter 3D effects.
 *
 * It turns on by itself on phones with little memory or few cores, and also when the game measures
 * a low frame rate during a level (remembered for next time). Settings has a switch:
 * Auto (default), On or Off.
 */
object Lite {
    const val AUTO = 0
    const val ON = 1
    const val OFF = 2

    /** True when lite drawing is used right now. */
    var on by mutableStateOf(false)
        private set

    /** The Settings choice: [AUTO], [ON] or [OFF]. */
    var mode by mutableStateOf(AUTO)
        private set

    private var slowSpecs = false
    private var measuredSlow = false
    private var prefs: android.content.SharedPreferences? = null

    fun init(ctx: Context) {
        if (prefs != null) return
        val p = runCatching { ctx.getSharedPreferences("lite", Context.MODE_PRIVATE) }.getOrNull() ?: return
        prefs = p
        mode = p.getInt("mode", AUTO).coerceIn(AUTO, OFF)
        measuredSlow = p.getBoolean("measured_slow", false)
        slowSpecs = runCatching { Fx.isSlowPhone(ctx) }.getOrDefault(false)
        update()
    }

    fun choose(m: Int) {
        mode = m.coerceIn(AUTO, OFF)
        prefs?.edit()?.putInt("mode", mode)?.apply()
        update()
    }

    /** Auto mode: the level ran slowly (under about 45 frames a second), so lite drawing turns on and stays on. */
    fun reportSlow() {
        if (measuredSlow) return
        measuredSlow = true
        prefs?.edit()?.putBoolean("measured_slow", true)?.apply()
        update()
    }

    private fun update() {
        on = when (mode) {
            ON -> true
            OFF -> false
            else -> slowSpecs || measuredSlow
        }
    }
}

/**
 * Watches the frame rate for a few seconds while a level is on screen (Auto mode only).
 * If frames are slow most of the time, it switches lite drawing on.
 */
@Composable
fun LiteFrameWatch() {
    LaunchedEffect(Unit) {
        if (Lite.mode != Lite.AUTO || Lite.on) return@LaunchedEffect
        // Let the level start animations settle first.
        kotlinx.coroutines.delay(2500)
        var last = 0L
        var frames = 0
        var slow = 0
        val start = System.nanoTime()
        while (System.nanoTime() - start < 6_000_000_000L) {
            val now = withFrameNanos { it }
            if (last != 0L) {
                frames++
                // Over 24 ms between frames = under ~42 frames a second.
                if (now - last > 24_000_000L) slow++
            }
            last = now
        }
        // Compose only asks for frames while something moves, so few frames tell nothing: decide on enough samples.
        if (frames >= 60 && slow * 2 > frames) Lite.reportSlow()
    }
}
