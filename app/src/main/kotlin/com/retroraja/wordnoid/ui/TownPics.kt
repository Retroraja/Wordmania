package com.retroraja.wordnoid.ui

import android.content.Context
import android.graphics.BitmapFactory
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.retroraja.wordnoid.audio.SoundFx
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.random.Random

/**
 * Select + Match update (lag fix): the town is pictures, not live 3D.
 * assets/town/<world>/: base.webp (every spot broken) + s<spot>.webp (that spot fixed, cut out) + town.json (where each goes).
 * The pictures were made from the 3D street, so it looks the same. Building is 2D: the view slides and zooms to the spot,
 * Tiko hops over, bricks fly, the building rises from the bottom, then pops with dust and stars.
 */
object TownPics {
    class Spot(val k: Int, val image: ImageBitmap?, val x: Float, val y: Float, val w: Float, val h: Float, val cx: Float, val cy: Float, val bw: Float, val bh: Float)
    class Pics(val aspect: Float, val base: ImageBitmap, val spots: List<Spot>)

    private val cache = HashMap<Int, Pics?>()

    fun cached(world: Int): Pics? = cache[world]

    suspend fun load(ctx: Context, world: Int): Pics? {
        if (cache.containsKey(world)) return cache[world]
        val p = withContext(Dispatchers.IO) {
            try {
                fun img(name: String) = ctx.assets.open("town/$world/$name").use { BitmapFactory.decodeStream(it) }?.asImageBitmap()
                val j = org.json.JSONObject(ctx.assets.open("town/$world/town.json").bufferedReader().use { it.readText() })
                val arr = j.getJSONArray("spots")
                val spots = (0 until arr.length()).map { i ->
                    val o = arr.getJSONObject(i)
                    Spot(
                        o.getInt("k"), if (o.has("f")) img(o.getString("f")) else null,
                        o.optDouble("x", 0.0).toFloat(), o.optDouble("y", 0.0).toFloat(), o.optDouble("w", 0.0).toFloat(), o.optDouble("h", 0.0).toFloat(),
                        o.getDouble("cx").toFloat(), o.getDouble("cy").toFloat(), o.getDouble("bw").toFloat(), o.getDouble("bh").toFloat(),
                    )
                }
                Pics(j.getDouble("aspect").toFloat(), img(j.getString("base"))!!, spots)
            } catch (e: Exception) { null }
        }
        cache[world] = p
        return p
    }
}

/** What the town view shows right now: the camera (picture point [u],[v] at the screen centre, [zoom]), Tiko and the build. */
class TownStage {
    val u = Animatable(-1f)
    val v = Animatable(0.5f)
    val zoom = Animatable(1f)
    val tikoX = Animatable(0.1f)
    val tikoY = Animatable(0.62f)
    val tikoHop = Animatable(0f)
    var building by mutableStateOf<Int?>(null)
    val reveal = Animatable(0f)
    val ghost = Animatable(0f)
    val pop = Animatable(0f)
    /** 1.5 livelier build: screen shake, wooden scaffold, white flash when the lights come on, big cheering jumps. */
    val shake = Animatable(0f)
    val scaffold = Animatable(0f)
    val flash = Animatable(0f)
    var bigHop by mutableStateOf(false)
    /** Painting a built spot: grey, then colour sweeps up from the bottom ([paint] 0..1). */
    var painting by mutableStateOf(false)
    val paint = Animatable(0f)
    /** The one brick in the air (picture fractions), or null. */
    var brick by mutableStateOf<Offset?>(null)
    var say by mutableStateOf<String?>(null)
    var banner by mutableStateOf<String?>(null)
    val parts = mutableStateListOf<Part>()
    var clock by mutableStateOf(0L)

    class Part(val x: Float, val y: Float, val vx: Float, val vy: Float, val born: Long, val life: Long, val kind: Int, val color: Color, val size: Float)

