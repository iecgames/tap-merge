"""The switches and their pieces, drawn at the angle of the keys: seen from above, the front wall shows.

  python Tools/art/draw_switches.py            # needs Pillow and Chrome (or CHROME=<path>)

Tiers: 1 the stem, 2 the open housing, 3 with its spring, 4 with the stem on the spring, finished = closed, with gold pins.
draw_keys.py puts whole() into the recess of every base. A new switch: one line in SKIN.
"""
from draw_keys import LINE, path, render

SKIN = {  # stem, its wall, its light; pale housing, its wall; dark lower half, its wall
    "red": ("#ff5058", "#c2203c", "#ffb0ae", "#ffd3d5", "#f0929c", "#ee4d5f", "#b31f3d"),
    "blue": ("#3f9dff", "#1560c4", "#aad6ff", "#cfe6ff", "#86b6ee", "#3f86e6", "#1d50a8"),
    "brown": ("#b06f45", "#74421f", "#e0b48f", "#f0dac6", "#c9a27f", "#a0683f", "#683c20"),
}
PLAIN = ("#eef2ff", "#a3aed4", "#ffffff", "#c3cdec", "#94a1cd", "#7d8bbd", "#57659c")  # the one in the bases
OL = f'stroke="{LINE}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"'


def rect(x0, y0, x1, y1, r, fill, more=""):
    return f'<rect x="{x0}" y="{y0}" width="{x1 - x0}" height="{y1 - y0}" rx="{r}" fill="{fill}" {more}/>'


def see(v):
    return f'opacity="{v}"'


def block(x0, y0, x1, lip, foot, r, top, wall, name):
    """A box: its top face down to `lip`, its front wall down to `foot`, with a light left and a dark right corner."""
    c = (x1 - x0) * 0.13
    return (f'<clipPath id="{name}">{rect(x0, y0, x1, foot, r, "#000")}</clipPath><g clip-path="url(#{name})">{rect(x0, y0, x1, foot, 0, wall)}'
            f'{rect(x0, y0, x0 + c, foot, 0, "#fff", see(0.3))}{rect(x1 - c, y0, x1, foot, 0, LINE, see(0.16))}'
            f'{rect(x0, y0 - r, x1, lip, r, top)}<path d="M{x0 + 9} {lip - r}A{r - 8} {r - 8} 0 0 0 {x0 + r} {lip - 5}h{(x1 - x0) * 0.2:.0f}m13 0h5M{x1 - r - 12} {lip - 5}h12a{r - 8} {r - 8} 0 0 0 {r - 9} -{r - 8}" '
            f'fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".85"/></g>{rect(x0, y0, x1, foot, r, "none", OL)}')


def cross(cx, cy, w, h, arm, deep, top, wall, light):
    """The cross on a stem: w x h with arms `arm` wide, its front walls `deep` high."""
    a, b, k = (w - arm) / 2, (h - arm * 0.88) / 2, w / 13  # k: the round corners
    d = lambda y: f"M{cx - arm / 2} {cy - h / 2 + y}h{arm}v{b}h{a}v{arm * 0.88}h{-a}v{b}h{-arm}v{-b}h{-a}v{-arm * 0.88}h{a}z"
    body = lambda color, more: "".join(f'<path d="{d(y)}" fill="{color}" stroke="{color}" stroke-width="{2 * k + more}" stroke-linejoin="round"/>' for y in range(0, deep + 1, 3))
    x, y = cx - arm / 2, cy - h / 2
    return (body(LINE, 14) + body(wall, 0) + f'<path d="{d(0)}" fill="{top}" stroke="{top}" stroke-width="{2 * k}" stroke-linejoin="round"/>'
            f'<path d="M{x + 3} {y + b * 0.75}V{y + 3}h{arm * 0.45}M{x - a + 3} {y + b + arm * 0.45}v{-arm * 0.42}h{a * 0.5}" fill="none" stroke="{light}" stroke-width="{w / 17}" stroke-linecap="round" stroke-linejoin="round"/>')


