"""Level 6 and 7 of the caps, the paint jars and the two home icons made of keys, drawn over the finished pictures in public/assets.

  python Tools/art/draw_levels.py            # needs Pillow and Chrome (or CHROME=<path>)

Level 6 = the cap with an accessory, level 7 = its special form. Same 384 px canvas and foot line as the cap itself, so
the game swaps the picture without moving it. Run square_keys.py first when the cap itself changes.
A new cap: a function that returns (level 6, level 7) as SVG, in CAPS, and its id in LEVEL_ART (src/game/items.ts).
"""
import base64, os
from boxes import A, box
from draw_keys import LINE, path, render

RED, RED_D, RED_L = "#ea3f45", "#b3203a", "#ff8a7d"


def svg(body, size=384, box=384):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {box} {box}" width="{size}" height="{size}">{body}</svg>'


def image(name):
    with open(path(name), "rb") as f:
        return f'<image href="data:image/png;base64,{base64.b64encode(f.read()).decode()}" width="384" height="384"/>'


def belt():
    """A cloth belt round the foot of the cap, tied in the middle; its tails hang over the front of the base."""
    ln = f'stroke="{LINE}" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"'
    return (
        # tails first, then the band, then the knot
        f'<path d="M184 270C176 286 166 296 150 304L166 324 184 312C194 300 198 286 198 272Z" fill="{RED}" {ln}/><path d="M160 312l12-9" stroke="{RED_D}" stroke-width="5" stroke-linecap="round"/>'
        f'<path d="M198 270C206 288 216 300 232 308L214 328 198 312C190 300 188 286 188 272Z" fill="{RED}" {ln}/><path d="M209 314l10-10" stroke="{RED_D}" stroke-width="5" stroke-linecap="round"/>'
        f'<path d="M80 246C112 254 150 257 192 257S272 254 304 246V268C272 277 234 280 192 280S112 277 80 268Z" fill="{RED}" {ln}/>'
        f'<path d="M84 262C114 270 150 273 192 273S270 270 300 262V266C270 274 234 277 192 277S114 274 84 266Z" fill="{RED_D}"/>'
        f'<path d="M94 255C120 260 146 262 166 263" fill="none" stroke="{RED_L}" stroke-width="5" stroke-linecap="round"/>'
        f'<rect x="172" y="250" width="40" height="38" rx="13" fill="{RED}" {ln}/><path d="M178 275c8 8 20 8 28 0" fill="none" stroke="{RED_D}" stroke-width="5" stroke-linecap="round"/><path d="M181 260h12" stroke="{RED_L}" stroke-width="5" stroke-linecap="round"/>')


def kitty():
    cat, ln = image("cap_kitty"), f'stroke="{LINE}" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"'
    eyes = "M116 175C150 168 236 168 270 175C284 179 284 207 270 209C236 204 150 204 116 209C102 207 102 179 116 175Z"
    ears = "M89 147C87 108 95 91 107 92C121 95 136 106 147 121ZM295 147C297 108 291 91 277 92C263 95 250 106 237 121Z"
    ninja = (
        # the fur turned into dark cloth (light and shade stay), the ears and the eyes of the cat itself
        '<defs><filter id="dark" color-interpolation-filters="sRGB"><feColorMatrix values=".12 .24 .06 0 -.015  .12 .24 .06 0 .02  .1 .2 .05 0 .23  0 0 0 1 0"/></filter>'
        f'<clipPath id="eyes"><path d="{eyes}"/></clipPath><clipPath id="ears"><path d="{ears}"/></clipPath>'
        '<linearGradient id="cloth" x2="0" y2="1"><stop offset="0" stop-color="#5a5f96"/><stop offset=".75" stop-color="#474b80"/><stop offset="1" stop-color="#3a3d6d"/></linearGradient>'
        '<linearGradient id="steel" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#d5dcf2"/><stop offset="1" stop-color="#a3aed4"/></linearGradient></defs>'
        # the headband's tails, behind the head
        f'<path d="M296 139C318 127 330 131 352 119L346 143C334 153 316 153 298 153Z" fill="{RED}" {ln}/><path d="M296 143C314 151 326 165 344 167L330 185C314 179 302 167 294 155Z" fill="{RED_D}" {ln}/>'
        f'<g filter="url(#dark)">{cat}</g><g clip-path="url(#ears)">{cat}</g>'
        # the mask over nose and mouth, down to the edge of the top face
        '<path d="M88 198C120 212 264 212 297 198L297 250C292 261 286 262 278 262H108C100 262 92 261 88 250Z" fill="url(#cloth)"/>'
        '<path d="M150 226c26 8 60 8 84 0M136 241c36 8 78 8 112 0" fill="none" stroke="#33366a" stroke-width="5" stroke-linecap="round"/>'
        f'<g clip-path="url(#eyes)">{cat}</g><path d="{eyes}" fill="none" stroke="#23265a" stroke-width="6"/><path d="M120 219C160 225 226 225 266 219" fill="none" stroke="#8b90c6" stroke-width="4" stroke-linecap="round" opacity=".8"/>'
        # the headband with its steel plate
        f'<path d="M82 126C116 135 152 138 192 138S270 135 303 126V150C270 159 232 162 192 162S116 159 82 150Z" fill="{RED}" {ln}/>'
        f'<path d="M86 144C118 153 154 156 192 156S268 153 299 144V148C268 157 230 160 192 160S118 157 86 148Z" fill="{RED_D}"/><path d="M96 134C112 138 126 140 138 141" fill="none" stroke="{RED_L}" stroke-width="5" stroke-linecap="round"/>'
        f'<rect x="150" y="126" width="85" height="42" rx="12" fill="url(#steel)" {ln}/><g fill="#6a76a8"><ellipse cx="192.500" cy="153" rx="9" ry="7"/><circle cx="179" cy="144" r="4.500"/><circle cx="188" cy="138" r="4.500"/><circle cx="198" cy="138" r="4.500"/><circle cx="207" cy="144" r="4.500"/></g>'
        '<g fill="#8390bd"><circle cx="160" cy="147" r="3"/><circle cx="225" cy="147" r="3"/></g>')
    return cat + belt(), ninja + belt()


