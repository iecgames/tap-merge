package com.tap.merge.idle.game

import java.util.Locale
import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.random.Random

/**
 * All game rules. Pure Kotlin: the UI feeds it taps and frame times, reads its state,
 * and renders the effects it asks for through [GameUi].
 *
 * [now] is a monotonic clock in ms (frame time); [wall] is the wall clock, used for
 * timestamps that are saved (coin expiry).
 */
class Game(
    private val rnd: Random = Random.Default,
    private val store: Store = NoStore,
    private val wall: () -> Long = System::currentTimeMillis,
) {
    var ui: GameUi = NoUi
    var s = State()
        private set

    // ---------- session state (not saved) ----------
    var now = 0L
        private set
    /** Bumped on every change the UI should redraw. */
    var version = 0
        private set
    var mergeOpen = false
        private set
    var megaEnd = 0L
        private set
    var x2End = 0L
        private set
    var adFly: AdFly? = null
        private set
    var dialog: Dialog? = null
        private set
    var reveal: Reveal? = null
        private set
    var tip: Tip? = null
        private set
    /** Cell picked by a tap, for tap-tap merging. */
    var sel: Int? = null
        private set
    var sessTaps = 0.0
        private set
    var tapsPerSec = 0.0
        private set
    val cellAnims = HashMap<Int, CellAnim>()

    private var nextAd = Long.MAX_VALUE
    private var autoAcc = 0.0
    private var showerT = 0.0
    private var lastT = -1L
    private var lastUi = 0L
    private var dirty = false
    private var lastSave = 0L
    private var lootId = 0
    private var nonce = 0
    private val tapTimes = ArrayDeque<Long>()
    private val timers = mutableListOf<Pair<Long, () -> Unit>>()
    private var countdown: Countdown? = null
    // Ads asked for while one is already counting down run after it, so no reward is dropped.
    private val adQueue = ArrayDeque<Countdown>()
    // A reveal asked for while another is open waits for it (the open one may hold the level-end step).
    private val revealQueue = ArrayDeque<Reveal>()
    private var boostKey = ""

    private class Countdown(val msg: String, var n: Int, var nextAt: Long, val done: () -> Unit)

    // ---------- boot / save ----------
    fun start(now: Long) {
        this.now = now
        s = store.load() ?: State()
        s.normalize()
        lootId = s.loot.maxOfOrNull { it.id } ?: 0
        scheduleAd()
        // The last-set reveal is not saved: finish the level here if it was closed by a restart.
        later(600) { checkLevel() }
        changed()
    }

    fun save() {
        store.save(s)
        dirty = false
        lastSave = now
    }

    private fun changed() { version++; dirty = true }

    private fun later(ms: Long, fn: () -> Unit) { timers.add(now + ms to fn) }

    // ---------- level helpers ----------
    fun lv(): Level = LEVELS[s.stage - 1]
    fun vC(v: Int) = v / 10
    fun vT(v: Int) = v % 10
    private fun chainLen(c: Int) = lv().chains[c].size
    fun isTop(v: Int) = vT(v) >= chainLen(vC(v))
    fun done(c: Int) = s.done.getOrElse(c) { false }
    fun itemId(v: Int) = lv().chains[vC(v)][vT(v) - 1]
    private fun role(c: Int) = lv().roles.getOrNull(c)

    private fun setDone(c: Int) {
        while (s.done.size <= c) s.done.add(false)
        s.done[c] = true
    }

    fun ready() = s.egg >= lv().eggGoal

    /**
     * Sets unlock one at a time in order and finished sets keep dropping;
     * a "neck" set waits for the hatch; the "next" egg set starts once the object is ready
     * and every other set is done.
     */
    fun liveChains(): List<Int> {
        val l = lv()
        val out = mutableListOf<Int>()
        var blocked = false
        for (c in l.chains.indices) {
            val r = role(c)
            if (r == "next") {
                if (ready() && l.chains.indices.all { role(it) == "next" || done(it) }) out.add(c)
                continue
            }
            if (blocked) continue
            if (r == "neck" && !ready()) { blocked = true; continue }
            out.add(c)
            if (!done(c)) blocked = true
        }
        return out
    }

    /** Home shows a blue "!" only when a pair at this tier or above can merge. */
    private fun highTier(c: Int) = max(1, chainLen(c) - 2)

    // ---------- derived numbers ----------
    fun gainMul() = 1.25.pow(s.gain)
    fun barMax() = (10 * 1.025.pow(s.fills)).roundToInt()
    fun barReward() = 0.9 * gainMul() * sqrt(barMax() / 10.0)
    fun luckP() = 0.02 * s.luck
    private fun tierUp() = min(0.6, 0.3 + luckP())

    /** Each finished decor adds +0.5 to every tap. */
    fun decorMul(): Double {
        val l = lv()
        return 1 + 0.5 * l.chains.indices.count { role(it) != "next" && done(it) }
    }

    private fun eggPhase(): Boolean {
        val l = lv()
        return l.roles.contains("next") && l.chains.indices.all { role(it) == "next" || done(it) }
    }

    fun itemChance(): Double {
        val l = lv()
        val base = if (eggPhase() && l.nextDrop > 0) l.nextDrop else if (l.drop > 0) l.drop else 0.02
        return base * 0.6
    }

    fun autoRate() = if (s.auto > 0) 0.5 + 0.25 * (s.auto - 1) else 0.0
    fun megaOn() = now < megaEnd
    fun x2On() = now < x2End
    fun tapMul() = if (x2On()) 2.0 else 1.0

    fun cost(k: String): Double {
        val m = lv().cost
        fun r(x: Double) = (x * 10).roundToInt() / 10.0
        return when (k) {
            "gain" -> r(m * 2.5 * 1.4.pow(s.gain))
            "luck" -> r(m * 4 * 1.35.pow(s.luck))
            else -> if (s.auto == 0) r(m * 15) else r(m * 20 * 1.3.pow(s.auto))
        }
    }

    /** Random live chain, weighted (eggs 6, unfinished 3, finished 1), tier nudged up by luck; never a chain's last item. */
    fun rollItem(): Int {
        val live = liveChains()
        if (live.isEmpty() || s.phase == "end") return 0
        val w = live.map { if (role(it) == "next") 6.0 else if (done(it)) 1.0 else 3.0 }
        var x = rnd.nextDouble() * w.sum()
        var i = 0
        while (i < w.size - 1 && x >= w[i]) { x -= w[i]; i++ }
        val c = live[i]
        var t = 1
        val p = tierUp()
        val cap = chainLen(c) - 1
        while (t < cap && rnd.nextDouble() < p) t++
        return c * 10 + t
    }

    // ---------- views for the UI ----------
    fun doneCount() = lv().chains.indices.count { done(it) }
    fun allDone() = doneCount() >= lv().chains.size

    /** Pets: the egg cracks at 1/3 and 2/3 of its goal and hatches at the goal. */
    fun eggStage(): Int {
        val l = lv()
        val e = s.egg
        return when {
            e >= l.eggGoal -> 3
            e >= l.eggGoal * 2.0 / 3 -> 2
            e >= l.eggGoal / 3.0 -> 1
            else -> 0
        }
    }

    /** Combined sprite (pet/egg + bed + collar) for the current pet state, or "" for plain sprites. */
    fun comboId(): String {
        val l = lv()
        if (l.kind != "pet") return ""
        val bed = done(l.roles.indexOf("under"))
        val nc = l.roles.indexOf("neck")
        val col = nc >= 0 && done(nc)
        val pre = if (l.pet == "puppy") "pup" else "kit"
        val eg = if (l.pet == "puppy") "pegg" else "kegg"
        return if (!ready()) {
            if (bed) eg + min(2, eggStage()) + "_c" else ""
        } else when {
            bed && col -> pre + "_cc"
            bed -> pre + "_c"
            col -> pre + "_k"
            else -> ""
        }
    }

    /** Art on the tap stage, and whether it is a combined sprite. */
    fun stageArt(): Pair<String, Boolean> {
        val l = lv()
        if (l.kind == "button") return "tap_button" to false
        val cb = comboId()
        if (cb.isNotEmpty()) return cb to true
        if (!ready()) return "egg" + min(2, eggStage()) to false
        return l.pet to false
    }

    /** Finished pet sets shown around the tap object: cushion under it, bowl beside it. */
    fun decor(): List<DecorView> {
        val l = lv()
        if (l.kind != "pet") return emptyList()
        val out = mutableListOf<DecorView>()
        l.chains.forEachIndexed { c, ch ->
            val r = role(c)
            if (!done(c)) return@forEachIndexed
            val spot = when (r) { "under" -> DecorView(ch.last(), 50f, 86f, .44f); "right" -> DecorView(ch.last(), 96f, 80f, .24f); else -> null }
            if (spot != null && !(r == "under" && comboId().isNotEmpty())) out.add(spot)
        }
        return out
    }

    fun auraHidden(): Boolean {
        val ai = lv().roles.indexOf("aura")
        return ai >= 0 && !done(ai)
    }

    fun isGated(k: String) = k != "gain" && !(if (k == "luck") s.unlLuck else s.unlAuto)

    fun cards(): List<CardView> = UPGRADES.map { k ->
        val lv = s.level(k)
        val gated = isGated(k)
        val locked = gated || (k == "auto" && lv == 0)
        val max = lv >= MAXLV
        val label = when {
            gated -> "Locked"
            max -> "MAX"
            else -> (if (locked) "Unlock $" else "$") + fmt(cost(k)).removeSuffix(".00")
        }
        val off = gated || !canPay(cost(k)) || max
        CardView(k, lv, gated, locked, label, if (gated) "" else effectText(k), off, !off && lv == 0)
    }

    fun effectText(k: String) = when (k) {
        "gain" -> "$" + fmt(barReward()) + "/bar"
        "luck" -> "${(luckP() * 100).roundToInt()}% luck"
        else -> if (s.auto > 0) trimNum(autoRate()) + " taps/s" else "Button taps itself"
    }

    fun hasAdItem() = s.board.any { it < 0 }

    fun mergeReady(): Boolean {
        val n = HashMap<Int, Int>()
        var free = 0
        for (t in s.board) {
            if (t > 0 && t != GIFT_TILE) n[t] = (n[t] ?: 0) + 1 else if (t == 0) free++
        }
        s.queue.take(free).forEach { n[it] = (n[it] ?: 0) + 1 }
        return n.any { (v, cnt) -> vT(v) >= highTier(vC(v)) && !isTop(v) && cnt >= 2 }
    }

    /** Badge on the Home button: null = hidden, true = red (ad item waiting), false = blue. */
    fun badge(): Boolean? {
        val ad = hasAdItem()
        return if (s.seenItem && (ad || mergeReady())) ad else null
    }

    fun goals(): List<GoalView> {
        val l = lv()
        val live = liveChains()
        return l.chains.mapIndexed { c, ch -> GoalView(ch.last(), done(c), !done(c) && !live.contains(c)) }
    }

    fun mergeTitle(): Pair<String, String> {
        val l = lv()
        val nDec = l.chains.indices.count { role(it) != "next" }
        val dDec = l.chains.indices.count { role(it) != "next" && done(it) }
        val all = dDec >= nDec
        val hasNext = l.roles.contains("next")
        val sub = when {
            s.phase == "end" -> "More pets coming soon"
            all && hasNext -> if (ready()) "Merge the eggs to meet a new pet!" else "Hatch your pet to unlock the eggs"
            all -> "All decor is done"
            l.kind == "pet" -> "Decor for the main screen · $dDec/$nDec"
            else -> "Gives your button a glowing aura"
        }
        return (if (all && !hasNext) "All made!" else "Make") to sub
    }

    fun mergeFooter() = if (s.queue.isNotEmpty()) "Board full - ${s.queue.size} item(s) waiting in the bag" else "Drag two matching items together to merge"

    fun megaLabel() = (if (x2On()) "CRAZY MEGA x2 " else "MEGA ") + ceil((megaEnd - now) / 1000.0).toInt() + "s"

    /** Boost chip text while a tap multiplier runs outside Mega, else null. */
    fun boostLabel(): String? {
        val bm = tapMul()
        return if (bm > 1 && !megaOn()) "x${bm.toInt()} taps " + ceil((x2End - now) / 1000.0).toInt() + "s" else null
    }

    // ---------- tap ----------
    fun tap() {
        val m = if (megaOn()) 3 else 1
        val add = tapMul() * decorMul()
        tapTimes.addLast(now)
        s.taps += add
        sessTaps += add
        ui.bump("total")
        if (s.phase != "end" && !ready()) eggTap(add)
        s.bar += add
        if (s.bar >= barMax()) {
            s.bar = 0.0
            val v = barReward()
            val from = ui.center(Anchor.GoalBar)
            s.fills++
            ui.bump("goal")
            payout(v, from)
            if (!s.firstDrop && s.gain >= 3 && s.fills >= FIRST_ITEM_FILLS) {
                val c = liveChains().firstOrNull()
                if (c != null) {
                    s.firstDrop = true
                    later(250) { spawnLoot(coin = false, item = c * 10 + 1, from = from) }
                }
            }
        }
        if (s.seenItem && rnd.nextDouble() < itemChance() * m) {
            val v = rollItem()
            if (v != 0) dropItem(v, ui.center(Anchor.Base))
        }
        changed()
    }

    /** A full bar: coins spill onto the floor around the tap object. */
    private fun payout(v: Double, from: Pos) {
        coinSplit(v).forEachIndexed { i, c ->
            later(i * 60L) { spawnLoot(coin = true, value = c.v, cid = c.id, from = from) }
        }
    }

    /**
     * Splits a reward into tiered coins: biggest first, then some big ones break into smaller ones
     * (Luck keeps them big). Values are scaled so the coins add up exactly to the reward.
     */
    fun coinSplit(v: Double): List<CoinTier> {
        val out = mutableListOf<Int>()
        var left = v
        var i = COINS.size - 1
        while (i >= 0 && out.size < 7) {
            while (left >= COINS[i].v - 1e-9 && out.size < 7) { out.add(i); left -= COINS[i].v }
            i--
        }
        val keepBig = min(0.85, 0.3 + luckP())
        var k = 0
        while (k < out.size) {
            val t = out[k]
            if (t != 0 && rnd.nextDouble() >= keepBig) {
                val n = (COINS[t].v / COINS[t - 1].v).roundToInt()
                if (out.size + n - 1 <= 7) {
                    out.removeAt(k)
                    repeat(n) { out.add(k, t - 1) }
                    k += n - 1
                }
            }
            k++
        }
        if (out.isEmpty()) out.add(0)
        val sum = out.sumOf { COINS[it].v }
        val f = v / sum
        return out.map { CoinTier(COINS[it].id, COINS[it].v * f) }
    }

    // ---------- floor loot ----------
    private fun lootSpot(): Pos {
        val g = ui.stageGeom()
        repeat(12) {
            val a = rnd.nextDouble() * PI * 2
            val r = g.r * (0.95 + rnd.nextDouble() * 0.45)
            val x = g.cx + cos(a) * r
            val y = g.cy + sin(a) * r * 0.85
            if (x > 20 && x < g.w - 20 && y > 20 && y < g.h - 20) return Pos(x.toFloat(), y.toFloat())
        }
        return Pos((20 + rnd.nextDouble() * (g.w - 40)).toFloat(), (g.h - 24 - rnd.nextDouble() * 30).toFloat())
    }

    private fun spawnLoot(coin: Boolean, value: Double = 0.0, item: Int = 0, cid: String = "cs1", from: Pos?) {
        val p = lootSpot()
        val o = Loot(
            id = ++lootId, coin = coin, value = value, item = item, x = p.x, y = p.y, cid = cid,
            exp = if (coin) wall() + 20000 + (rnd.nextDouble() * 10000).toLong() else 0,
        )
        s.loot.add(o)
        ui.lootSpawned(o.id, from)
        changed()
        while (s.loot.size > LOOT_MAX) collect(s.loot[0].id)
    }

    fun lootCenter(o: Loot): Pos { val og = ui.lootOrigin(); return Pos(og.x + o.x, og.y + o.y) }

    /** Picks up one floor item: coins go to the wallet, items to the bag (or straight onto an open board). */
    fun collect(id: Int) {
        val i = s.loot.indexOfFirst { it.id == id }
        if (i < 0) return
        val o = s.loot.removeAt(i)
        val p = lootCenter(o)
        if (o.coin) {
            s.coins += o.value
            // Home covers the floor: coins picked up behind it (auto-collect) must not fly over the board.
            if (!mergeOpen) {
                ui.fly(o.cid, p, ui.center(Anchor.CoinIcon), 450, 30f) { ui.bump("coinpill") }
                ui.floatText("+$" + fmt(o.value), p)
            }
        } else if (!s.seenItem) {
            firstItem(o.item, p)
        } else {
            if (!(mergeOpen && placeItem(o.item))) s.queue.add(o.item)
            maybeAdItem()
            if (!mergeOpen) ui.fly(itemId(o.item), p, ui.center(Anchor.Bag), 600, 40f) { ui.bump("badge") }
        }
        changed()
    }

    /** Sweep pickup: true when the point (root dp) is over a floor item, which is then collected. */
    fun sweepAt(x: Float, y: Float): Boolean {
        if (mergeOpen || dialog != null || reveal != null) return false
        val og = ui.lootOrigin()
        val hit = s.loot.lastOrNull { o ->
            val half = if (o.coin) 17f else 19f
            kotlin.math.abs(og.x + o.x - x) <= half && kotlin.math.abs(og.y + o.y - y) <= half
        } ?: return false
        collect(hit.id)
        return true
    }

    private fun firstItem(v: Int, p: Pos) {
        s.seenItem = true
        s.unlLuck = true
        s.queue.add(v)
        save()
        val id = itemId(v)
        showReveal(
            Icon.Art(id), "First item!",
            "${NAMES[id] ?: id} · tier ${vT(v)}<br><b>Home unlocked</b>: merge 2 of the same item to level it up.<br><b>Luck unlocked</b>: items drop more often.",
            p, listOf(Btn("Open Home") { openMerge() }),
        )
    }

    private fun dropItem(v: Int, p: Pos) {
        if (mergeOpen && placeItem(v)) { changed(); return }
        spawnLoot(coin = false, item = v, from = p)
        save()
    }

    // ---------- upgrades ----------
    /** Coins are summed from scaled doubles; 2.4999999 must still pay for 2.5. */
    private fun canPay(c: Double) = s.coins >= c - 1e-6

    fun buy(k: String) {
        if (isGated(k)) { showTip(Anchor.CardBuy(k), GATE_HINT[k] ?: ""); return }
        val c = cost(k)
        if (s.level(k) >= MAXLV || !canPay(c)) return
        s.coins = maxOf(0.0, s.coins - c)
        s.levelUp(k)
        save()
        ui.burst(ui.center(Anchor.Card(k)), 8)
        changed()
    }

    // ---------- ads (fake) and Mega ----------
    private fun scheduleAd() { nextAd = now + 45000 + (rnd.nextDouble() * 15000).toLong() }

    private fun spawnAd() {
        nextAd = Long.MAX_VALUE
        adFly = AdFly(now)
        changed()
    }

    fun clickAd() {
        if (adFly == null) return
        adFly = null
        // No ad or skipped: the flying ad button comes back later.
        rewardedAd("mega", "Mega tap starts in", failed = { scheduleAd() }) { startMega(); scheduleAd(); maybeX3() }
        changed()
    }

    /** Rewarded ad player; null = the prototype's 3-second countdown (unit tests). */
    var ads: AdPlayer? = null

    /**
     * Shows a rewarded ad and runs [done] only when it was watched to the reward.
     * No ad loaded: a short notice and [failed].
     */
    fun rewardedAd(placement: String, msg: String, failed: () -> Unit = {}, done: () -> Unit) {
        val a = ads ?: return fakeAd(msg, done)
        if (!a.ready()) {
            dialog = Dialog("No ad right now", Icon.Art("ad"), listOf("Please try again in a moment."), buttons = listOf(Btn("OK")))
            failed()
            changed()
            return
        }
        a.show(placement) { ok -> if (ok) done() else failed(); changed() }
    }

    /** Stand-in for a rewarded ad: a 3-second countdown, then the reward. */
    fun fakeAd(msg: String, done: () -> Unit) {
        val c = Countdown(msg, 3, now + 1000, done)
        if (countdown != null) { adQueue.addLast(c); return }
        countdown = c
        drawCountdown()
    }

    private fun drawCountdown() {
        val c = countdown ?: return
        dialog = Dialog("Ad (prototype)", Icon.Art("ad"), listOf("No real ad here. ${c.msg}"), count = c.n)
        changed()
    }

    /** 20% after a Mega ad: a second ad keeps Mega going for a fresh 10 s and doubles every tap. */
    private fun maybeX3() {
        if (rnd.nextDouble() >= 0.2) return
        later(300) {
            showReveal(
                Icon.Text("x2"), "CRAZY MEGA!", "Watch one more ad: Mega tap keeps going<br>and every tap counts <b>x2</b>!", null,
                listOf(
                    Btn("No thanks", BtnStyle.GRAY),
                    Btn("Watch ad") { rewardedAd("crazy_mega", "CRAZY MEGA starts in") { startMega(); x2End = megaEnd } },
                ),
            )
        }
    }

    private fun startMega() { megaEnd = now + 10000; changed() }

    private fun shower() {
        if (mergeOpen || ui.fxCount() > 30) return
        val sv = if (rnd.nextDouble() < .25) rollItem() else 0
        ui.shower(if (sv != 0) itemId(sv) else "coin")
    }

    // ---------- merge board ----------
    private fun emptyCells() = s.board.indices.filter { s.board[it] == 0 }

    private fun anim(i: Int, kind: String) { cellAnims[i] = CellAnim(kind, ++nonce) }

    /** Ad item: a faded copy of a lone item on the board (its missing pair); an ad makes it real. */
    private fun spawnAdItem(): Boolean {
        if (hasAdItem()) return false
        val e = emptyCells()
        if (e.isEmpty()) return false
        val n = HashMap<Int, Int>()
        s.board.forEach { t -> if (t > 0 && t != GIFT_TILE && !isTop(t)) n[t] = (n[t] ?: 0) + 1 }
        val tiers = n.keys.toList()
        if (tiers.isEmpty()) return false
        val lone = tiers.filter { n[it]!! % 2 == 1 }
        val pool = lone.ifEmpty { tiers }
        val t = pool[rnd.nextInt(pool.size)]
        s.board[e[rnd.nextInt(e.size)]] = -t
        return true
    }

    private fun maybeAdItem() {
        if (rnd.nextDouble() < AD_ITEM_CHANCE && spawnAdItem()) { save(); changed() }
    }

    private fun unlockAdItem(i: Int) {
        val t = -s.board[i]
        rewardedAd("ad_item", "Item unlocks in") {
            if (s.board[i] != -t) return@rewardedAd
            s.board[i] = t
            anim(i, "pop")
            save()
            changed()
        }
    }

    /** First Home visit: a gift tile; tapping it gives 3-5 starter items, always a pair. */
    private fun placeFirstGift() {
        if (s.firstGift) return
        val e = emptyCells()
        if (e.isEmpty()) return
        s.firstGift = true
        val mid = 3 * COLS + 2
        val i = if (s.board[mid] == 0) mid else e[rnd.nextInt(e.size)]
        s.board[i] = GIFT_TILE
        anim(i, "spawn")
        save()
    }

    private fun openGiftTile(i: Int) {
        ui.burst(ui.center(Anchor.Cell(i)), 14)
        s.board[i] = 0
        val n = 3 + rnd.nextInt(3)
        val live = liveChains()
        if (live.isNotEmpty()) {
            fun pick() = live[rnd.nextInt(live.size)]
            val c0 = pick()
            for (k in 0 until n) {
                val t = if (k < 2) c0 * 10 + 1 else pick() * 10 + (if (rnd.nextDouble() < .5) 1 else 2)
                if (!placeItem(t)) s.queue.add(t)
            }
        }
        save()
        changed()
    }

    private fun placeItem(v: Int): Boolean {
        val e = emptyCells()
        if (e.isEmpty()) return false
        val i = e[rnd.nextInt(e.size)]
        s.board[i] = v
        anim(i, "spawn")
        return true
    }

    private fun drainQueue() {
        while (s.queue.isNotEmpty() && placeItem(s.queue[0])) s.queue.removeAt(0)
        save()
    }

    fun openMerge() {
        mergeOpen = true
        drainQueue()
        placeFirstGift()
        changed()
    }

    fun closeMerge() {
        mergeOpen = false
        sel = null
        ui.cancelDrag()
        changed()
    }

    fun bagClick() {
        if (s.seenItem) openMerge() else showTip(Anchor.Bag, "Unlocks with your first item")
    }

    /**
     * Finger went down on a cell. Returns true when a drag of that tile may start;
     * gift tiles, ad items and empty cells are handled right here.
     */
    fun cellDown(i: Int): Boolean {
        val t = s.board[i]
        if (t == 0) {
            val sl = sel
            if (sl != null && s.board[sl] > 0) { sel = null; dropOn(sl, i) }
            return false
        }
        if (t == GIFT_TILE) { sel = null; openGiftTile(i); return false }
        if (t < 0) { sel = null; unlockAdItem(i); return false }
        return true
    }

    /** A tile was tapped without dragging: pick it, or merge / move the picked one onto it. */
    fun cellTap(i: Int) {
        val sl = sel
        if (sl != null && sl != i && s.board[sl] > 0) { sel = null; dropOn(sl, i) } else { sel = if (sel == i) null else i; changed() }
    }

    /** A dragged tile was released over [to] (null = outside the board). */
    fun dragEnd(from: Int, to: Int?) {
        sel = null
        if (to != null) dropOn(from, to) else changed()
    }

    fun dropOn(a: Int, b: Int) {
        if (a == b) { changed(); return }
        val ta = s.board[a]
        val tb = s.board[b]
        if (tb == GIFT_TILE || tb < 0) { anim(b, "wiggle"); changed(); return }
        if (tb == 0) {
            s.board[b] = ta; s.board[a] = 0
        } else if (ta == tb) {
            if (isTop(ta)) { anim(b, "wiggle"); changed(); return }
            s.board[a] = 0
            s.board[b] = ta + 1
            anim(b, "pop")
            ui.burst(ui.center(Anchor.Cell(b)), 10)
            if (isTop(ta + 1)) completeChain(vC(ta), b)
            if (mergeOpen && s.queue.isNotEmpty()) drainQueue()
            save()
            changed()
            return
        } else {
            s.board[a] = tb; s.board[b] = ta
        }
        save()
        changed()
    }

    /** A chain reached its last item: it becomes decor and the tap object evolves. */
    private fun completeChain(c: Int, cell: Int) {
        val l = lv()
        val top = l.chains[c].last()
        val from = ui.center(Anchor.Cell(cell))
        if (role(c) == "next") { s.board[cell] = 0; closeMerge(); levelDone(); return }
        if (done(c)) {
            val bonus = barReward() * 5
            s.board[cell] = 0
            s.coins += bonus
            ui.floatText("+$" + fmt(bonus), from)
            ui.fly("coin", from, ui.center(Anchor.CoinIcon), 600, 40f) { ui.bump("coinpill") }
            save()
            return
        }
        setDone(c)
        if (l.kind == "button") s.unlAuto = true
        s.board[cell] = 0
        val fin = allDone()
        save()
        val btn = l.kind == "button"
        showReveal(
            if (btn) Icon.Art("t5") else Icon.Art(top),
            if (btn) "Aura unlocked!" else "New decor!",
            if (btn) "Your button glows now.<br><b>Auto unlocked</b>: your button can tap itself.<br><b>Eggs now drop</b>: merge them in Home to meet a new pet."
            else "${NAMES[top] ?: top} now decorates the main screen · ${doneCount()}/${l.chains.size}",
            from,
            listOf(Btn(if (fin) "Go tap" else "Nice") { if (fin && btn) closeMerge(); checkLevel() }),
        )
    }

    private fun checkLevel() { if (s.phase != "end" && ready() && allDone()) levelDone() }

    private fun eggTap(n: Double) {
        val l = lv()
        val before = eggStage()
        s.egg = min(l.eggGoal.toDouble(), s.egg + n)
        val after = eggStage()
        if (after == before) return
        if (after < 3 && l.kind == "button") return
        val p = ui.center(Anchor.Base)
        ui.burst(p, 12)
        if (after < 3) { ui.floatText("Crack!", p); return }
        save()
        val btn = l.kind == "button"
        showReveal(
            if (btn) Icon.Keycap else Icon.Art(l.pet),
            if (btn) "New button!" else "The egg hatched!",
            if (btn) "Your button turned into a keyboard key!<br>Next: finish its aura, then merge a new egg in Home."
            else "Your ${l.name.lowercase()} is here!<br>Next: finish its decor" + (if (l.roles.contains("next")) ", then merge a new egg in Home." else " in Home."),
            p, listOf(Btn("Play")),
        )
    }

    /** New level: every item left in Home, the bag and on the floor is sold (higher tier = worth more). */
    fun sellHome(): Pair<Int, Double> {
        val r = barReward()
        var n = 0
        var sum = 0.0
        (s.board.toList() + s.queue + s.loot.filter { !it.coin }.map { it.item }).forEach { v ->
            if (v > 0 && v != GIFT_TILE) { n++; sum += r * 0.5 * 2.0.pow(vT(v) - 1) }
        }
        return n to sum
    }

    /** Level done: next object; upgrades, bar and Home reset; coins and total taps kept. */
    private fun levelDone() {
        val l = lv()
        val next = LEVELS.getOrNull(s.stage)
        if (next == null) {
            s.phase = "end"
            save()
            showDialog(Dialog("Level clear!", Icon.Art(l.pet.ifEmpty { "gift" }), listOf("All pets are home. More pets coming soon."), buttons = listOf(Btn("Keep tapping"))))
            return
        }
        val (n, sum) = sellHome()
        newStage(s.stage + 1)
        s.coins += sum
        save()
        showDialog(
            Dialog(
                "Level clear!", Icon.Art("egg0"),
                listOf(
                    "A new egg appeared: a <b>${next.name.lowercase()}</b> is inside.",
                    (if (n > 0) "Home items sold: <b>$n</b> for <b>+$${fmt(sum)}</b>" else "Home is cleared") +
                        "<br>Upgrades reset to <b>Lv 0</b><br>Coins kept: <b>$${fmt(s.coins)}</b>",
                    "Tap the egg ${next.eggGoal} times to hatch it, then make its ${next.chains.size} decor in Home.",
                ),
                buttons = listOf(Btn("Tap the egg")),
            ),
        )
    }

    private fun newStage(n: Int) {
        s.loot.filter { it.coin }.map { it.id }.forEach { collect(it) }
        s.loot.clear()
        s.stage = n
        s.done = mutableListOf()
        s.phase = "merge"
        s.egg = 0.0
        s.board = IntArray(CELLS)
        s.queue = mutableListOf()
        cellAnims.clear()
        s.gain = 0; s.luck = 0; s.auto = 0; s.bar = 0.0; s.fills = 0
        save()
        changed()
    }

    // ---------- dialogs, reveal, tips ----------
    fun showDialog(d: Dialog) { dialog = d; changed() }

    fun dialogButton(b: Btn) {
        dialog = null
        changed()
        b.action?.invoke()
    }

    private fun showReveal(icon: Icon, title: String, sub: String, from: Pos?, btns: List<Btn>) {
        val r = Reveal(++nonce, icon, title, sub, from, btns)
        if (reveal != null) revealQueue.addLast(r) else reveal = r
        changed()
    }

    fun revealButton(b: Btn) {
        reveal = null
        changed()
        b.action?.invoke()
        if (reveal == null) revealQueue.removeFirstOrNull()?.let { reveal = it.copy(nonce = ++nonce) }
    }

    fun showTip(a: Anchor, text: String, icons: List<String> = emptyList()) {
        tip = Tip(a, text, icons, now + 2500)
        changed()
    }

    fun qTip(key: String) = showTip(Anchor.Q(key), QTIP[key] ?: "")

    /** Tap a goal in the Home header: what it gives, or how to unlock it. */
    fun goalTip(c: Int) {
        val g = goals()[c]
        val r = role(c)
        if (!g.lock) { if (r != "next") showTip(Anchor.GoalIcon(c), "Adds +0.5 bonus tap multiplier!"); return }
        showTip(Anchor.GoalIcon(c), if (r == "next") "Complete all decor for eggs!" else if (r == "neck") "Hatch your pet first!" else "Finish the decor before it first!")
    }

    fun multTip() {
        val l = lv()
        val icons = l.chains.indices.filter { role(it) != "next" && done(it) }.map { l.chains[it].last() }
        showTip(Anchor.Tmul, "Each tap multiplied by x${trimNum(decorMul())}!<br>Decors:", icons)
    }

    fun openSettings() {
        showDialog(
            Dialog(
                "Settings", body = listOf("Tap & Merge"),
                buttons = listOf(
                    Btn("Close", BtnStyle.GRAY),
                    Btn("Reset progress", BtnStyle.RED) {
                        showDialog(Dialog("Reset?", body = listOf("All progress will be erased."), buttons = listOf(Btn("Cancel", BtnStyle.GRAY), Btn("Yes, reset", BtnStyle.RED) { resetAll() })))
                    },
                ),
            ),
        )
    }

    fun resetAll() {
        store.clear()
        s = State()
        megaEnd = 0; x2End = 0; tapTimes.clear(); sessTaps = 0.0
        countdown = null; adQueue.clear(); revealQueue.clear(); timers.clear(); cellAnims.clear(); lootId = 0
        closeMerge()
        save()
        changed()
    }

    /** Back press: closes the top layer. Returns false when there was nothing to close. */
    fun back(): Boolean {
        if (reveal != null || countdown != null) return true
        if (dialog != null) { dialog = null; changed(); return true }
        if (mergeOpen) { closeMerge(); return true }
        return false
    }

    // ---------- main loop ----------
    fun frame(t: Long) {
        if (lastT < 0) lastT = t
        val dt = min(0.1, (t - lastT) / 1000.0)
        lastT = t
        now = t

        timers.filter { it.first <= t }.also { due -> timers.removeAll(due) }.forEach { it.second() }

        countdown?.let { c ->
            if (t >= c.nextAt) {
                c.n--
                // Back from the background: keep counting real seconds instead of catching up at once.
                c.nextAt = maxOf(c.nextAt + 1000, t + 500)
                if (c.n <= 0) {
                    countdown = null; dialog = null; changed(); c.done()
                    adQueue.removeFirstOrNull()?.let { n -> n.nextAt = now + 1000; countdown = n; drawCountdown() }
                } else drawCountdown()
            }
        }

        val mega = megaOn()
        val rate = if (mega) 15.0 else autoRate()
        if (rate > 0 && dialog == null && reveal == null) {
            autoAcc += dt * rate
            var n = 0
            while (autoAcc >= 1 && n < 6 && dialog == null && reveal == null) { autoAcc -= 1; tap(); n++ }
            if (n > 0) ui.press()
            if (autoAcc > 6) autoAcc = 0.0
        }
        if (mega) {
            showerT -= dt
            if (showerT <= 0) { showerT = 0.12; shower() }
        }
        // Mega/x2 labels change once a second; redraw the screen only then.
        val bk = if (mega || x2On()) megaLabel() + "|" + boostLabel() else ""
        if (bk != boostKey) { boostKey = bk; version++ }

        adFly?.let { if (t >= it.start + it.dur) { adFly = null; scheduleAd(); changed() } }
        tip?.let { if (t >= it.until) { tip = null; changed() } }

        if (t - lastUi > 250) {
            lastUi = t
            while (tapTimes.isNotEmpty() && t - tapTimes.first() > 3000) tapTimes.removeFirst()
            val w = wall()
            s.loot.filter { it.coin && it.exp in 1 until w }.map { it.id }.forEach { collect(it) }
            val tps = tapTimes.size / 3.0
            if (tps != tapsPerSec) { tapsPerSec = tps; version++ }
        }
        if (t >= nextAd && !mergeOpen && dialog == null && reveal == null && !mega) spawnAd()
        if (dirty && t - lastSave > 2000) save()
    }

    companion object {
        private val UNITS = listOf(1e3 to "k", 1e6 to "M", 1e9 to "B", 1e12 to "T", 1e15 to "Q")

        fun fmt(n: Double): String {
            if (n < 100) return String.format(Locale.US, "%.2f", n)
            if (n < 10000) return n.toLong().toString()
            var i = UNITS.indexOfLast { n >= it.first }
            // 999,960 would print "1000.0k": move up a unit when rounding reaches 1000.
            fun shown(i: Int) = String.format(Locale.US, if (i == 0) "%.1f" else "%.2f", n / UNITS[i].first)
            if (i < UNITS.lastIndex && shown(i).toDouble() >= 1000) i++
            return shown(i) + UNITS[i].second
        }

        /** 1.5 -> "1.5", 2.0 -> "2", 0.75 -> "0.75". */
        fun trimNum(n: Double): String {
            val r = (n * 100).roundToInt() / 100.0
            return if (r == r.toLong().toDouble()) r.toLong().toString() else r.toString()
        }
    }
}