    /** [kind] 0 = dust puff, 1 = star, 2 = confetti, 3 = brick, 4 = rubble chunk, 5 = coin. Positions are picture fractions. */
    fun burst(x: Float, y: Float, n: Int, kind: Int, spread: Float = 0.04f) {
        clock = System.nanoTime() / 1_000_000 // same clock as frames, so new bits never start "old"
        val cols = listOf(Color(0xFFFFE27A), Color(0xFFFF7EB6), Color(0xFF7FE3FF), Color(0xFF8CF08C), Color.White)
        repeat(n) {
            val a = Random.nextFloat() * 6.283f
            val sp = spread * (0.4f + Random.nextFloat())
            parts += Part(
                x, y, cos(a) * sp, sin(a) * sp - (if (kind == 0) 0.01f else 0.03f), clock,
                if (kind == 2) 1600L else if (kind == 5) 1100L else 700L + Random.nextLong(300), kind,
                when (kind) { 0 -> Color(0xEEFFF7FB); 4 -> listOf(Color(0xFF8F8A9C), Color(0xFFA9A3B6), Color(0xFFB0855D))[it % 3]; 5 -> Color(0xFFFFC93C); else -> cols[it % cols.size] },
                when (kind) { 0 -> 0.018f + Random.nextFloat() * 0.015f; 4 -> 0.009f + Random.nextFloat() * 0.008f; 5 -> 0.014f; else -> 0.008f },
            )
        }
    }
}

@Composable
fun rememberTownStage(): TownStage = remember { TownStage() }

