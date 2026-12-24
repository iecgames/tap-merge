"""Level 6 and 7 of the caps, the paint jars and the two home icons made of keys, drawn over the finished pictures in public/assets.

  python Tools/art/draw_levels.py            # needs Pillow and Chrome (or CHROME=<path>)

Level 6 = the cap with an accessory, level 7 = its special form. Same 384 px canvas and foot line as the cap itself, so
the game swaps the picture without moving it. Run square_keys.py first when the cap itself changes.
A new cap: a function that returns (level 6, level 7) as SVG, in CAPS, and its id in LEVEL_ART (src/game/items.ts).
"""
import base64, os
from boxes import A, box
from draw_icon import YELLOW
from draw_keys import LINE, path, render

RED, RED_D, RED_L = "#ea3f45", "#b3203a", "#ff8a7d"


def svg(body, size=384, box=384):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {box} {box}" width="{size}" height="{size}">{body}</svg>'


def image(name):
    with open(path(name), "rb") as f:
        return f'<image href="data:image/png;base64,{base64.b64encode(f.read()).decode()}" width="384" height="384"/>'


def belt():
    """A cloth belt round the front wall, tied in the middle."""
    ln = f'stroke="{LINE}" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"'
    return (
        # tails first, then the band, then the knot
        f'<path d="M184 246C176 262 166 272 150 280L166 300 184 288C194 276 198 262 198 248Z" fill="{RED}" {ln}/><path d="M160 288l12-9" stroke="{RED_D}" stroke-width="5" stroke-linecap="round"/>'
        f'<path d="M198 246C206 264 216 276 232 284L214 304 198 288C190 276 188 262 188 248Z" fill="{RED}" {ln}/><path d="M209 290l10-10" stroke="{RED_D}" stroke-width="5" stroke-linecap="round"/>'
        f'<path d="M81 222C112 231 150 234 192 234S272 231 303 222V247C272 256 234 260 192 260S112 256 81 247Z" fill="{RED}" {ln}/>'
        f'<path d="M85 240C114 249 150 252 192 252S270 249 299 240V245C270 254 234 257 192 257S114 254 85 245Z" fill="{RED_D}"/>'
        f'<path d="M94 230C120 236 146 238 166 239" fill="none" stroke="{RED_L}" stroke-width="5" stroke-linecap="round"/>'
        f'<rect x="172" y="226" width="40" height="42" rx="13" fill="{RED}" {ln}/><path d="M178 254c8 9 20 9 28 0" fill="none" stroke="{RED_D}" stroke-width="5" stroke-linecap="round"/><path d="M181 236h12" stroke="{RED_L}" stroke-width="5" stroke-linecap="round"/>')


