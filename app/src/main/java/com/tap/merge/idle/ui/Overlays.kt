package com.tap.merge.idle.ui

import androidx.compose.foundation.verticalScroll

import androidx.compose.foundation.rememberScrollState

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import com.tap.merge.idle.game.Icon
import com.tap.merge.idle.game.Pos

/** Blocks every touch from reaching what is underneath. */
private fun Modifier.blockTouches() = pointerInput(Unit) { awaitEachGesture { awaitFirstDown().consume() } }

@Composable
private fun IconView(icon: Icon, size: Dp) {
    when (icon) {
        is Icon.Art -> Art(icon.id, Modifier.size(size))
        is Icon.Text -> OutlinedText(icon.text, txt((size.value * .5f).sp, color = Gold), stroke = 10f)
        Icon.Keycap -> Box(
            Modifier.size(size * .86f).clip(RoundedCornerShape(20)).background(Brush.verticalGradient(listOf(Color.White, Color(0xFFE3E6F4))))
                .border(4.dp, Navy, RoundedCornerShape(20)).padding(start = size * .12f, top = size * .1f),
        ) { BasicText("TAP", style = txt((size.value * .22f).sp)) }
    }
}

@Composable
fun DialogLayer() {
    val game = LocalGame.current
    rev()
    val d = game.dialog ?: return
    val pop = remember(d.title) { Animatable(0f) }
    LaunchedEffect(d.title) { pop.animateTo(1f, tween(350, easing = LinearEasing)) }
    Box(
        Modifier.fillMaxSize().zIndex(50f).background(Navy.copy(alpha = .55f)).blockTouches().padding(24.dp),
        contentAlignment = Alignment.Center,
    ) {
        Chunky(
            Modifier.fillMaxWidth().graphicsLayer {
                val p = pop.value
                val s = if (p < .7f) 1.15f * p / .7f else 1.15f - .15f * (p - .7f) / .3f
                scaleX = s; scaleY = s
            },
            shape = RoundedCornerShape(24.dp), brush = Brush.verticalGradient(listOf(Color.White, Color.White)), shadowY = 8.dp, border = 4.dp,
        ) {
            // Scrolls on short screens so the buttons stay reachable.
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 18.dp, vertical = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                BasicText(d.title, style = txt(26.sp), modifier = Modifier.padding(bottom = 8.dp))
                d.icon?.let { Box(Modifier.padding(vertical = 4.dp)) { IconView(it, 80.dp) } }
                d.body.forEach { BasicText(markup(it), style = txt(15.sp, 400), modifier = Modifier.padding(vertical = 6.dp)) }
                d.count?.let { BasicText(it.toString(), style = txt(56.sp)) }
                if (d.buttons.isNotEmpty()) {
                    Row(Modifier.fillMaxWidth().padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        d.buttons.forEach { btn ->
                            BuyButton(btn.text, Modifier.weight(1f).height(44.dp), btn.style, fontSize = 18.sp) { game.dialogButton(btn) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun RevealLayer(appW: Dp) {
    val game = LocalGame.current
    val b = LocalBridge.current
    rev()
    val r = game.reveal ?: return
    val inf = rememberInfiniteTransition(label = "reveal")
    val spin by inf.animateFloat(0f, 360f, infiniteRepeatable(tween(9000, easing = LinearEasing)), label = "spin")
    val pulse by inf.animateFloat(1f, 1f, infiniteRepeatable(keyframes { durationMillis = 1400; 1.12f at 700 }), label = "pulse")
    val bob by inf.animateFloat(0f, 0f, infiniteRepeatable(keyframes { durationMillis = 2000; -10f at 1000 }), label = "bob")
    val fly = remember(r.nonce) { Animatable(if (r.from != null) 0f else 1f) }
    val itemRect = remember(r.nonce) { arrayOf(Rect.Zero) }
    LaunchedEffect(r.nonce) {
        if (r.from != null) {
            fly.animateTo(1f, tween(800, easing = CubicBezierEasing(.2f, .8f, .2f, 1f)))
            val c = itemRect[0].center
            b.burst(Pos(c.x / b.density, c.y / b.density), 14)
        }
    }
    val aura = min(300.dp, appW * .8f)
    val item = min(170.dp, appW * .45f)
    Box(
        Modifier.fillMaxSize().zIndex(55f)
            .background(Brush.radialGradient(listOf(Color(0xD128326E), Color(0xEB0A0E28))))
            .blockTouches().padding(20.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Box(Modifier.size(aura), contentAlignment = Alignment.Center) {
                Canvas(Modifier.size(aura * 1.24f)) { rays(Color(0xD9FFD646), spin, .42f, .99f) }
                Box(
                    Modifier.size(aura * .76f).graphicsLayer { scaleX = pulse; scaleY = pulse; alpha = .9f }
                        .background(Brush.radialGradient(listOf(Color(0xF2FFF4BE), Color(0x73FFC83C), Color.Transparent)), CircleShape),
                )
                Box(
                    Modifier.onGloballyPositioned { itemRect[0] = it.boundsInRoot() }.graphicsLayer {
                        val p = fly.value
                        val from = r.from
                        val c = itemRect[0].center
                        if (from != null && p < 1f && itemRect[0] != Rect.Zero) {
                            val dx = from.x * b.density - c.x
                            val dy = from.y * b.density - c.y
                            val (x, y, s) = if (p < .7f) {
                                val q = p / .7f
                                Triple(dx * (1 - q), dy + (-30.dp.toPx() - dy) * q, .25f + 1f * q)
                            } else {
                                val q = (p - .7f) / .3f
                                Triple(0f, -30.dp.toPx() * (1 - q), 1.25f - .25f * q)
                            }
                            translationX = x; translationY = y; scaleX = s; scaleY = s
                        } else {
                            translationY = bob.dp.toPx()
                        }
                    },
                ) { IconView(r.icon, item) }
            }
            OutlinedText(r.title, txt(34.sp, color = Color.White), stroke = 6f)
            BasicText(
                markup(r.sub), style = txt(16.sp, 500, Color.White.copy(alpha = .92f)),
                modifier = Modifier.heightIn(min = 20.dp),
            )
            Row(Modifier.width(min(320.dp, appW * .86f)).padding(top = 10.dp).heightIn(min = 50.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                r.buttons.forEach { btn ->
                    BuyButton(btn.text, Modifier.weight(1f).height(50.dp), btn.style, fontSize = 19.sp) { game.revealButton(btn) }
                }
            }
        }
    }
}