/** The street picture with the fixed spots on top. Swipe left and right to look along the street. */
@Composable
fun TownPicture(world: Int, fixed: Set<Int>, stage: TownStage, grey: Boolean, unpainted: Set<Int> = emptySet(), modifier: Modifier = Modifier) {
    val ctx = LocalContext.current
    var pics by remember(world) { mutableStateOf(TownPics.cached(world)) }
    LaunchedEffect(world) { if (pics == null) pics = TownPics.load(ctx, world) }
    // Particles only tick while there are some (no frame loop when the town is still).
    LaunchedEffect(stage) {
        while (true) {
            if (stage.parts.isEmpty()) androidx.compose.runtime.snapshotFlow { stage.parts.size }.first { it > 0 }
            withFrameNanos { stage.clock = it / 1_000_000 }
            stage.parts.removeAll { stage.clock - it.born > it.life }
        }
    }
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val p = pics ?: run { Box(modifier.background(Color(0xFF1D1433))); return }
    BoxWithConstraints(modifier.background(Color(0xFF1D1433))) {
        val sw = constraints.maxWidth.toFloat()
        val sh = constraints.maxHeight.toFloat()
        val density = LocalDensity.current
        // Start at the left end (where the street begins).
        LaunchedEffect(world) {
            if (stage.u.value < 0f) {
                stage.u.snapTo(sw / 2f / (p.aspect * sh))
                p.spots.firstOrNull()?.let { s0 -> stage.tikoX.snapTo((s0.x + s0.w + 0.015f).coerceAtMost(0.95f)); stage.tikoY.snapTo((s0.y + s0.h).coerceIn(0.45f, 0.92f)) }
            }
        }
        fun layout(): Triple<Float, Float, Float> {
            val ph = sh * stage.zoom.value
            val pw = ph * p.aspect
            val left = (sw / 2f - stage.u.value * pw).coerceIn(sw - pw, 0f)
            val top = (sh / 2f - stage.v.value * ph).coerceIn(sh - ph, 0f)
            return Triple(left, top, ph)
        }
        Canvas(
            Modifier.fillMaxSize().pointerInput(world) {
                detectHorizontalDragGestures { _, dx ->
                    if (stage.building != null) return@detectHorizontalDragGestures
                    val pw = sh * stage.zoom.value * p.aspect
                    val half = sw / 2f / pw
                    val nu = (stage.u.value - dx / pw).coerceIn(half, 1f - half)
                    scope.launch { stage.u.snapTo(nu) }
                }
            },
        ) {
            val (left, top, ph) = layout()
            val pw = ph * p.aspect
            val tint = if (grey) androidx.compose.ui.graphics.ColorFilter.colorMatrix(androidx.compose.ui.graphics.ColorMatrix().apply { setToSaturation(0.15f) }) else null
            drawImage(p.base, dstOffset = IntOffset(left.roundToInt(), top.roundToInt()), dstSize = IntSize(pw.roundToInt(), ph.roundToInt()), colorFilter = tint)
            val noPaint = androidx.compose.ui.graphics.ColorFilter.colorMatrix(androidx.compose.ui.graphics.ColorMatrix().apply { setToSaturation(0.1f) })
            for (s in p.spots) {
                val img = s.image ?: continue
                val building = stage.building == s.k
                if (s.k !in fixed && !building) continue
                val x = left + s.x * pw
                val y = top + s.y * ph
                val w = s.w * pw
                val h = s.h * ph
                if (building && stage.painting) {
                    drawImage(img, dstOffset = IntOffset(x.roundToInt(), y.roundToInt()), dstSize = IntSize(w.roundToInt(), h.roundToInt()), colorFilter = noPaint)
                    clipRect(x - w, y + h * (1f - stage.paint.value), x + 2 * w, y + h + 2f) {
                        drawImage(img, dstOffset = IntOffset(x.roundToInt(), y.roundToInt()), dstSize = IntSize(w.roundToInt(), h.roundToInt()))
                    }
                } else if (building) {
                    // A see-through blue "ghost" of the building, then it rises from the bottom brick by brick.
                    if (stage.ghost.value > 0f) drawImage(
                        img, dstOffset = IntOffset(x.roundToInt(), y.roundToInt()), dstSize = IntSize(w.roundToInt(), h.roundToInt()),
                        alpha = 0.35f * stage.ghost.value, colorFilter = androidx.compose.ui.graphics.ColorFilter.tint(Color(0xFF8FD8FF), androidx.compose.ui.graphics.BlendMode.SrcAtop),
                    )
                    val q = 1f + sin(stage.pop.value * Math.PI.toFloat() * 3f) * (1f - stage.pop.value) * 0.08f
                    clipRect(x - w, y + h * (1f - stage.reveal.value) - 1f, x + 2 * w, y + h + 2f) {
                        withTransform({ scale(1f / kotlin.math.sqrt(q), q, Offset(x + w / 2f, y + h)) }) {
                            drawImage(img, dstOffset = IntOffset(x.roundToInt(), y.roundToInt()), dstSize = IntSize(w.roundToInt(), h.roundToInt()), colorFilter = if (s.k in unpainted) noPaint else null)
                            // Lights on: a white flash over the new building.
                            if (stage.flash.value > 0f) drawImage(
                                img, dstOffset = IntOffset(x.roundToInt(), y.roundToInt()), dstSize = IntSize(w.roundToInt(), h.roundToInt()),
                                alpha = 0.75f * stage.flash.value, colorFilter = androidx.compose.ui.graphics.ColorFilter.tint(Color(0xFFFFF6D0), androidx.compose.ui.graphics.BlendMode.SrcAtop),
                            )
                        }
                    }
                    // Wooden scaffold around the building while it goes up.
                    if (stage.scaffold.value > 0f) {
                        val sc = stage.scaffold.value
                        val wood = Color(0xFFC98B4A)
                        val dark = Color(0xFF8A5A2B)
                        val sx0 = x + w * 0.08f; val sx1 = x + w * 0.92f
                        val sTop = y + h - h * 0.95f * sc
                        val bw = ph * 0.007f
                        for (px in listOf(sx0, (sx0 + sx1) / 2f, sx1)) drawLine(dark, Offset(px, y + h), Offset(px, sTop), bw * 1.3f)
                        var py = y + h - h * 0.2f
                        while (py > sTop) { drawLine(wood, Offset(sx0 - bw * 2, py), Offset(sx1 + bw * 2, py), bw * 1.6f); py -= h * 0.22f }
                        drawLine(dark, Offset(sx0, y + h), Offset(sx1, sTop.coerceAtLeast(y + h * 0.3f)), bw)
                    }
                } else drawImage(img, dstOffset = IntOffset(x.roundToInt(), y.roundToInt()), dstSize = IntSize(w.roundToInt(), h.roundToInt()), colorFilter = tint ?: if (s.k in unpainted) noPaint else null)
            }
            stage.brick?.let { b ->
                val r = 0.012f * ph
                drawRect(Color(0xFFD9563B), Offset(left + b.x * pw - r * 1.4f, top + b.y * ph - r * 0.7f), androidx.compose.ui.geometry.Size(r * 2.8f, r * 1.4f))
            }
            // Dust, stars and confetti.
            for (pt in stage.parts) {
                val k = ((stage.clock - pt.born).toFloat() / pt.life).coerceIn(0f, 1f)
                val g = when (pt.kind) { 0 -> 0f; 4 -> 0.3f; 3 -> 0f; else -> 0.12f }
                val px = left + (pt.x + pt.vx * k * 2f) * pw
                val py = top + (pt.y + pt.vy * k * 2f + g * k * k) * ph
                val r = pt.size * ph * (if (pt.kind == 0) 1f + k * 1.6f else 1f)
                val a = (1f - k).coerceIn(0f, 1f)
                when (pt.kind) {
                    0 -> drawCircle(pt.color.copy(alpha = 0.85f * a), r, Offset(px, py))
                    2 -> drawRect(pt.color.copy(alpha = a), Offset(px - r, py - r / 2), androidx.compose.ui.geometry.Size(r * 2, r))
                    3 -> drawRect(pt.color.copy(alpha = a), Offset(px - r * 1.4f, py - r * 0.7f), androidx.compose.ui.geometry.Size(r * 2.8f, r * 1.4f))
                    4 -> withTransform({ rotate(k * 540f, Offset(px, py)) }) { drawRect(pt.color.copy(alpha = a), Offset(px - r, py - r), androidx.compose.ui.geometry.Size(r * 2, r * 2)) }
                    5 -> { drawCircle(Color(0xFFB8860B).copy(alpha = a), r, Offset(px, py)); drawCircle(pt.color.copy(alpha = a), r * 0.78f, Offset(px, py)) }
                    else -> drawCircle(pt.color.copy(alpha = a), r, Offset(px, py))
                }
            }
        }
        // Tiko (2D), standing on the street; hops when walking.
        // Tiko's size follows the zoom in steps, and his position is read only while placing him (no recomposing every frame).
        val tSize = with(density) { (sh * 0.17f * ((stage.zoom.value * 10f).roundToInt() / 10f)).toDp() }
        Tiko(
            Modifier.offset {
                val (left, top, ph) = layout()
                val pw = ph * p.aspect
                val tx = left + stage.tikoX.value * pw
                val ty = top + stage.tikoY.value * ph - abs(sin(stage.tikoHop.value * Math.PI.toFloat())) * ph * (if (stage.bigHop) 0.12f else 0.05f)
                IntOffset((tx - ph * 0.085f).roundToInt(), (ty - ph * 0.17f).roundToInt())
            }.size(tSize),
        )
        stage.say?.let { line ->
            Column(Modifier.align(Alignment.TopCenter).padding(top = 64.dp).widthIn(max = 420.dp).background(Color.White, RoundedCornerShape(16.dp)).padding(horizontal = 14.dp, vertical = 8.dp)) {
                Text("TIKO", color = Color(0xFF2A8FE0), fontSize = 11.sp, fontWeight = Heavy)
                Text("“$line”", color = Color(0xFF1B2140), fontSize = 16.sp, fontWeight = Heavy, textAlign = TextAlign.Center)
            }
        }
        stage.banner?.let { b ->
            Text(
                b, color = Palette.gold, fontSize = 34.sp, fontWeight = Heavy, textAlign = TextAlign.Center,
                modifier = Modifier.align(Alignment.Center).background(Color(0xCC1A1240), RoundedCornerShape(18.dp)).padding(horizontal = 24.dp, vertical = 12.dp)
                    .graphicsLayer { val s = 1f + 0.05f * sin(stage.clock / 160f); scaleX = s; scaleY = s },
            )
        }
    }
}