def kitty():
    cat, ln = image("cap_kitty"), f'stroke="{LINE}" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"'
    eyes = "M116 136C150 128 236 128 270 136C284 140 284 168 270 171C236 178 150 178 116 171C102 168 102 140 116 136Z"
    ears = "M90 112C88 80 96 66 108 67C122 69 136 78 146 90ZM294 112C296 80 290 66 276 67C262 69 250 78 236 90Z"
    ninja = (
        # the fur turned into dark cloth (light and shade stay), the ears and the eyes of the cat itself
        '<defs><filter id="dark" color-interpolation-filters="sRGB"><feColorMatrix values=".12 .24 .06 0 -.015  .12 .24 .06 0 .02  .1 .2 .05 0 .23  0 0 0 1 0"/></filter>'
        f'<clipPath id="eyes"><path d="{eyes}"/></clipPath><clipPath id="ears"><path d="{ears}"/></clipPath>'
        '<linearGradient id="cloth" x2="0" y2="1"><stop offset="0" stop-color="#5a5f96"/><stop offset=".75" stop-color="#474b80"/><stop offset="1" stop-color="#3a3d6d"/></linearGradient>'
        '<linearGradient id="steel" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#d5dcf2"/><stop offset="1" stop-color="#a3aed4"/></linearGradient></defs>'
        # the headband's tails, behind the head
        f'<path d="M296 112C318 100 330 104 352 92L346 116C334 126 316 126 298 126Z" fill="{RED}" {ln}/><path d="M296 116C314 124 326 138 344 140L330 158C314 152 302 140 294 128Z" fill="{RED_D}" {ln}/>'
        f'<g filter="url(#dark)">{cat}</g><g clip-path="url(#ears)">{cat}</g>'
        # the mask over nose and mouth, down to the edge of the top face
        '<path d="M88 160C120 176 264 176 297 160L297 206C292 214 286 215 278 215H108C100 215 92 214 88 206Z" fill="url(#cloth)"/>'
        '<path d="M150 188c26 8 60 8 84 0M136 202c36 8 78 8 112 0" fill="none" stroke="#33366a" stroke-width="5" stroke-linecap="round"/>'
        f'<g clip-path="url(#eyes)">{cat}</g><path d="{eyes}" fill="none" stroke="#23265a" stroke-width="6"/><path d="M120 180C160 187 226 187 266 180" fill="none" stroke="#8b90c6" stroke-width="4" stroke-linecap="round" opacity=".8"/>'
        # the headband with its steel plate
        f'<path d="M84 98C118 107 152 110 192 110S268 107 301 98V122C268 131 232 134 192 134S118 131 84 122Z" fill="{RED}" {ln}/>'
        f'<path d="M88 116C120 125 154 128 192 128S266 125 297 116V120C266 129 230 132 192 132S120 129 88 120Z" fill="{RED_D}"/><path d="M96 106C112 110 126 112 138 113" fill="none" stroke="{RED_L}" stroke-width="5" stroke-linecap="round"/>'
        f'<rect x="150" y="98" width="85" height="42" rx="12" fill="url(#steel)" {ln}/><g fill="#6a76a8"><ellipse cx="192.500" cy="125" rx="9" ry="7"/><circle cx="179" cy="116" r="4.500"/><circle cx="188" cy="110" r="4.500"/><circle cx="198" cy="110" r="4.500"/><circle cx="207" cy="116" r="4.500"/></g>'
        '<g fill="#8390bd"><circle cx="160" cy="119" r="3"/><circle cx="225" cy="119" r="3"/></g>')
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
    ln = f'stroke="{LINE}" stroke-width="13" stroke-linejoin="round" stroke-linecap="round"'
    # a book lying in front of us: cover, below it the pages and the back cover, a ribbon out of the pages
    yield "icon_book", (
        f'<rect x="48" y="26" width="288" height="332" rx="46" fill="#7b46bd" {ln}/><path d="M62 262H322V318C322 326 316 330 308 330H76C68 330 62 326 62 318Z" fill="#fff4dc"/>'
        '<path d="M66 304H318M66 318H318" stroke="#e3c79c" stroke-width="5"/>'
        f'<path d="M96 296H142V372L119 354 96 372Z" fill="#ffc93a" {ln}/><path d="M97 303H141V312H97Z" fill="#d9920f"/>'
        f'<path d="M94 26H290C316 26 336 46 336 72V252C336 278 316 296 290 296H94C68 296 48 278 48 252V72C48 46 68 26 94 26Z" fill="#b98af0" {ln}/>'
        '<path d="M94 32.500H98V289.500H94C72 289.500 54.500 274 54.500 252V72C54.500 50 72 32.500 94 32.500Z" fill="#9a63dc"/><path d="M100 34V288" stroke="#7b46bd" stroke-width="7"/>'
        '<path d="M56 108H98M56 212H98" stroke="#7b46bd" stroke-width="7"/><path d="M118 278H290C308 278 320 266 320 250" fill="none" stroke="#dcc0ff" stroke-width="9" stroke-linecap="round"/>'
        '<path d="M124 48H170" stroke="#fff" stroke-width="12" stroke-linecap="round" opacity=".9"/><path d="M192 48H198" stroke="#fff" stroke-width="12" stroke-linecap="round" opacity=".9"/>'
        + f'<g style="filter:{YELLOW}">' + put("kcap_blank", 216, 162, 186) + "</g>")
    # three keys and two stars
    star = lambda x, y, k: f'<path transform="translate({x} {y}) scale({k})" d="M0 -26C3 -9 9 -3 26 0 9 3 3 9 0 26 -3 9 -9 3 -26 0 -9 -3 -3 -9 0 -26Z" fill="#ffd23f" stroke="{LINE}" stroke-width="{11 / k:.1f}" stroke-linejoin="round" paint-order="stroke"/>'
    yield "icon_pile", put("cap_frog", 103, 274, 188) + put("cap_puppy", 281, 278, 190) + put("cap_kitty", 192, 122, 204) + star(58, 82, 1.5) + star(334, 112, 1.15)


def main():
    jobs = [(path(f"jar_{k}"), jar(*v), 192, 192) for k, v in JARS.items()]
    for name, draw in CAPS.items():
        jobs += [(path(f"{name}_l{n}"), svg(s), 384, 384) for n, s in zip((6, 7), draw())]
    jobs += [(path(n), svg(s), 384, 384) for n, s in icons()]
    render(jobs)
    print(len(jobs), "pictures")


if __name__ == "__main__":
    main()
