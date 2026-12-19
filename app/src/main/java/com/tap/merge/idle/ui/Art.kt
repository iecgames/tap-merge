package com.tap.merge.idle.ui

import android.annotation.SuppressLint
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource

private val drawableIds = HashMap<String, Int>()

private val pathCache = HashMap<String, Path>()
private fun svgPath(d: String): Path = pathCache.getOrPut(d) { PathParser().parsePathString(d).toPath() }

/** Keycap arts of the button level, drawn instead of shipped as images. */
private class KeyArt(val main: Color, val dark: Color, val sym: String)

private val KEYS = mapOf(
    "t1" to KeyArt(Color(0xFFEEF0F8), Color(0xFFA3A9C8), ""),
    "t2" to KeyArt(Color(0xFF8FD6FF), Color(0xFF2F86DC), "dot"),
    "t3" to KeyArt(Color(0xFF9DEE66), Color(0xFF3AA525), "star"),
    "t4" to KeyArt(Color(0xFFFFA3C0), Color(0xFFE04A80), "heart"),
    "t5" to KeyArt(Color(0xFFFFDC55), Color(0xFFE39A12), "crown"),
)

/** Eggs of the next-pet chain; the last tier (egg0) is a shipped image. */
private class EggArt(val fill: Color, val spot: Color?, val r: Float)

private val EGGS = mapOf(
    "ne1" to EggArt(Color(0xFFFFFAF0), null, 0f),
    "ne2" to EggArt(Color(0xFFFFF1D6), Color(0xFFF2A54A), 6f),
    "ne3" to EggArt(Color(0xFFCFEEFF), Color(0xFF4AA3E8), 7f),
    "ne4" to EggArt(Color(0xFFFFD6E4), Color(0xFFE8558A), 8f),
)

private const val STAR = "M50 26l6.5 12.5 13.5 2-10 9.5 2.5 13.5L50 57l-12.5 6.5 2.5-13.5-10-9.5 13.5-2z"
private const val HEART = "M50 61C31 49 31 29 42 29c5 0 8 4 8 7 0-3 3-7 8-7 11 0 11 20-8 32z"
private const val CROWN = "M30 58l-3-26 12 10 11-16 11 16 12-10-3 26z"
private const val EGG = "M50 8C70 8 86 42 86 64c0 18-16 30-36 30S14 82 14 64C14 42 30 8 50 8Z"

private val gray = ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(0f) })

/** Draws a game art by id: a bundled image, or one of the drawn keycaps / eggs. */
@SuppressLint("DiscouragedApi")
@Composable
fun Art(id: String, modifier: Modifier = Modifier, grayscale: Boolean = false, alpha: Float = 1f) {
    val key = KEYS[id]
    val egg = EGGS[id]
    if (key != null || egg != null) {
        Canvas(modifier) {
            val s = size.minDimension / 100f
            translate((size.width - 100 * s) / 2, (size.height - 100 * s) / 2) {
                scale(s, s, Offset.Zero) {
                    if (key != null) drawKey(key, alpha) else drawEgg(egg!!, alpha)
                }
            }
        }
        return
    }
    val ctx = LocalContext.current
    val res = drawableIds.getOrPut(id) { ctx.resources.getIdentifier("art_$id", "drawable", ctx.packageName) }
    if (res == 0) return
    Image(
        painterResource(res), null, modifier, contentScale = ContentScale.Fit,
        colorFilter = if (grayscale) gray else null, alpha = alpha,
    )
}

private fun DrawScope.outline(path: Path, fill: Color, alpha: Float, w: Float = 6f) {
    drawPath(path, fill, alpha = alpha)
    drawPath(path, Navy, alpha = alpha, style = Stroke(w, join = StrokeJoin.Round))
}

private fun DrawScope.roundRect(x: Float, y: Float, w: Float, h: Float, r: Float, fill: Color, alpha: Float) {
    drawRoundRect(fill, Offset(x, y), Size(w, h), CornerRadius(r), alpha = alpha)
    drawRoundRect(Navy, Offset(x, y), Size(w, h), CornerRadius(r), alpha = alpha, style = Stroke(6f, join = StrokeJoin.Round))
}

private fun DrawScope.drawKey(k: KeyArt, a: Float) {
    roundRect(9f, 18f, 82f, 74f, 20f, k.dark, a)
    roundRect(9f, 8f, 82f, 70f, 20f, k.main, a)
    drawRoundRect(Color.White.copy(alpha = .7f), Offset(20f, 15f), Size(34f, 9f), CornerRadius(4.5f), alpha = a)
    when (k.sym) {
        "dot" -> {
            drawCircle(Color.White, 10f, Offset(50f, 43f), alpha = a)
            drawCircle(Navy, 10f, Offset(50f, 43f), alpha = a, style = Stroke(6f))
        }
        "star" -> outline(svgPath(STAR), Color.White, a)
        "heart" -> outline(svgPath(HEART), Color.White, a)
        "crown" -> {
            outline(svgPath(CROWN), Color.White, a)
            drawCircle(Color(0xFFFF5A7A), 4f, Offset(50f, 26f), alpha = a)
            drawCircle(Navy, 4f, Offset(50f, 26f), alpha = a, style = Stroke(3f))
        }
    }
}

private fun DrawScope.drawEgg(e: EggArt, a: Float) {
    outline(svgPath(EGG), e.fill, a)
    if (e.spot != null) {
        drawCircle(e.spot, e.r, Offset(38f, 40f), alpha = a)
        drawCircle(e.spot, e.r - 1, Offset(64f, 52f), alpha = a)
        drawCircle(e.spot, e.r + 1, Offset(40f, 72f), alpha = a)
        drawCircle(e.spot, e.r - 2, Offset(66f, 78f), alpha = a)
    }
    rotate(-20f, Offset(36f, 30f)) {
        drawOval(Color.White.copy(alpha = .75f), Offset(29f, 17f), Size(14f, 26f), alpha = a)
    }
}
