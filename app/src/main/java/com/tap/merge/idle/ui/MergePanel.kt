package com.tap.merge.idle.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import com.tap.merge.idle.game.Anchor
import com.tap.merge.idle.game.CELLS
import com.tap.merge.idle.game.CellAnim
import com.tap.merge.idle.game.COLS
import com.tap.merge.idle.game.GIFT_TILE
import com.tap.merge.idle.game.ROWS
import kotlin.math.PI
import kotlin.math.hypot
import kotlin.math.roundToInt
import kotlin.math.sin

private class DragState(val from: Int, pos: Offset) {
    var pos by mutableStateOf(pos)
}

/** Home: the 6x9 merge board that slides up over the tap screen. */
@Composable
fun MergePanel(appH: Dp) {
    val game = LocalGame.current
    rev()
    val open = game.mergeOpen
    val slide by animateFloatAsState(if (open) 0f else 1.05f, tween(350, easing = CubicBezierEasing(.2f, .8f, .2f, 1f)), label = "slide")
    if (!open && slide >= 1.05f) return
    BoxWithConstraints(
        Modifier.fillMaxSize().zIndex(20f)
            .offset { IntOffset(0, (appH.toPx() * slide).roundToInt()) }
            .background(Brush.verticalGradient(listOf(Color(0xFFFDF1D8), Color(0xFFF6DFB4))))
            .pointerInput(Unit) { awaitEachGesture { awaitFirstDown(requireUnconsumed = false) } }
            .padding(start = 4.dp, end = 4.dp, top = 8.dp, bottom = 10.dp),
    ) {
        Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
            MergeHeader()
            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                // Fit the 6x9 board (+18dp frame) into what the header and footer leave.
                val frameW = min(maxWidth, (maxHeight - 18.dp) * (6f / 9f) + 18.dp)
                Box(
                    Modifier.width(frameW).shadow(10.dp, RoundedCornerShape(24.dp)).clip(RoundedCornerShape(24.dp))
                        .background(Brush.verticalGradient(listOf(Color(0xFFA8693A), Color(0xFF7D4824))))
                        .border(4.dp, Color(0xFF4E2C14), RoundedCornerShape(24.dp)).padding(9.dp),
                ) { Board(frameW - 18.dp) }
            }
            BasicText(game.mergeFooter(), style = txt(14.sp, 600, Navy.copy(alpha = .8f)), modifier = Modifier.padding(top = 12.dp))
        }
    }
}

