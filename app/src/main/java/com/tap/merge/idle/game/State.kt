package com.tap.merge.idle.game

/** A pickup lying on the floor around the tap object. Position is in dp inside the loot layer. */
data class Loot(
    val id: Int,
    val coin: Boolean,
    /** Coin value in dollars (coins only). */
    val value: Double = 0.0,
    /** Board value chain*10+tier (items only). */
    val item: Int = 0,
    val x: Float,
    val y: Float,
    /** Coin art id (coins only). */
    val cid: String = "cs1",
    /** Wall-clock ms when a coin auto-collects (coins only). */
    val exp: Long = 0,
)

/**
 * Everything that is saved. Board / queue values are chain*10 + tier (1..len);
 * a negative value is an ad-locked item, GIFT_TILE is the gift box.
 */
class State {
    var coins = 0.0
    var gems = 0
    var gain = 0
    var luck = 0
    var auto = 0
    var stage = 1
    var done: MutableList<Boolean> = mutableListOf()
    /** "merge" while playing, "end" after the last level. */
    var phase = "merge"
    var egg = 0.0
    var loot: MutableList<Loot> = mutableListOf()
    var board = IntArray(CELLS)
    var queue: MutableList<Int> = mutableListOf()
    var taps = 0.0
    var bar = 0.0
    var fills = 0
    var seenItem = false
    var firstGift = false
    var firstDrop = false
    var unlLuck = false
    var unlAuto = false

    fun level(k: String): Int = when (k) { "gain" -> gain; "luck" -> luck; else -> auto }

    fun levelUp(k: String) {
        when (k) { "gain" -> gain++; "luck" -> luck++; else -> auto++ }
    }

    /** Repairs a loaded save the same way the prototype's boot did. */
    fun normalize() {
        if (board.size != CELLS) board = IntArray(CELLS) { board.getOrElse(it) { 0 } }
        if (stage !in 1..LEVELS.size) stage = 1
        if (phase != "merge" && phase != "end") phase = "merge"
        if (!seenItem && (board.any { it != 0 } || queue.isNotEmpty())) seenItem = true
        if (seenItem) { firstDrop = true; unlLuck = true }
        if (stage > 1 || done.getOrElse(0) { false } || auto > 0) { unlLuck = true; unlAuto = true }
    }
}

/** Saves and loads the state; the app implements it with SharedPreferences. */
interface Store {
    fun save(s: State)
    fun load(): State?
    fun clear()
}

object NoStore : Store {
    override fun save(s: State) {}
    override fun load(): State? = null
    override fun clear() {}
}