def stem(c, cx, y, k):
    """Cross on its plate; y = the foot of the plate, k = scale (1 = the first tier)."""
    s = lambda v: round(v * k)
    return block(cx - s(104), y - s(190), cx + s(104), y - s(44), y, s(30) + 2, c[1], c[6], f"p{cx}{y}") + cross(cx, y - s(172), s(196), s(180), s(64), s(42), c[0], c[1], c[2])


def housing(c):
    return (block(70, 112, 314, 276, 324, 36, c[3], c[4], "h") + rect(100, 134, 284, 256, 24, c[6]) + rect(108, 164, 276, 256, 18, c[5])
            + rect(100, 134, 284, 256, 24, "none", f'stroke="{LINE}" stroke-width="5"') + "".join(rect(x, 296, x + 34, 310, 6, c[6]) for x in (120, 230)))


def spring(low, high):
    o, y = [], low
    while y >= high:
        ring = f'<ellipse cx="192" cy="{y}" rx="42" ry="17" fill="none" stroke='
        o.append(f'{ring}"{LINE}" stroke-width="19"/>{ring}"#aab4d6" stroke-width="9"/><path d="M150 {y}a42 17 0 0 0 84 0" fill="none" stroke="#f4f7ff" stroke-width="9"/>')
        y -= 23
    return "".join(o)


def whole(c, pins=True):
    """The closed switch: 62..322 wide, its foot at y 330."""
    pin = "".join(rect(x, 300, x + 24, 366, 9, "#ffc93a", OL) + f'<path d="M{x + 8} 338v14" stroke="#fff3b8" stroke-width="5" stroke-linecap="round"/>' for x in (126, 234)) if pins else ""
    return (pin + block(62, 104, 322, 290, 332, 32, c[5], c[6], "low") + "".join(rect(x, 304, x + 36, 318, 6, c[6], f'stroke="{LINE}" stroke-width="4"') for x in (112, 236))
            # the upper half narrows to its top face; the front slope between its light and dark corners
            + f'<clipPath id="up"><path d="M108 66H276C296 66 302 78 303 96L308 262C308 282 298 296 278 296H106C86 296 76 282 76 262L81 96C82 78 88 66 108 66Z"/></clipPath>'
            f'<g clip-path="url(#up)">{rect(60, 50, 330, 300, 0, c[3])}{rect(60, 50, 116, 300, 0, "#fff", see(0.55))}{rect(268, 50, 330, 300, 0, c[4], see(0.75))}'
            f'<path d="M128 206C108 226 98 250 94 300H290C286 250 276 226 256 206Z" fill="{c[4]}"/><path d="M150 262h84l8 40H142Z" fill="{c[5]}" opacity=".5"/>'
            f'{rect(98, 40, 286, 218, 30, c[3])}<path d="M106 178v10a24 24 0 0 0 24 24h36m14 0h5M242 212h12a24 24 0 0 0 24 -24" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/></g>'
            f'<path d="M108 66H276C296 66 302 78 303 96L308 262C308 282 298 296 278 296H106C86 296 76 282 76 262L81 96C82 78 88 66 108 66Z" fill="none" {OL}/>'
            + stem(c, 192, 194, 0.6))


def svg(body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 384 384" width="384" height="384">{body}</svg>'


def main():
    jobs = []
    for name, c in SKIN.items():
        jobs += [(path(f"sw_{name}" + t), svg(s), 384, 384) for t, s in (
            ("_t1", stem(c, 192, 346, 1.12)), ("_t2", housing(c)), ("_t3", housing(c) + spring(226, 130)),
            ("_t4", housing(c) + spring(226, 180) + stem(c, 192, 196, 0.66)), ("", whole(c)))]
    render(jobs)
    print(len(jobs), "pictures")


if __name__ == "__main__":
    main()
