package com.tap.merge.idle.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tap.merge.idle.R
import com.tap.merge.idle.game.BtnStyle

val Navy = Color(0xFF1D2A5B)
val Green1 = Color(0xFF8CEC54)
val Green2 = Color(0xFF3FB52A)
val Green3 = Color(0xFF2A8A1C)
val Gold = Color(0xFFFFD24A)
val AdRed = Color(0xFFFF3B4D)
val Shade = Color(0x591D2A5B)

@OptIn(androidx.compose.ui.text.ExperimentalTextApi::class)
private fun fredoka(w: Int) = Font(R.font.fredoka, FontWeight(w), variationSettings = FontVariation.Settings(FontVariation.weight(w)))

val Fredoka = FontFamily(fredoka(400), fredoka(500), fredoka(600), fredoka(700))

fun txt(size: TextUnit, weight: Int = 700, color: Color = Navy, align: TextAlign = TextAlign.Center, outline: Color? = null) = TextStyle(
    fontFamily = Fredoka, fontWeight = FontWeight(weight), fontSize = size, color = color, textAlign = align,
    lineHeight = size * 1.2f,
    shadow = outline?.let { Shadow(it, Offset(0f, 2.5f), 0.5f) },
)

/** Parses the small markup the game uses in texts: <b>bold</b> and <br>. */
fun markup(s: String): AnnotatedString = buildAnnotatedString {
    var rest = s.replace("<br>", "\n")
    while (rest.isNotEmpty()) {
        val b = rest.indexOf("<b>")
        if (b < 0) { append(rest); break }
        append(rest.substring(0, b))
        val e = rest.indexOf("</b>", b)
        val end = if (e < 0) rest.length else e
        withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append(rest.substring(b + 3, end)) }
        rest = if (e < 0) "" else rest.substring(e + 4)
    }
}

/** A box with the navy outline and the flat bottom shadow every widget in this game has. */
@Composable
fun Chunky(
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(16.dp),
    brush: Brush = Brush.verticalGradient(listOf(Color.White, Color(0xFFD7DDF8))),
    shadow: Color = Shade,
    shadowY: Dp = 4.dp,
    border: Dp = 3.dp,
    pressedDown: Boolean = false,
    content: @Composable () -> Unit,
) {
    val dy = if (pressedDown) shadowY * 0.7f else 0.dp
    Box(modifier.offset(y = dy), contentAlignment = Alignment.Center, propagateMinConstraints = true) {
        Box(Modifier.matchParentSize().offset(y = shadowY - dy).clip(shape).background(shadow))
        Box(
            Modifier.matchParentSize().clip(shape).background(brush).border(border, Navy, shape),
        )
        Box(Modifier.padding(border), contentAlignment = Alignment.Center) { content() }
    }
}

/** The green / gray / red "buy" button. */
@Composable
fun BuyButton(
    text: String,
    modifier: Modifier = Modifier,
    style: BtnStyle = BtnStyle.GREEN,
    off: Boolean = false,
    fontSize: TextUnit = 15.sp,
    onClick: () -> Unit,
) {
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    val (top, bottom, sh) = when {
        off -> Triple(Color(0xFFE2E4EE), Color(0xFFBFC3D6), Color(0xFF8A8FA8))
        style == BtnStyle.RED -> Triple(Color(0xFFFF9A9A), Color(0xFFE33B3B), Color(0xFF8E1E1E))
        style == BtnStyle.GRAY -> Triple(Color.White, Color(0xFFCFD6F2), Color(0xFF8A8FA8))
        else -> Triple(Green1, Green2, Green3)
    }
    val color = if (off) Color(0xFF6B7190) else if (style == BtnStyle.GRAY) Navy else Color.White
    Chunky(
        modifier.clickable(src, null) { onClick() },
        shape = RoundedCornerShape(12.dp), brush = Brush.verticalGradient(listOf(top, bottom)), shadow = sh, pressedDown = pressed,
    ) {
        BasicText(text, style = txt(fontSize, 700, color, outline = if (off || style == BtnStyle.GRAY) null else Navy), maxLines = 1)
    }
}

/** Click without the default grey press square (the game's buttons have their own look). */
fun Modifier.tap(onClick: () -> Unit): Modifier = clickable(interactionSource = null, indication = null, onClick = onClick)