/** Builds [spot] with [cost] bricks: slide + zoom to it, Tiko hops over, bricks fly, it rises, pops with dust and stars. */
/** [again]: the spot is already built (a second task on it, like painting the bakery): it stays up and gets bricks + sparkles. */
suspend fun TownStage.buildSpot(pics: TownPics.Pics?, spot: Int, cost: Int, line: String?, sounds: SoundFx, again: Boolean = false) {
    val s = pics?.spots?.getOrNull(spot)
    if (s == null || s.image == null) { delay(600); sounds.play("fanfare"); return }
    coroutineScope {
        val zoomTo = 1.55f
        sounds.play("whoosh")
        reveal.snapTo(if (again) 1f else 0f); ghost.snapTo(0f); pop.snapTo(0f)
        paint.snapTo(0f); painting = again
        building = spot
        coroutineScope {
            launch { u.animateTo(s.cx, tween(1000, easing = FastOutSlowInEasing)) }
            launch { v.animateTo((s.y + s.h * 0.55f).coerceIn(0.3f, 0.7f), tween(1000, easing = FastOutSlowInEasing)) }
            launch { zoom.animateTo(zoomTo, tween(1000, easing = FastOutSlowInEasing)) }
            // Tiko hops to the side of the spot.
            val toX = (s.x + s.w + 0.02f).coerceAtMost(0.97f)
            val toY = (s.y + s.h).coerceIn(0.45f, 0.92f)
            val hops = (abs(toX - tikoX.value) / 0.04f).roundToInt().coerceIn(2, 9)
            launch { tikoX.animateTo(toX, tween(hops * 220, easing = LinearEasing)) }
            launch { tikoY.animateTo(toY, tween(hops * 220, easing = LinearEasing)) }
            launch { repeat(hops) { tikoHop.snapTo(0f); sounds.play("drop"); tikoHop.animateTo(1f, tween(220, easing = LinearEasing)) }; tikoHop.snapTo(0f) }
        }
        say = line
        // Rubble is cleared with a puff of dust.
        if (!again) {
            sounds.play("thunk")
            burst(s.x + s.w / 2f, s.y + s.h * 0.95f, 10, 0, 0.05f)
            burst(s.x + s.w / 2f, s.y + s.h * 0.9f, 6, 4, 0.08f)
            ghost.animateTo(1f, tween(500))
            reveal.snapTo(0.06f)
        }
        for (i in 1..cost.coerceAtLeast(1)) {
            // A brick arcs from Tiko into the building.
            val fromX = tikoX.value; val fromY = tikoY.value - 0.1f
            val toX = s.x + s.w * (0.3f + Random.nextFloat() * 0.4f)
            val toY = if (again) s.y + s.h * (0.25f + Random.nextFloat() * 0.5f) else s.y + s.h * (1f - reveal.value).coerceIn(0.1f, 0.95f)
            val fly = Animatable(0f)
            fly.animateTo(1f, tween(380, easing = LinearEasing)) {
                val k = value
                brick = Offset(fromX + (toX - fromX) * k, fromY + (toY - fromY) * k - sin(k * Math.PI.toFloat()) * 0.12f)
            }
            brick = null
            sounds.play("thunk")
            burst(toX, toY, 5, 0, 0.03f)
            // Each floor rises with a little bounce.
            if (again) { burst(toX, toY, 4, 1, 0.03f); delay(200) }
            else reveal.animateTo(if (i == cost) 1f else 0.06f + 0.94f * i / cost, tween(480, easing = androidx.compose.animation.core.EaseOutBack))
        }
        if (again) {
            // The colour sweeps up the building with sparkles.
            sounds.play("sparkle")
            launch { repeat(6) { burst(s.x + s.w * (0.2f + 0.12f * it), s.y + s.h * (1f - it / 6f), 4, 1, 0.03f); delay(130) } }
            paint.animateTo(1f, tween(900, easing = FastOutSlowInEasing))
        }
        ghost.animateTo(0f, tween(300))
        sounds.play("pop")
        burst(s.x + s.w / 2f, s.y + s.h * 0.4f, 10, 1, 0.06f)
        pop.snapTo(0f)
        launch { pop.animateTo(1f, tween(800, easing = LinearEasing)) }
        sounds.play("fanfare")
        burst(s.x + s.w / 2f, s.y, 24, 2, 0.07f)
        burst(s.x + s.w / 2f, s.y + s.h * 0.3f, 6, 5, 0.07f)
        // Tiko cheers with big jumps.
        bigHop = true
        repeat(3) { tikoHop.snapTo(0f); tikoHop.animateTo(1f, tween(320, easing = LinearEasing)) }
        tikoHop.snapTo(0f); bigHop = false
        delay(500)
        brick = null
        painting = false
        parts.clear()
        say = null
    }
}

/** Back to the street view after a build. */
suspend fun TownStage.zoomOut() {
    coroutineScope {
        launch { zoom.animateTo(1f, tween(1100, easing = FastOutSlowInEasing)) }
        launch { v.animateTo(0.5f, tween(1100, easing = FastOutSlowInEasing)) }
    }
    building = null
}
