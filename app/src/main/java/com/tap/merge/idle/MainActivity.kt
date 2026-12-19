package com.tap.merge.idle

import android.content.Context
import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.tap.merge.idle.ads.MaxAds
import com.tap.merge.idle.game.CELLS
import com.tap.merge.idle.game.Game
import com.tap.merge.idle.game.Loot
import com.tap.merge.idle.game.State
import com.tap.merge.idle.game.Store
import com.tap.merge.idle.ui.Bridge
import com.tap.merge.idle.ui.GameApp
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : ComponentActivity() {
    private lateinit var game: Game

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // The game background is always light: keep dark status/nav icons even in system dark mode.
        val bars = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        enableEdgeToEdge(bars, bars)
        val bridge = Bridge()
        game = Game(store = PrefsStore(this)).also {
            it.ui = bridge
            it.ads = MaxAds(this).also { ads -> ads.start() }
            it.start(System.nanoTime() / 1_000_000)
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (!game.back()) { isEnabled = false; onBackPressedDispatcher.onBackPressed(); isEnabled = true }
            }
        })
        setContent { GameApp(game, bridge) }
    }

    override fun onPause() {
        super.onPause()
        game.save()
    }
}

/** Saves the state as one JSON string in SharedPreferences. */
class PrefsStore(ctx: Context) : Store {
    private val prefs = ctx.getSharedPreferences("tapmerge", Context.MODE_PRIVATE)
    private val key = "tapmerge.v3"

    override fun save(s: State) {
        val o = JSONObject()
            .put("coins", s.coins).put("gems", s.gems).put("gain", s.gain).put("luck", s.luck).put("auto", s.auto)
            .put("stage", s.stage).put("done", JSONArray(s.done)).put("phase", s.phase).put("egg", s.egg)
            .put("board", JSONArray(s.board.toList())).put("queue", JSONArray(s.queue))
            .put("taps", s.taps).put("bar", s.bar).put("fills", s.fills)
            .put("seenItem", s.seenItem).put("firstGift", s.firstGift).put("firstDrop", s.firstDrop)
            .put("unlLuck", s.unlLuck).put("unlAuto", s.unlAuto)
            .put("loot", JSONArray(s.loot.map {
                JSONObject().put("id", it.id).put("coin", it.coin).put("value", it.value).put("item", it.item)
                    .put("x", it.x.toDouble()).put("y", it.y.toDouble()).put("cid", it.cid).put("exp", it.exp)
            }))
        prefs.edit().putString(key, o.toString()).apply()
    }

    override fun load(): State? {
        val raw = prefs.getString(key, null) ?: return null
        return try {
            parse(raw)
        } catch (e: Exception) {
            // Keep the unreadable save next to the new one instead of losing it on the next save.
            prefs.edit().putString("$key.broken", raw).apply()
            null
        }
    }

    private fun parse(raw: String): State =
        run {
            val o = JSONObject(raw)
            fun ints(name: String) = o.optJSONArray(name)?.let { a -> List(a.length()) { a.optInt(it) } } ?: emptyList()
            State().apply {
                coins = o.optDouble("coins", 0.0); gems = o.optInt("gems"); gain = o.optInt("gain"); luck = o.optInt("luck"); auto = o.optInt("auto")
                stage = o.optInt("stage", 1)
                done = o.optJSONArray("done")?.let { a -> MutableList(a.length()) { a.optBoolean(it) } } ?: mutableListOf()
                phase = o.optString("phase", "merge"); egg = o.optDouble("egg", 0.0)
                board = ints("board").let { l -> IntArray(CELLS) { l.getOrElse(it) { 0 } } }
                queue = ints("queue").toMutableList()
                taps = o.optDouble("taps", 0.0); bar = o.optDouble("bar", 0.0); fills = o.optInt("fills")
                seenItem = o.optBoolean("seenItem"); firstGift = o.optBoolean("firstGift"); firstDrop = o.optBoolean("firstDrop")
                unlLuck = o.optBoolean("unlLuck"); unlAuto = o.optBoolean("unlAuto")
                loot = o.optJSONArray("loot")?.let { a ->
                    (0 until a.length()).mapNotNull { i ->
                        val l = a.optJSONObject(i) ?: return@mapNotNull null
                        Loot(
                            l.optInt("id"), l.optBoolean("coin"), l.optDouble("value", 0.0), l.optInt("item"),
                            l.optDouble("x").toFloat(), l.optDouble("y").toFloat(), l.optString("cid", "cs1"), l.optLong("exp"),
                        )
                    }.toMutableList()
                } ?: mutableListOf()
            }
        }

    override fun clear() { prefs.edit().remove(key).apply() }
}