CAPS = {"cap_kitty": kitty}

JARS = {  # paint, shade, light: the colours of src/game/paint.ts
    "red": ("#ff5a62", "#c92a45", "#ff9a98"), "orange": ("#ff9d3d", "#d96a14", "#ffc685"), "yellow": ("#ffd63f", "#e0a010", "#ffeb9a"),
    "green": ("#5fd05a", "#2c9a3c", "#a6eb9c"), "blue": ("#44a4ff", "#1a6fd0", "#9ad0ff"), "purple": ("#a673ff", "#7340cf", "#d0b3ff"),
}


def jar(c, d, l):
    ln = f'stroke="{LINE}" stroke-width="9" stroke-linejoin="round" stroke-linecap="round"'
    return svg(
        '<defs><clipPath id="g"><path d="M52 108C52 92 64 84 80 84H176C192 84 204 92 204 108V204C204 226 190 238 170 238H86C66 238 52 226 52 204Z"/></clipPath></defs>'
        f'<g clip-path="url(#g)"><rect x="40" y="80" width="180" height="170" fill="#e4f1ff"/><path d="M40 126C64 114 84 134 110 126S160 114 184 126 214 128 220 122V250H40Z" fill="{c}"/>'
        f'<path d="M40 214C90 226 166 226 220 214V250H40Z" fill="{d}"/><path d="M184 84h40v160h-40c10-50 10-110 0-160Z" fill="{d}" opacity=".45"/></g>'
        f'<path d="M52 108C52 92 64 84 80 84H176C192 84 204 92 204 108V204C204 226 190 238 170 238H86C66 238 52 226 52 204Z" fill="none" {ln}/>'
        '<path d="M72 112V184" stroke="#fff" stroke-width="11" stroke-linecap="round" opacity=".9"/><path d="M72 204v4" stroke="#fff" stroke-width="11" stroke-linecap="round" opacity=".9"/>'
        # paint running over the rim, then the lid
        f'<path d="M52 72H204V100C204 112 188 114 182 104 178 98 172 102 172 110V130C172 148 144 148 144 130V112C144 102 134 100 128 106 116 118 100 114 96 104 92 98 84 100 84 108V112C84 126 52 126 52 108Z" fill="{c}" stroke="{LINE}" stroke-width="6" stroke-linejoin="round"/><path d="M156 100v28" stroke="{l}" stroke-width="7" stroke-linecap="round"/>'
        f'<rect x="44" y="30" width="168" height="50" rx="18" fill="#fff4dc" {ln}/><path d="M50 62C90 70 166 70 206 62V66C206 72 202 76 196 76H60C54 76 50 72 50 66Z" fill="#e2bd92"/><path d="M66 46h52M132 46h8" stroke="#fff" stroke-width="8" stroke-linecap="round"/>'
        f'<g fill="#fff" opacity=".95"><ellipse cx="128" cy="190" rx="19" ry="15"/><circle cx="102" cy="172" r="9"/><circle cx="119" cy="160" r="9"/><circle cx="138" cy="160" r="9"/><circle cx="155" cy="172" r="9"/></g>', 192, 256)


def put(name, cx, cy, size, turn=0):
    """A finished picture with its painted part centred on (cx, cy), its longest side = size."""
    p = next(p for p in (path(name), os.path.join(A, name + ".png")) if os.path.exists(p))
    x, y, big, _, h = box(p)
    w = size / big
    with open(p, "rb") as f:
        return (f'<image href="data:image/png;base64,{base64.b64encode(f.read()).decode()}" x="{cx - x * w:.1f}" y="{cy - y * w:.1f}" '
                f'width="{w:.1f}" height="{h * w:.1f}" transform="rotate({turn} {cx} {cy})"/>')


def icons():
    book = os.path.join(os.path.dirname(os.path.abspath(__file__)), "src", "assets", "new", "icon_book.png")
    with open(book, "rb") as f:  # the painted book; the flat key covers the old one on its front
        yield "icon_book", f'<image href="data:image/png;base64,{base64.b64encode(f.read()).decode()}" width="384" height="384"/>' + put("kcap_blank", 207, 163, 166)
    yield "icon_pile", (put("kcap_blank", 98, 262, 142) + put("cap_puppy", 288, 262, 160) + put("cap_kitty", 194, 158, 164)
                        + put("kd_cherry", 62, 176, 140) + put("kd_star", 324, 92, 152) + put("kd_bow", 196, 326, 124))


def main():
    jobs = [(path(f"jar_{k}"), jar(*v), 192, 192) for k, v in JARS.items()]
    for name, draw in CAPS.items():
        jobs += [(path(f"{name}_l{n}"), svg(s), 384, 384) for n, s in zip((6, 7), draw())]
    jobs += [(path(n), svg(s), 384, 384) for n, s in icons()]
    render(jobs)
    print(len(jobs), "pictures")


if __name__ == "__main__":
    main()
