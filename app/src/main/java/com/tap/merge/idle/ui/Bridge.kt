package com.tap.merge.idle.ui

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.ui.geometry.Rect
import com.tap.merge.idle.game.Anchor
import com.tap.merge.idle.game.GameUi
import com.tap.merge.idle.game.Pos
import com.tap.merge.idle.game.StageGeom
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

val EaseIn = CubicBezierEasing(.42f, 0f, 1f, 1f)
val EaseOut = CubicBezierEasing(0f, 0f, .58f, 1f)
val EaseBig = CubicBezierEasing(.45f, 0f, .55f, 1f)
val EaseLoot = CubicBezierEasing(.3f, .6f, .4f, 1f)

/** One keyframe of an effect: center position (root dp), scale, rotation, alpha. */
data class Kf(val at: Float, val x: Float, val y: Float, val scale: Float = 1f, val rot: Float = 0f, val alpha: Float = 1f)

/** A short-lived effect drawn above everything: an art or a text moving through keyframes. */
class Fx(
    val id: Long,
    val art: String?,
    val text: String?,
    val sizeDp: Float,
    val kfs: List<Kf>,
    val start: Long,
    val dur: Long,
    val easing: Easing,
    val done: (() -> Unit)?,
) {
    fun at(t: Long): Kf {
        val p = easing.transform(((t - start).toFloat() / dur).coerceIn(0f, 1f))
        var i = 0
        while (i < kfs.size - 2 && p > kfs[i + 1].at) i++
        val a = kfs[i]
        val b = kfs[i + 1]
        val q = if (b.at > a.at) ((p - a.at) / (b.at - a.at)).coerceIn(0f, 1f) else 1f
        fun l(x: Float, y: Float) = x + (y - x) * q
        return Kf(p, l(a.x, b.x), l(a.y, b.y), l(a.scale, b.scale), l(a.rot, b.rot), l(a.alpha, b.alpha))
    }
}

/** Where a floor pickup flew in from, so it can animate into place. */
class LootAnim(val from: Pos, val start: Long, val dur: Long)

/**
 * The UI side of [GameUi]: knows where things are on screen (recorded by [anchor]
 * modifiers, in px) and owns every transient effect.
 */
class Bridge : GameUi {
    /** Last tile animation played per board cell (see Tile). */
    val playedAnims = HashMap<Int, Int>()
    var density = 1f
    /** Frame time in ms; effects read it in their draw phase. */
    val time = mutableLongStateOf(0L)
    val fx = mutableStateListOf<Fx>()
    val lootAnims = HashMap<Int, LootAnim>()
    val bumps = HashMap<String, Long>()
    var pressUntil = 0L
    var appRect = Rect.Zero
    var lootRect = Rect.Zero
    var stageRect = Rect.Zero
    val rects = HashMap<Anchor, Rect>()
    /** Set by the merge board so it can drop a drag when the panel closes. */
    var onCancelDrag: (() -> Unit)? = null
    private var nextId = 0L
    private val rnd = Random.Default

    private fun Rect.centerDp() = Pos(center.x / density, center.y / density)

    override fun center(a: Anchor): Pos {
        val r = rects[a] ?: if (a is Anchor.Cell) rects[Anchor.Board] else null
        return r?.centerDp() ?: appRect.centerDp()
    }

    override fun stageGeom(): StageGeom {
        val d = density
        val w = lootRect.width / d
        val h = lootRect.height / d
        if (w <= 0f) return StageGeom(360f, 400f, 180f, 200f, 110f)
        return StageGeom(w, h, (stageRect.center.x - lootRect.left) / d, (stageRect.center.y - lootRect.top) / d, stageRect.width / 2 / d)
    }

    override fun lootOrigin() = Pos(lootRect.left / density, lootRect.top / density)

    private fun add(art: String?, text: String?, size: Float, kfs: List<Kf>, dur: Long, easing: Easing, done: (() -> Unit)? = null) {
        fx.add(Fx(++nextId, art, text, size, kfs, time.longValue, dur, easing, done))
    }

    override fun fly(art: String, from: Pos, to: Pos, durMs: Int, arc: Float, big: Boolean, done: (() -> Unit)?) {
        if (fx.size > 40) { done?.invoke(); return }
        val kfs = mutableListOf(Kf(0f, from.x, from.y, if (big) .6f else .3f))
        if (arc > 0) kfs.add(Kf(.35f, from.x + (rnd.nextFloat() - .5f) * 60, from.y - arc, if (big) 1.35f else 1.2f))
        kfs.add(Kf(1f, to.x, to.y, .5f, alpha = .9f))
        add(art, null, if (big) 70f else 38f, kfs, durMs.toLong(), if (big) EaseBig else EaseIn, done)
    }

    override fun floatText(text: String, p: Pos) {
        if (fx.count { it.text != null } > 12) return
        val x = p.x + (rnd.nextFloat() - .5f) * 60
        add(null, text, 22f, listOf(Kf(0f, x, p.y, .7f), Kf(1f, x, p.y - 70, 1.1f, alpha = 0f)), 800, EaseOut)
    }

    override fun burst(p: Pos, n: Int) {
        repeat(n) { i ->
            val ang = PI * 2 * i / n + rnd.nextDouble() * .5
            val d = 40 + rnd.nextFloat() * 40
            add(
                "sparkle", null, 22f,
                listOf(Kf(0f, p.x, p.y, .4f), Kf(1f, p.x + cos(ang).toFloat() * d, p.y + sin(ang).toFloat() * d, 1.1f, alpha = 0f)),
                600, EaseOut,
            )
        }
    }

    override fun shower(art: String) {
        val w = appRect.width / density
        val h = appRect.height / density
        val x = appRect.left / density + 20 + rnd.nextFloat() * (w - 40)
        add(
            art, null, 38f,
            listOf(Kf(0f, x, -40f), Kf(1f, x + (rnd.nextFloat() - .5f) * 80, appRect.top / density + h + 40, rot = 360f)),
            (1400 + rnd.nextFloat() * 600).toLong(), EaseIn,
        )
    }

    override fun lootSpawned(id: Int, from: Pos?) {
        if (from != null) lootAnims[id] = LootAnim(from, time.longValue, (650 + rnd.nextFloat() * 250).toLong())
    }

    override fun bump(what: String) { bumps[what] = time.longValue }

    override fun press() { pressUntil = time.longValue + 80 }

    override fun cancelDrag() { onCancelDrag?.invoke() }

    override fun fxCount() = fx.size

    /** Scale of a bump animation right now: 1 when idle. */
    fun bumpScale(what: String, durMs: Long, peak: Float, t: Long = time.longValue): Float {
        val at = bumps[what] ?: return 1f
        val p = (t - at).toFloat() / durMs
        if (p < 0f || p >= 1f) return 1f
        return 1f + (peak - 1f) * sin(p * PI).toFloat()
    }

    /** Called once per frame after the game: ends finished effects. */
    fun frame(t: Long) {
        time.longValue = t
        if (fx.isNotEmpty()) {
            val ended = fx.filter { t >= it.start + it.dur }
            if (ended.isNotEmpty()) {
                fx.removeAll(ended)
                ended.forEach { it.done?.invoke() }
            }
        }
        if (lootAnims.isNotEmpty()) lootAnims.entries.removeAll { t >= it.value.start + it.value.dur }
    }

    companion object {
        fun lerp(a: Float, b: Float, q: Float) = a + (b - a) * min(1f, q)
        val Linear: Easing = LinearEasing
    }
}
