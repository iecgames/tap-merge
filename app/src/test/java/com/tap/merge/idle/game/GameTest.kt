package com.tap.merge.idle.game

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

class GameTest {
    private fun game(seed: Int = 1): Game = Game(Random(seed)).also { it.start(0) }

    /** Runs frames for [ms] so scheduled spawns land. */
    private fun Game.run(ms: Long) { var t = now; val end = now + ms; while (t < end) { t += 16; frame(t) } }

    @Test fun coinSplitAddsUpToReward() {
        val g = game()
        for (v in listOf(0.05, 0.9, 1.234, 7.5, 33.0, 120.0, 999.0)) {
            val coins = g.coinSplit(v)
            assertTrue(coins.size in 1..7)
            assertEquals(v, coins.sumOf { it.v }, 1e-9)
        }
    }

    @Test fun costsFollowTheCurve() {
        val g = game()
        assertEquals(2.5, g.cost("gain"), 1e-9)
        assertEquals(4.0, g.cost("luck"), 1e-9)
        assertEquals(15.0, g.cost("auto"), 1e-9)
        g.s.gain = 1
        assertEquals(3.5, g.cost("gain"), 1e-9)
    }

    @Test fun fmtMatchesPrototype() {
        assertEquals("0.90", Game.fmt(0.9))
        assertEquals("150", Game.fmt(150.7))
        assertEquals("12.3k", Game.fmt(12345.0))
        assertEquals("1.50M", Game.fmt(1_500_000.0))
        assertEquals("1.00M", Game.fmt(999_960.0))
        assertEquals("1.20B", Game.fmt(1.2e9))
        assertEquals("3.00T", Game.fmt(3e12))
    }

    @Test fun fillingTheBarDropsCoinsWorthTheReward() {
        val g = game()
        val reward = g.barReward()
        repeat(g.barMax()) { g.tap() }
        assertEquals(1, g.s.fills)
        g.run(1000)
        val coins = g.s.loot.filter { it.coin }
        assertTrue(coins.isNotEmpty())
        assertEquals(reward, coins.sumOf { it.value }, 1e-9)
        coins.forEach { g.collect(it.id) }
        assertEquals(reward, g.s.coins, 1e-9)
    }

    @Test fun firstItemNeedsGain3AndTenFills() {
        val g = game()
        g.s.gain = 3
        repeat(FIRST_ITEM_FILLS) { repeat(g.barMax()) { g.tap() } }
        g.run(1000)
        val item = g.s.loot.single { !it.coin }
        assertEquals(1, item.item) // chain 0, tier 1
        g.collect(item.id)
        assertTrue(g.s.seenItem)
        assertTrue(g.s.unlLuck)
        assertNotNull(g.reveal)
    }

    @Test fun buttonLevelChainsUnlockInOrder() {
        val g = game()
        assertEquals(listOf(0), g.liveChains())
        g.s.done = mutableListOf(true)
        assertEquals(listOf(0, 1), g.liveChains())
    }

    @Test fun neckChainWaitsForTheHatch() {
        val g = game()
        g.s.stage = 2
        g.s.done = mutableListOf(true, true)
        assertEquals(listOf(0, 1), g.liveChains())
        g.s.egg = LEVELS[1].eggGoal.toDouble()
        assertEquals(listOf(0, 1, 2), g.liveChains())
    }

    @Test fun mergingTwoEqualTilesMakesTheNextTier() {
        val g = game()
        g.s.board[0] = 1; g.s.board[1] = 1
        g.dropOn(0, 1)
        assertEquals(0, g.s.board[0])
        assertEquals(2, g.s.board[1])
    }

    @Test fun differentTilesSwap() {
        val g = game()
        g.s.board[0] = 1; g.s.board[1] = 2
        g.dropOn(0, 1)
        assertEquals(2, g.s.board[0])
        assertEquals(1, g.s.board[1])
    }