@Composable
private fun MergeHeader() {
    val game = LocalGame.current
    val b = LocalBridge.current
    rev() // no parameters: without this Compose would never redraw the goals and the count
    val (title, sub) = game.mergeTitle()
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Chunky(
            Modifier.weight(1f).heightIn(min = 56.dp), shape = RoundedCornerShape(16.dp),
            brush = Brush.verticalGradient(listOf(Color.White, Color.White)), shadowY = 3.dp,
        ) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    game.goals().forEachIndexed { c, g ->
                        Box(Modifier.size(35.dp).anchor(b, Anchor.GoalIcon(c)).tap { game.goalTip(c) }) {
                            Art(g.art, Modifier.fillMaxSize(), grayscale = g.lock, alpha = if (g.lock) .45f else 1f)
                            if (g.done) {
                                Box(
                                    Modifier.align(Alignment.BottomEnd).offset(4.dp, 4.dp).size(18.dp).clip(CircleShape)
                                        .background(Color(0xFF3FB52A)).border(2.dp, Navy, CircleShape),
                                    contentAlignment = Alignment.Center,
                                ) { BasicText("✓", style = txt(11.sp, color = Color.White)) }
                            }
                        }
                    }
                }
                Column {
                    BasicText(title, style = txt(17.sp, align = TextAlign.Start), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    BasicText(sub, style = txt(12.sp, 500, Navy.copy(alpha = .75f), TextAlign.Start), maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        Chunky(
            Modifier.size(44.dp).tap { game.closeMerge() }, shape = CircleShape,
            brush = Brush.verticalGradient(listOf(Color(0xFFFF8A8A), Color(0xFFE33B3B))), shadow = Color(0xFF8E1E1E), shadowY = 3.dp,
        ) { BasicText("✕", style = txt(22.sp, color = Color.White)) }
    }
}

@Composable
private fun Board(width: Dp) {
    val game = LocalGame.current
    val b = LocalBridge.current
    rev()
    val cw = width / COLS
    var drag by remember { mutableStateOf<DragState?>(null) }
    b.onCancelDrag = { drag = null }
    Box(
        Modifier.size(width, cw * ROWS).clip(RoundedCornerShape(14.dp)).background(Color(0xFFFBF0D6)).anchor(b, Anchor.Board)
            .pointerInput(Unit) {
                fun cellAt(p: Offset): Int? {
                    val cpx = size.width / COLS.toFloat() // read per use: the board can resize
                    val c = (p.x / cpx).toInt()
                    val r = (p.y / cpx).toInt()
                    return if (p.x < 0 || p.y < 0 || c >= COLS || r >= ROWS) null else r * COLS + c
                }
                awaitEachGesture {
                    val down = awaitFirstDown()
                    down.consume()
                    if (!game.mergeOpen) return@awaitEachGesture // sliding closed
                    val i = cellAt(down.position) ?: return@awaitEachGesture
                    if (!game.cellDown(i)) return@awaitEachGesture
                    val d = DragState(i, down.position)
                    drag = d
                    try {
                        while (true) {
                            val ev = awaitPointerEvent()
                            val ch = ev.changes.firstOrNull { it.id == down.id } ?: break
                            if (drag !== d) break
                            if (!ch.pressed) {
                                drag = null
                                val tapped = hypot(ch.position.x - down.position.x, ch.position.y - down.position.y) < 12.dp.toPx()
                                if (tapped) game.cellTap(i) else game.dragEnd(i, cellAt(ch.position))
                                break
                            }
                            d.pos = ch.position
                            ch.consume()
                        }
                    } finally {
                        if (drag === d) drag = null
                    }
                }
            },
    ) {
        val dr = drag
        val hover = dr?.let { val cpx = with(androidx.compose.ui.platform.LocalDensity.current) { cw.toPx() }; val c = (it.pos.x / cpx).toInt(); val r = (it.pos.y / cpx).toInt(); if (it.pos.x >= 0 && it.pos.y >= 0 && c < COLS && r < ROWS) r * COLS + c else null }
        for (i in 0 until CELLS) {
            val r = i / COLS
            val c = i % COLS
            Box(
                Modifier.offset(cw * c, cw * r).size(cw)
                    .background(if (hover == i) Color(0xFFFFE27A) else if ((r + c) % 2 == 0) Color(0xFFFBF0D6) else Color(0xFFF1DFB7))
                    .anchor(b, Anchor.Cell(i)),
            ) {
                val t = game.s.board[i]
                if (t != 0) Tile(t, i, game.cellAnims[i], selected = game.sel == i, lifted = dr?.from == i, size = cw)
            }
        }
        if (dr != null) {
            val t = game.s.board[dr.from]
            val gs = cw * 1.12f
            Box(
                Modifier.zIndex(60f).size(gs).graphicsLayer {
                    translationX = dr.pos.x - gs.toPx() / 2
                    translationY = dr.pos.y - gs.toPx() / 2 - 14.dp.toPx()
                    shadowElevation = 10.dp.toPx()
                    shape = RoundedCornerShape(14.dp)
                    clip = false
                },
            ) { if (t > 0) Tile(t, -1, null, selected = false, lifted = false, size = gs, inset = 0.dp) }
        }
    }
}

@Composable
private fun Tile(t: Int, cell: Int, anim: CellAnim?, selected: Boolean, lifted: Boolean, size: Dp, inset: Dp = 3.dp) {
    val game = LocalGame.current
    val b = LocalBridge.current
    val a = remember { Animatable(1f) }
    LaunchedEffect(anim?.nonce) {
        // Play each spawn/pop/wiggle once: not again when the panel reopens or a tile moves onto this cell.
        if (anim != null && b.playedAnims[cell] != anim.nonce) {
            b.playedAnims[cell] = anim.nonce
            a.snapTo(0f)
            a.animateTo(1f, tween(when (anim.kind) { "spawn" -> 450; "pop" -> 500; else -> 400 }, easing = LinearEasing))
        }
    }
    val shape = RoundedCornerShape(14.dp)
    val tier = if (t > 0 && t != GIFT_TILE) game.vT(t) else 0
    val grad = when (tier) {
        3, 4 -> listOf(Color.White, Color(0xFFE8F5DC))
        5, 6 -> listOf(Color.White, Color(0xFFFFE9B8))
        7, 8 -> listOf(Color.White, Color(0xFFFFD0D8))
        else -> listOf(Color.White, Color(0xFFF1EFE9))
    }
    Nudge(t == GIFT_TILE, Modifier.fillMaxSize().padding(inset)) {
        Box(
            Modifier.fillMaxSize()
                .graphicsLayer {
                    val p = a.value
                    var s = if (selected) 1.06f else 1f
                    when (anim?.kind) {
                        "spawn" -> if (p < 1f) {
                            s *= if (p < .7f) 1.15f * (p / .7f) else 1.15f - .15f * (p - .7f) / .3f
                            translationY = -30.dp.toPx() * (1 - (p / .7f).coerceAtMost(1f))
                        }
                        "pop" -> if (p < 1f) s *= if (p < .5f) .6f + .75f * (p / .5f) else 1.35f - .35f * (p - .5f) / .5f
                        "wiggle" -> if (p < 1f) rotationZ = 12f * sin(p * 2.5f * PI).toFloat() * (1 - p)
                    }
                    scaleX = s; scaleY = s
                    alpha = if (lifted) .25f else 1f
                }
                .shadow(if (t < 0) 0.dp else 3.dp, shape)
                .clip(shape)
                .then(
                    when {
                        t == GIFT_TILE -> Modifier.background(Brush.verticalGradient(listOf(Color(0xFFFFF6D0), Color(0xFFFFD36B))))
                        t < 0 -> Modifier.background(Color.White.copy(alpha = .55f)).border(2.dp, AdRed, shape)
                        else -> Modifier.background(Brush.verticalGradient(grad))
                    },
                )
                .then(if (selected) Modifier.border(3.dp, Color(0xFF2A8CFF), shape) else Modifier),
            contentAlignment = Alignment.Center,
        ) {
            when {
                t == GIFT_TILE -> Art("gift", Modifier.fillMaxSize(.72f))
                t < 0 -> {
                    Art(game.itemId(-t), Modifier.fillMaxSize(.72f), alpha = .45f)
                    Box(Modifier.align(Alignment.TopCenter).clip(RoundedCornerShape(8.dp)).background(AdRed).padding(horizontal = 4.dp)) {
                        BasicText("AD", style = txt(9.sp, color = Color.White))
                    }
                    BasicText(game.vT(-t).toString(), style = txt(9.sp, color = Color(0xCC7D4824)), modifier = Modifier.align(Alignment.BottomEnd).padding(end = 7.dp, bottom = 3.dp)) // inside the rounded corner
                }
                else -> {
                    Art(game.itemId(t), Modifier.fillMaxSize(.72f))
                    BasicText(tier.toString(), style = txt(9.sp, color = Color(0xCC7D4824)), modifier = Modifier.align(Alignment.BottomEnd).padding(end = 7.dp, bottom = 3.dp)) // inside the rounded corner
                }
            }
        }
    }
}
