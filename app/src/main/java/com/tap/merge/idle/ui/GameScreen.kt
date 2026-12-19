package com.tap.merge.idle.ui

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableIntState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.changedToDown
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import com.tap.merge.idle.game.Anchor
import com.tap.merge.idle.game.Game
import com.tap.merge.idle.game.Loot
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.roundToInt

val LocalGame = staticCompositionLocalOf<Game> { error("no game") }
val LocalBridge = staticCompositionLocalOf<Bridge> { error("no bridge") }
val LocalRev = staticCompositionLocalOf<MutableIntState> { error("no rev") }

/** Reads the game version so the caller recomposes whenever the game changes. */
@Composable
fun rev(): Int = LocalRev.current.intValue

/** Records this element's on-screen rect for [Anchor] lookups. */
fun Modifier.anchor(b: Bridge, a: Anchor) = onGloballyPositioned { b.rects[a] = it.boundsInRoot() }

/** Like CSS margin-top: negative, pulls the element (and everything after it) up. */
fun Modifier.pullUp(d: Dp) = layout { m, c ->
    val p = m.measure(c)
    val dy = d.roundToPx()
    layout(p.width, (p.height - dy).coerceAtLeast(0)) { p.place(0, -dy) }
}

/** Text with a navy outline, like the prototype's stroked labels. */
@Composable
fun OutlinedText(text: String, style: TextStyle, modifier: Modifier = Modifier, stroke: Float = 5f) {
    Box(modifier) {
        BasicText(text, style = style.copy(color = Navy, drawStyle = Stroke(stroke), shadow = null), maxLines = 2)
        BasicText(text, style = style.copy(shadow = null), maxLines = 2)
    }
}

@Composable
fun GameApp(game: Game, bridge: Bridge) {
    val rev = remember { androidx.compose.runtime.mutableIntStateOf(0) }
    bridge.density = LocalDensity.current.density
    LaunchedEffect(Unit) {
        while (true) {
            withFrameMillis { t ->
                game.frame(t)
                bridge.frame(t)
                rev.intValue = game.version
            }
        }
    }
    // Text sits in fixed-height pills and buttons: allow large system fonts only up to 1.15x.
    val d = LocalDensity.current
    val capped = androidx.compose.ui.unit.Density(d.density, d.fontScale.coerceAtMost(1.15f))
    CompositionLocalProvider(LocalGame provides game, LocalBridge provides bridge, LocalRev provides rev, LocalDensity provides capped) {
        Box(Modifier.fillMaxSize().background(Color(0xFFD9D3F5))) {
            Box(Modifier.fillMaxSize().safeDrawingPadding()) {
                AppColumn(Modifier.align(Alignment.TopCenter))
            }
            FxLayer()
            TipLayer()
        }
    }
}

@Composable
private fun AppColumn(modifier: Modifier) {
    val game = LocalGame.current
    val b = LocalBridge.current
    BoxWithConstraints(
        modifier
            .fillMaxHeight()
            .widthIn(max = 430.dp)
            .fillMaxWidth()
            .clipToBounds()
            .drawBehind {
                drawRect(
                    Brush.radialGradient(
                        0f to Color.White, .45f to Color(0xFFF4F0FF), 1f to Color(0xFFE6E0FB),
                        center = Offset(size.width / 2, size.height * .38f), radius = size.width * 1.2f,
                    ),
                )
            }
            .onGloballyPositioned { b.appRect = it.boundsInRoot() }
            .pointerInput(Unit) {
                // Slide a finger across the floor to sweep up every pickup it touches.
                awaitPointerEventScope {
                    while (true) {
                        val e = awaitPointerEvent(PointerEventPass.Initial)
                        e.changes.forEach { c ->
                            if (c.pressed) game.sweepAt((b.appRect.left + c.position.x) / b.density, (b.appRect.top + c.position.y) / b.density)
                        }
                    }
                }
            },
    ) {
        val appW = maxWidth
        val appH = maxHeight
        Column(Modifier.fillMaxSize()) {
            TopBar()
            GoalBar()
            Stats()
            BagRow()
            StageArea(Modifier.weight(1f).fillMaxWidth(), min(min(300.dp, appW * .78f), appH * .44f))
            Cards()
        }
        AdButton(appW, appH)
        MergePanel(appH)
        DialogLayer()
        RevealLayer(appW)
    }
}