    @Test fun finishingTheAuraUnlocksAutoAndDecorMultiplier() {
        val g = game()
        g.s.board[0] = 4; g.s.board[1] = 4
        g.dropOn(0, 1)
        assertTrue(g.done(0))
        assertTrue(g.s.unlAuto)
        assertEquals(0, g.s.board[1]) // final item became decor
        assertEquals(1.5, g.decorMul(), 1e-9)
        assertEquals("Aura unlocked!", g.reveal?.title)
    }

    @Test fun mergingTheLastEggStartsTheNextLevelAndSellsHome() {
        val g = game()
        g.s.done = mutableListOf(true)
        g.s.gain = 5
        g.s.board[10] = 3 // a leftover item, sold
        g.s.board[0] = 14; g.s.board[1] = 14 // ne4 + ne4 -> egg0 (top of the egg chain)
        g.dropOn(0, 1)
        assertEquals(2, g.s.stage)
        assertEquals(0, g.s.gain)
        assertTrue(g.s.board.all { it == 0 })
        assertTrue(g.s.coins > 0)
        assertEquals("Level clear!", g.dialog?.title)
    }

    @Test fun petEggHatchesAtItsGoal() {
        val g = game()
        g.s.stage = 2
        assertEquals("egg0", g.stageArt().first)
        repeat(LEVELS[1].eggGoal) { g.tap() }
        assertTrue(g.ready())
        assertEquals("puppy", g.stageArt().first)
        assertEquals("The egg hatched!", g.reveal?.title)
    }

    @Test fun comboSpriteFollowsBedAndCollar() {
        val g = game()
        g.s.stage = 2
        g.s.done = mutableListOf(true)
        assertEquals("pegg0_c", g.comboId())
        g.s.egg = 900.0
        assertEquals("pup_c", g.comboId())
        g.s.done = mutableListOf(true, true, true)
        assertEquals("pup_cc", g.comboId())
    }

    @Test fun gatedUpgradeShowsHintInsteadOfBuying() {
        val g = game()
        g.s.coins = 1000.0
        g.buy("luck")
        assertEquals(0, g.s.luck)
        assertEquals("Find your first item", g.tip?.text)
        g.buy("gain")
        assertEquals(1, g.s.gain)
    }

    @Test fun fakeAdPaysAfterCountdown() {
        val g = game()
        var paid = false
        g.fakeAd("test") { paid = true }
        assertNotNull(g.dialog)
        g.run(3100)
        assertTrue(paid)
        assertNull(g.dialog)
    }

    @Test fun autoTapsWhileIdle() {
        val g = game()
        g.s.auto = 1
        g.run(4000)
        assertTrue(g.sessTaps >= 1.0)
    }

    @Test fun coinsOnTheFloorAutoCollect() {
        var clock = 0L
        val g = Game(Random(3), wall = { clock }).also { it.start(0) }
        repeat(g.barMax()) { g.tap() }
        g.run(1000)
        assertTrue(g.s.loot.isNotEmpty())
        clock = 31_000
        g.run(600)
        assertTrue(g.s.loot.isEmpty())
        assertTrue(g.s.coins > 0)
    }

    @Test fun badgeShowsForHighTierPairs() {
        val g = game()
        g.s.seenItem = true
        g.s.board[0] = 1; g.s.board[1] = 1
        assertNull(g.badge()) // tier 1 < highTier(3) on a 5-long chain
        g.s.board[0] = 3; g.s.board[1] = 3
        assertFalse(g.badge()!!)
    }

    @Test fun normalizeDropsItemsOutsideTheLevel() {
        val st = State().apply {
            board[0] = 11; board[1] = 95; board[2] = GIFT_TILE; board[3] = -11
            queue.add(87); queue.add(12)
            firstDrop = true
        }
        st.normalize()
        assertEquals(11, st.board[0]); assertEquals(0, st.board[1]); assertEquals(GIFT_TILE, st.board[2]); assertEquals(-11, st.board[3])
        assertEquals(listOf(12), st.queue)
    }

    @Test fun lostFirstItemIsGivenAgain() {
        val st = State().apply { firstDrop = true }
        st.normalize()
        assertEquals(false, st.firstDrop)
    }
}
