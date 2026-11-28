package com.retroraja.wordnoid.ui

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.translate

/**
 * 1.5.93: the hint hand. A big white cartoon glove with a thick dark outline and a glowing ring that pulses
 * at the fingertip; it bounces. The fingertip is at the top, about 30% from the left, like the 👆 emoji it replaces.
 * Give it a square-ish size (width : height = 6 : 7).
 */
@Composable
fun GlowHand(modifier: Modifier = Modifier) {
    val anim = rememberInfiniteTransition(label = "glowhand")
    val t by anim.animateFloat(0f, 1f, infiniteRepeatable(tween(550), RepeatMode.Reverse), label = "tap")
    val ring by anim.animateFloat(0f, 1f, infiniteRepeatable(tween(1100)), label = "ring")
    Canvas(modifier) {
        val s = size.width / 60f
        val bounce = t * 6f * s
        // Pulsing ring at the fingertip.
        val tip = Offset(17.5f * s, 5f * s)
        drawCircle(Color.White.copy(alpha = 0.9f * (1f - ring)), radius = (6f + 14f * ring) * s, center = tip, style = Stroke(3f * s))
        drawCircle(Color(0x66FFFFFF), radius = 7f * s, center = tip)
        translate(top = bounce) {
            val p = Path().apply {
                moveTo(14f * s, 6f * s)
                cubicTo(14f * s, 2f * s, 21f * s, 2f * s, 21f * s, 6f * s)
                lineTo(21f * s, 28f * s); lineTo(23f * s, 27f * s)
                cubicTo(23f * s, 23f * s, 30f * s, 23f * s, 30f * s, 27f * s)
                lineTo(30f * s, 29f * s)
                cubicTo(30f * s, 25f * s, 37f * s, 25f * s, 37f * s, 29f * s)
                lineTo(37f * s, 31f * s)
                cubicTo(37f * s, 27f * s, 44f * s, 27f * s, 44f * s, 31f * s)
                lineTo(44f * s, 47f * s)
                cubicTo(44f * s, 57f * s, 38f * s, 65f * s, 28f * s, 65f * s)
                lineTo(24f * s, 65f * s)
                cubicTo(18f * s, 65f * s, 14f * s, 62f * s, 11f * s, 57f * s)
                lineTo(3f * s, 42f * s)
                cubicTo(1f * s, 39f * s, 5f * s, 35f * s, 9f * s, 38f * s)
                lineTo(14f * s, 43f * s)
                close()
            }
            drawPath(p, Color.White)
            drawPath(p, Color(0xFF1B2140), style = Stroke(3.5f * s, join = StrokeJoin.Round))
        }
    }
}