// ---------- top bar ----------
@Composable
private fun TopBar() {
    val game = LocalGame.current
    val b = LocalBridge.current
    rev()
    Row(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 10.dp, bottom = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Chunky(
            Modifier.height(34.dp).widthIn(min = 96.dp).graphicsLayer { val s = b.bumpScale("coinpill", 300, 1.14f); scaleX = s; scaleY = s },
            shape = RoundedCornerShape(20.dp), brush = Brush.verticalGradient(listOf(Color(0xFFFFE88A), Color(0xFFFFC83A))), shadowY = 3.dp,
        ) {
            Row(Modifier.padding(start = 6.dp, end = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Art("coin", Modifier.size(24.dp).anchor(b, Anchor.CoinIcon))
                Spacer(Modifier.size(4.dp))
                BasicText("$" + Game.fmt(game.s.coins), style = txt(18.sp))
            }
        }
        Chunky(
            Modifier.height(34.dp), shape = RoundedCornerShape(20.dp),
            brush = Brush.verticalGradient(listOf(Color(0xFF8FD0FF), Color(0xFF3B9BF0))), shadowY = 3.dp,
        ) {
            Row(Modifier.padding(start = 6.dp, end = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Art("gem", Modifier.size(24.dp))
                Spacer(Modifier.size(4.dp))
                OutlinedText(game.s.gems.toString(), txt(18.sp, color = Color.White), stroke = 4f)
                Spacer(Modifier.size(4.dp))
                Box(Modifier.size(20.dp).clip(CircleShape).background(Color(0xFF7BE04A)).border(2.dp, Navy, CircleShape), contentAlignment = Alignment.Center) {
                    BasicText("+", style = txt(14.sp))
                }
            }
        }
        Spacer(Modifier.weight(1f))
        Chunky(Modifier.size(40.dp).tap { game.openSettings() }, shape = CircleShape, brush = Brush.verticalGradient(listOf(Color.White, Color(0xFFCFD6F2))), shadowY = 3.dp) {
            Art("gear", Modifier.size(25.dp))
        }
    }
}

// ---------- goal bar ----------
@Composable
private fun GoalBar() {
    val game = LocalGame.current
    val b = LocalBridge.current
    rev()
    val m = game.barMax()
    val bar = minOf(m.toDouble(), game.s.bar)
    val mul = game.decorMul()
    Box(
        Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp, top = 6.dp).height(28.dp)
            .graphicsLayer { val s = b.bumpScale("goal", 500, 1.07f); scaleX = s; scaleY = s },
    ) {
        Box(
            Modifier.fillMaxWidth().height(28.dp).clip(RoundedCornerShape(16.dp)).background(Navy)
                .border(3.dp, Navy, RoundedCornerShape(16.dp)).anchor(b, Anchor.GoalBar),
        ) {
            Box(
                Modifier.fillMaxHeight().fillMaxWidth((bar / m).toFloat().coerceIn(0f, 1f))
                    .clip(RoundedCornerShape(topEnd = 12.dp, bottomEnd = 12.dp))
                    .background(Brush.verticalGradient(listOf(Color(0xFF7FD0FF), Color(0xFF2A8CFF), Color(0xFF1A6FE0)))),
            )
            OutlinedText("${bar.toInt()} / $m", txt(15.sp, color = Color.White), Modifier.align(Alignment.Center), stroke = 3f)
        }
        if (mul > 1) {
            Chunky(
                // Sits over the bar end like the prototype's absolute badge: taller than the row, takes no space.
                Modifier.align(Alignment.CenterEnd).offset(x = 6.dp).wrapContentHeight(unbounded = true).height(40.dp).widthIn(min = 52.dp)
                    .graphicsLayer { val s = b.bumpScale("tmul", 400, 1.14f); scaleX = s; scaleY = s }
                    .anchor(b, Anchor.Tmul)
                    .tap { game.multTip() },
                shape = RoundedCornerShape(14.dp), brush = Brush.verticalGradient(listOf(Color(0xFFFFE88A), Color(0xFFFFC83A))), shadowY = 3.dp,
            ) {
                BasicText("x" + Game.trimNum(mul), style = txt(17.sp), modifier = Modifier.padding(horizontal = 9.dp))
            }
        }
    }
}

private val grouping = NumberFormat.getIntegerInstance(Locale.US)

@Composable
private fun Stats() {
    val game = LocalGame.current
    val b = LocalBridge.current
    rev()
    Column(Modifier.fillMaxWidth().padding(top = 4.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        BasicText(
            grouping.format(game.sessTaps.toLong()), style = txt(26.sp),
            modifier = Modifier.height(30.dp).graphicsLayer { val s = b.bumpScale("total", 220, 1.25f); scaleX = s; scaleY = s },
        )
        BasicText(Game.trimNum((game.tapsPerSec * 10).roundToInt() / 10.0) + " taps/sec", style = txt(13.sp, 600, Navy.copy(alpha = .75f)))
    }
}

// ---------- Home button row ----------
@Composable
private fun QButton(size: Dp, fontSize: Int, modifier: Modifier, onClick: () -> Unit) {
    Chunky(
        modifier.size(size).tap { onClick() }, shape = CircleShape,
        brush = Brush.verticalGradient(listOf(Color(0xFFD9CCFF), Color(0xFF9A82EE))), shadowY = 3.dp,
    ) { OutlinedText("?", txt(fontSize.sp, color = Color.White), stroke = 3f) }
}

@Composable
private fun BagRow() {
    val game = LocalGame.current
    val b = LocalBridge.current
    rev()
    val badge = game.badge()
    Box(Modifier.fillMaxWidth().pullUp(30.dp).padding(horizontal = 14.dp).zIndex(2f)) {
        Chunky(
            Modifier.size(62.dp).anchor(b, Anchor.Bag).tap { game.bagClick() },
            shape = RoundedCornerShape(20.dp),
        ) {
            Art("home", Modifier.size(40.dp), grayscale = !game.s.seenItem, alpha = if (game.s.seenItem) 1f else .55f)
        }
        if (badge != null) {
            Box(
                Modifier.offset(x = 46.dp, y = (-8).dp).size(24.dp)
                    .graphicsLayer { val s = b.bumpScale("badge", 300, 1.14f); scaleX = s; scaleY = s }
                    .clip(RoundedCornerShape(12.dp)).background(if (badge) AdRed else Color(0xFF2A8CFF))
                    .border(3.dp, Navy, RoundedCornerShape(12.dp)),
                contentAlignment = Alignment.Center,
            ) { BasicText("!", style = txt(13.sp, color = Color.White)) }
        }
        if (!game.s.seenItem) QButton(34.dp, 20, Modifier.offset(x = 58.dp, y = (-8).dp).anchor(b, Anchor.Q("home"))) { game.qTip("home") }
        if (game.lv().pet == "kitty") {
            QButton(62.dp, 42, Modifier.offset(y = 72.dp).anchor(b, Anchor.Q("f1"))) { game.qTip("f1") }
            QButton(62.dp, 42, Modifier.align(Alignment.TopEnd).anchor(b, Anchor.Q("f2"))) { game.qTip("f2") }
        }
    }
}

// ---------- stage ----------
/** The rotating sun rays behind the tap object and in the reveal. */
fun DrawScope.rays(color: Color, rot: Float, solidTo: Float, fadeTo: Float) {
    val r = size.minDimension / 2
    val brush = Brush.radialGradient(0f to color, solidTo to color, fadeTo to color.copy(alpha = 0f), center = center, radius = r)
    rotate(rot) {
        for (i in 0 until 20) drawArc(brush, i * 18f, 9f, true)
    }
}

@Composable
private fun StageArea(modifier: Modifier, maxStage: Dp) {
    val game = LocalGame.current
    val b = LocalBridge.current
    rev()
    val inf = rememberInfiniteTransition(label = "stage")
    val slow by inf.animateFloat(0f, 360f, infiniteRepeatable(tween(40000, easing = LinearEasing)), label = "rays")
    val fast by inf.animateFloat(0f, 360f, infiniteRepeatable(tween(6000, easing = LinearEasing)), label = "mega")
    // Read only in the draw phase (LootPick), so the bobbing does not recompose the stage every frame.
    val bob = inf.animateFloat(0f, 0f, infiniteRepeatable(keyframes { durationMillis = 2000; -4f at 1000 }, RepeatMode.Restart), label = "bob")
    val mega = game.megaOn()
    BoxWithConstraints(modifier) {
        // Small phones: fit the stage and the 36dp chip row into the space the other rows leave.
        val stageSize = minOf(maxStage, maxHeight - 36.dp).coerceAtLeast(120.dp)
        Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
            Box(
                Modifier.size(stageSize).onGloballyPositioned { b.stageRect = it.boundsInRoot() }
                    .pointerInput(Unit) {
                        awaitPointerEventScope {
                            while (true) {
                                val e = awaitPointerEvent()
                                e.changes.forEach { if (it.changedToDown()) { game.tap(); b.press() } }
                            }
                        }
                    },
                contentAlignment = Alignment.Center,
            ) {
                if (!game.auraHidden()) {
                    Canvas(Modifier.size(stageSize * 1.16f)) {
                        if (mega) rays(Color(0xF2FF9628), fast, .54f, .99f) else rays(Color(0xBFFFD646), slow, .54f, .99f)
                    }
                }
                StageObject(stageSize, mega)
                game.decor().forEach { d ->
                    val sz = stageSize * d.s * 1.25f
                    Art(d.art, Modifier.align(Alignment.TopStart).offset(stageSize * (d.x / 100f) - sz / 2, stageSize * (d.y / 100f) - sz / 2).size(sz))
                }
            }
            Row(Modifier.padding(top = 8.dp).height(28.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                if (mega) Chip(game.megaLabel())
                game.boostLabel()?.let { Chip(it) }
            }
        }
        // floor pickups
        Box(Modifier.fillMaxSize().onGloballyPositioned { b.lootRect = it.boundsInRoot() }) {
            game.s.loot.forEach { o -> LootPick(o) { bob.value } }
        }
    }
}

@Composable
private fun Chip(text: String) {
    val inf = rememberInfiniteTransition(label = "chip")
    val s by inf.animateFloat(1f, 1f, infiniteRepeatable(keyframes { durationMillis = 600; 1.14f at 300 }), label = "chipbump")
    Box(
        Modifier.graphicsLayer { scaleX = s; scaleY = s }.height(26.dp).clip(RoundedCornerShape(14.dp))
            .background(Brush.verticalGradient(listOf(Color(0xFFFFB347), Color(0xFFFF7A1F)))).border(2.dp, Navy, RoundedCornerShape(14.dp))
            .padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) { OutlinedText(text, txt(14.sp, 600, Color.White), stroke = 3f) }
}

@Composable
private fun StageObject(stageSize: Dp, mega: Boolean) {
    val game = LocalGame.current
    val b = LocalBridge.current
    rev() // the sprite changes with finished sets (bed/collar combos); the parameters alone don't
    val (art, combo) = game.stageArt()
    val base = stageSize * .72f
    Box(Modifier.size(base).anchor(b, Anchor.Base), contentAlignment = Alignment.Center) {
        if (mega) {
            Box(
                Modifier.size(base * 1.3f).background(
                    Brush.radialGradient(listOf(Color(0xD9FFAA28), Color(0x99FFC83C), Color.Transparent)), CircleShape,
                ),
            )
        }
        val sz = base * (if (combo) 1.25f else 1.22f)
        Art(
            art,
            Modifier.size(sz).offset(y = if (combo) -base * .06f else 0.dp).graphicsLayer {
                val pressed = b.time.longValue < b.pressUntil
                scaleX = if (pressed) 1.06f else 1f
                scaleY = if (pressed) .86f else 1f
                transformOrigin = TransformOrigin(.5f, .9f)
            },
        )
    }
}

@Composable
private fun LootPick(o: Loot, bob: () -> Float) {
    val game = LocalGame.current
    val b = LocalBridge.current
    val half = if (o.coin) 17.dp else 19.dp
    Box(
        Modifier.offset(o.x.dp - half, o.y.dp - half).size(half * 2)
            .graphicsLayer {
                // The whole pickup bobs, frame and icon together.
                translationY = bob() * density
                val a = b.lootAnims[o.id]
                if (a != null) {
                    val og = game.lootCenter(o)
                    val dx = (a.from.x - og.x) * density
                    val dy = (a.from.y - og.y) * density
                    val p = EaseLoot.transform(((b.time.longValue - a.start).toFloat() / a.dur).coerceIn(0f, 1f))
                    if (p < .5f) {
                        val q = p / .5f
                        translationX = dx + (dx * .4f - dx) * q
                        translationY += dy + (dy * .4f - 60 * density - dy) * q
                        val s = .4f + (1.15f - .4f) * q; scaleX = s; scaleY = s
                    } else {
                        val q = (p - .5f) / .5f
                        translationX = dx * .4f * (1 - q)
                        translationY += (dy * .4f - 60 * density) * (1 - q)
                        val s = 1.15f + (1f - 1.15f) * q; scaleX = s; scaleY = s
                    }
                }
            }
            .then(
                if (o.coin) Modifier else Modifier.clip(RoundedCornerShape(11.dp)).background(Color.White.copy(alpha = .8f)).border(2.dp, Navy, RoundedCornerShape(11.dp)),
            ),
        contentAlignment = Alignment.Center,
    ) {
        Art(if (o.coin) o.cid else game.itemId(o.item), Modifier.size(if (o.coin) 25.dp else 27.dp))
    }
}

// ---------- upgrade cards ----------
@Composable
private fun Cards() {
    val game = LocalGame.current
    val b = LocalBridge.current
    rev()
    Row(Modifier.fillMaxWidth().padding(start = 10.dp, end = 10.dp, top = 6.dp, bottom = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        game.cards().forEach { c ->
            Box(Modifier.weight(1f).anchor(b, Anchor.Card(c.k))) {
                Chunky(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp), brush = Brush.verticalGradient(listOf(Color.White, Color.White))) {
                    Column(Modifier.fillMaxWidth().padding(start = 6.dp, end = 6.dp, top = 15.dp, bottom = 5.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Box(Modifier.height(36.dp), contentAlignment = Alignment.Center) {
                            Art(if (c.locked) "lock" else c.k, Modifier.size(36.dp), grayscale = c.locked)
                        }
                        BasicText(com.tap.merge.idle.game.UPGRADE_NAMES[c.k] ?: c.k, style = txt(16.sp))
                        Box(Modifier.height(26.dp), contentAlignment = Alignment.Center) {
                            BasicText(c.effect, style = txt(11.sp, 500, Navy.copy(alpha = .8f)), maxLines = 2)
                        }
                        Nudge(c.nudge, Modifier.padding(top = 6.dp)) {
                            BuyButton(c.label, Modifier.fillMaxWidth().height(34.dp).anchor(b, Anchor.CardBuy(c.k)), off = c.off) { game.buy(c.k) }
                        }
                    }
                }
                Box(
                    Modifier.offset(x = (-3).dp, y = (-3).dp).clip(RoundedCornerShape(topStart = 14.dp, bottomEnd = 12.dp)).background(Navy)
                        .padding(start = 10.dp, end = 10.dp, top = 1.dp, bottom = 2.dp),
                ) { BasicText(if (c.locked) "Locked" else "Lv ${c.lv}", style = txt(12.sp, color = Color.White)) }
                if (c.gated) QButton(28.dp, 16, Modifier.align(Alignment.TopEnd).offset(x = 6.dp, y = (-10).dp).anchor(b, Anchor.Q(c.k))) { game.qTip(c.k) }
            }
        }
    }
}

/** The "tap me" wiggle on things that want attention. */
@Composable
fun Nudge(on: Boolean, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    if (!on) { Box(modifier) { content() }; return }
    val inf = rememberInfiniteTransition(label = "nudge")
    val p by inf.animateFloat(0f, 1f, infiniteRepeatable(tween(1100, easing = LinearEasing)), label = "p")
    Box(
        modifier.graphicsLayer {
            val (s, r) = when {
                p < .15f -> (1 + .08f * p / .15f) to (-8f * p / .15f)
                p < .30f -> 1.08f to (-8f + 16f * (p - .15f) / .15f)
                p < .45f -> (1.08f - .08f * (p - .3f) / .15f) to (8f - 8f * (p - .3f) / .15f)
                else -> 1f to 0f
            }
            scaleX = s; scaleY = s; rotationZ = r
        },
    ) { content() }
}

// ---------- flying ad button ----------
@Composable
private fun AdButton(appW: Dp, appH: Dp) {
    val game = LocalGame.current
    val b = LocalBridge.current
    rev()
    val ad = game.adFly ?: return
    Box(
        Modifier.offset(y = appH * .34f).size(64.dp)
            .graphicsLayer {
                val p = ((b.time.longValue - ad.start).toFloat() / ad.dur).coerceIn(0f, 1f)
                val w = appW.toPx()
                if (p < .5f) {
                    val q = p / .5f
                    translationX = -90.dp.toPx() + (w * .5f + 90.dp.toPx()) * q
                    translationY = -50.dp.toPx() * q
                } else {
                    val q = (p - .5f) / .5f
                    translationX = w * .5f + (w * .5f + 30.dp.toPx()) * q
                    translationY = -50.dp.toPx() * (1 - q)
                }
            }
            .zIndex(12f)
            .clickable(remember { MutableInteractionSource() }, null) { game.clickAd() },
    ) {
        Chunky(Modifier.size(64.dp), shape = RoundedCornerShape(18.dp), brush = Brush.verticalGradient(listOf(Color.White, Color(0xFFFFD5E0)))) {
            Art("ad", Modifier.size(42.dp))
        }
        Box(
            Modifier.align(Alignment.BottomCenter).offset(y = 9.dp).clip(RoundedCornerShape(9.dp)).background(AdRed)
                .border(2.dp, Navy, RoundedCornerShape(9.dp)).padding(horizontal = 6.dp),
        ) { BasicText("MEGA", style = txt(11.sp, color = Color.White)) }
    }
}

// ---------- effects and tips (root coordinates) ----------
@Composable
private fun FxLayer() {
    val b = LocalBridge.current
    Box(Modifier.fillMaxSize()) {
        b.fx.forEach { f ->
            androidx.compose.runtime.key(f.id) {
                Box(
                    Modifier.size(f.sizeDp.dp).graphicsLayer {
                        // Fade without an offscreen layer: that layer is the 22dp box and cut the float texts.
                        compositingStrategy = CompositingStrategy.ModulateAlpha
                        val k = f.at(b.time.longValue)
                        val half = f.sizeDp.dp.toPx() / 2
                        translationX = k.x.dp.toPx() - half
                        translationY = k.y.dp.toPx() - half
                        scaleX = k.scale; scaleY = k.scale
                        rotationZ = k.rot
                        alpha = k.alpha
                    },
                    contentAlignment = Alignment.Center,
                ) {
                    if (f.art != null) Art(f.art, Modifier.fillMaxSize())
                    else OutlinedText(f.text ?: "", txt(22.sp, color = Color.White), Modifier.layout { m, c ->
                        // let the text overflow the effect box, centered on it
                        val p = m.measure(c.copy(minWidth = 0, maxWidth = 400.dp.roundToPx(), minHeight = 0, maxHeight = 100.dp.roundToPx()))
                        layout(c.maxWidth, c.maxHeight) { p.place((c.maxWidth - p.width) / 2, (c.maxHeight - p.height) / 2) }
                    }, stroke = 5f)
                }
            }
        }
    }
}

@Composable
private fun TipLayer() {
    val game = LocalGame.current
    val b = LocalBridge.current
    rev()
    val tip = game.tip ?: return
    val r = b.rects[tip.anchor] ?: return
    val d = LocalDensity.current
    Box(
        Modifier.fillMaxSize().layout { m, c ->
            val p = m.measure(c.copy(minWidth = 0, minHeight = 0, maxWidth = 260.dp.roundToPx()))
            layout(c.maxWidth, c.maxHeight) {
                val cx = r.center.x
                val lo = b.appRect.left + p.width / 2 + 6.dp.roundToPx()
                val hi = b.appRect.right - p.width / 2 - 6.dp.roundToPx()
                val x = if (lo <= hi) cx.coerceIn(lo, hi) else cx
                // Below the anchor, or above it when that would leave the screen (the buy buttons sit at the bottom).
                val gap = with(d) { 8.dp.toPx() }
                val y = if (r.bottom + gap + p.height > b.appRect.bottom) r.top - gap - p.height else r.bottom + gap
                p.place(IntOffset((x - p.width / 2).roundToInt(), y.roundToInt()))
            }
        }.zIndex(70f),
    ) {
        Column(
            Modifier.clip(RoundedCornerShape(10.dp)).background(Navy).padding(horizontal = 10.dp, vertical = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            BasicText(markup(tip.text), style = txt(13.sp, 600, Color.White).copy(lineHeight = 19.sp))
            if (tip.icons.isNotEmpty()) Row { tip.icons.forEach { Art(it, Modifier.size(24.dp)) } }
        }
    }
}
