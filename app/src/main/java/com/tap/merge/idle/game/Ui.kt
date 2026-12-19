package com.tap.merge.idle.game

/** A point in dp, in root (screen) coordinates unless stated otherwise. */
data class Pos(val x: Float, val y: Float)

/** Places on screen the game logic aims effects at. The UI resolves them to positions. */
sealed interface Anchor {
    data object Base : Anchor
    data object GoalBar : Anchor
    data object CoinIcon : Anchor
    data object Bag : Anchor
    data object Board : Anchor
    data object Tmul : Anchor
    data class Cell(val i: Int) : Anchor
    data class Card(val k: String) : Anchor
    data class CardBuy(val k: String) : Anchor
    data class GoalIcon(val c: Int) : Anchor
    /** A "?" button: home, f1, f2, or an upgrade key. */
    data class Q(val key: String) : Anchor
}

/** Size of the loot layer and where the stage sits in it, in dp. */
data class StageGeom(val w: Float, val h: Float, val cx: Float, val cy: Float, val r: Float)

/** What the logic asks the UI to do. Positions are in dp. */
interface GameUi {
    fun center(a: Anchor): Pos
    fun stageGeom(): StageGeom
    /** Root position of the loot layer's top-left corner. */
    fun lootOrigin(): Pos
    fun fly(art: String, from: Pos, to: Pos, durMs: Int, arc: Float, big: Boolean = false, done: (() -> Unit)? = null)
    fun floatText(text: String, p: Pos)
    fun burst(p: Pos, n: Int)
    fun lootSpawned(id: Int, from: Pos?)
    /** Short scale pop: "coinpill", "goal", "total", "badge", "tmul". */
    fun bump(what: String)
    fun press()
    fun shower(art: String)
    fun cancelDrag()
    fun fxCount(): Int
}

object NoUi : GameUi {
    override fun center(a: Anchor) = Pos(0f, 0f)
    override fun stageGeom() = StageGeom(360f, 400f, 180f, 200f, 110f)
    override fun lootOrigin() = Pos(0f, 0f)
    override fun fly(art: String, from: Pos, to: Pos, durMs: Int, arc: Float, big: Boolean, done: (() -> Unit)?) { done?.invoke() }
    override fun floatText(text: String, p: Pos) {}
    override fun burst(p: Pos, n: Int) {}
    override fun lootSpawned(id: Int, from: Pos?) {}
    override fun bump(what: String) {}
    override fun press() {}
    override fun shower(art: String) {}
    override fun cancelDrag() {}
    override fun fxCount() = 0
}

/** Rewarded video ads (AppLovin MAX in the app). */
interface AdPlayer {
    fun ready(): Boolean
    /** Plays an ad; [done] runs on the main thread when it closes, true when the reward was earned. */
    fun show(placement: String, done: (rewarded: Boolean) -> Unit)
}

enum class BtnStyle { GREEN, GRAY, RED }

data class Btn(val text: String, val style: BtnStyle = BtnStyle.GREEN, val action: (() -> Unit)? = null)

/** Reveal / dialog icon: an art id, the "x2" badge, or the "TAP" keycap. */
sealed interface Icon {
    data class Art(val id: String) : Icon
    data class Text(val text: String) : Icon
    data object Keycap : Icon
}

/** Modal card. Body lines use <b>bold</b> and <br>. */
data class Dialog(
    val title: String,
    val icon: Icon? = null,
    val body: List<String> = emptyList(),
    val count: Int? = null,
    val buttons: List<Btn> = emptyList(),
)

/** Full-screen locked moment; only its own buttons close it. */
data class Reveal(
    val nonce: Int,
    val icon: Icon,
    val title: String,
    val sub: String,
    val from: Pos?,
    val buttons: List<Btn>,
)

data class Tip(val anchor: Anchor, val text: String, val icons: List<String>, val until: Long)

/** The flying "watch ad" button that crosses the main screen. */
data class AdFly(val start: Long, val dur: Long = 8000)

/** One-shot tile animation on the board: "spawn", "pop" or "wiggle". */
data class CellAnim(val kind: String, val nonce: Int)

data class CardView(
    val k: String,
    val lv: Int,
    val gated: Boolean,
    val locked: Boolean,
    val label: String,
    val effect: String,
    val off: Boolean,
    val nudge: Boolean,
)

data class GoalView(val art: String, val done: Boolean, val lock: Boolean)

data class DecorView(val art: String, val x: Float, val y: Float, val s: Float)
