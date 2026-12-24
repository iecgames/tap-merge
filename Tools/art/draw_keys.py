"""The plain cap and the finished key bases, drawn as rounded rectangles. Cap: a top face as wide as the cap, a wall in
front. Base: wider than the cap, a recess the cap sits in, a lip and a wall in front. Writes the vector sources to
Tools/art/keys/*.svg and the pictures to public/assets.

  python Tools/art/draw_keys.py            # needs Pillow and Chrome (or CHROME=<path>)

The plain cap (kcap_blank) is white: the game's filters colour it (the first, yellow key is this cap).
Same canvas for all (384 px, a cap's foot at y 292, square_keys.py), so cap and base fit without an offset.
The 2-key base is 540 wide: its two caps are 238.4 apart (src/platform.css, .core.c2).
"""
import os, re, subprocess, tempfile
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "public", "assets")
CHROME = os.environ.get("CHROME", r"C:\Program Files\Google\Chrome\Application\chrome.exe")
LINE = "#010d47"
TOP, LIP, FOOT, R = 95, 327, 379, 46  # back edge, front edge of the top face, foot of the wall, corner
MARGIN = 131.5  # from a cap's middle to the side of the base (the cap: 114)
SKIN = {  # top face, wall, wall's light corners, recess floor, recess walls
    "white": ("#fff8ea", "#ecc9ae", "#fae3d0", "#efd3bf", "#c99f86"),
    "mint": ("#cdffe7", "#86cba8", "#aeeacb", "#9edabd", "#67a587"),
    "pink": ("#ffbdd5", "#e685a8", "#ffa9c7", "#f499ba", "#b95a7c"),
    "wood": ("#efb260", "#c98a42", "#e5a653", "#d4984d", "#a86d31"),
}
STAR, ICON = (270, 30, 370, 136), 0.86  # the star's box in the painted icon; size of the cap in the icon
JOBS = [("kcap_blank", None, 1), ("kbase_nohook", "white", 1), ("base1_mint", "mint", 1), ("base1_pink", "pink", 1), ("base1_wood", "wood", 1),
        ("core2_white", "white", 2), ("base2_mint", "mint", 2), ("base2_pink", "pink", 2)]


def path(name):
    """kcap_* are the older set (public/assets), the rest is in public/assets/new."""
    return os.path.join(OUT, *([] if name.startswith("kcap") else ["new"]), name + ".png")


def cap():
    x0, x1, y0, y1, lip = 82, 303, 46.5, 288, 216  # middle of the outline; lip: front edge of the top face
    w, a, b = x1 - x0, x0 + 9, x1 - 9  # a, b: sides of the top face
    s = lambda px: f"{px / w:.4f}"

    def grad(name, stops, down=False):
        return (f'<linearGradient id="{name}"' + (' x2="0" y2="1"' if down else "") + ">"
                + "".join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in stops) + "</linearGradient>")

    return "".join([
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 384 384" width="768" height="768"><defs>',
        # sides and wall, the darker strip at the foot: light corners of a fixed width; the top face
        grad("w", [(0, "#fff3e9"), (s(9), "#f3dfd9"), (s(24), "#f7e6e2"), (s(34), "#dbbfb8"), (s(w - 36), "#d4b6b0"), (s(w - 24), "#e4cecb"), (s(w - 8), "#dcc3c0"), (1, "#cfb0ad")]),
        grad("d", [(0, "#c3a4a3"), (s(24), "#c7a8a6"), (s(40), "#ae8a8c"), (s(w - 40), "#a58186"), (s(w - 24), "#c19b99"), (1, "#a88589")]),
        grad("t", [(0, "#fffaf8"), (0.12, "#fcefed"), (0.8, "#faebe8"), (1, "#fdf3f0")], True),
        f'<filter id="s"><feGaussianBlur stdDeviation="4"/></filter><clipPath id="b"><rect x="{x0}" y="{y0}" width="{w}" height="{y1 - y0}" rx="44"/></clipPath></defs>',
        f'<g clip-path="url(#b)"><rect x="{x0}" y="{y0}" width="{w}" height="{y1 - y0}" fill="url(#w)"/>',
        f'<rect x="{a + 6}" y="{y0 + 30}" width="{b - a - 12}" height="{lip - y0 - 23}" rx="34" fill="#8c6468" opacity=".3" filter="url(#s)"/>',
        f'<path d="M{x0} {y1 - 52}C{x0 + 3} {y1 - 30} {x0 + 20} {y1 - 20} {x0 + 44} {y1 - 20}H{x1 - 44}C{x1 - 20} {y1 - 20} {x1 - 3} {y1 - 30} {x1} {y1 - 52}V{y1}H{x0}Z" fill="url(#d)"/>',
        f'<rect x="{a}" y="{y0 + 7}" width="{b - a}" height="{lip - y0 - 7}" rx="37" fill="url(#t)"/>',
        # light: the rim, stronger on the front edge with a gap and a dash; spots
        f'<rect x="{a + 2}" y="{y0 + 9}" width="{b - a - 4}" height="{lip - y0 - 11}" rx="35" fill="none" stroke="#fff" stroke-width="4" opacity=".6"/>',
        f'<path d="M{a + 3} {lip - 66}V{lip - 37}A34 34 0 0 0 {a + 37} {lip - 3}H{a + 52}M{a + 67} {lip - 3}h9M{b - 70} {lip - 3}H{b - 37}A34 34 0 0 0 {b - 3} {lip - 37}v-16" fill="none" stroke="#fff" stroke-width="6.5" stroke-linecap="round"/>',
        '<g fill="#fff">' + "".join(f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" transform="rotate({t} {x} {y})"/>' for x, y, rx, ry, t in (
            (a + 35, y0 + 33, 19, 11, -32), (a + 65, y0 + 20, 7, 4, -8), (a + 20, y0 + 57, 6, 6, 0), (b - 26, lip - 28, 12, 7, -48))),
        f'</g></g><rect x="{x0}" y="{y0}" width="{w}" height="{y1 - y0}" rx="44" fill="none" stroke="{LINE}" stroke-width="7"/></svg>',
    ]), 768


def base(skin, keys):
    top, wall, light, floor, deep = SKIN[skin]
    w = 384 if keys == 1 else 540
    mid = [192.5] if keys == 1 else [270 - 119.2, 270 + 119.2]
    x0, x1 = mid[0] - MARGIN, mid[-1] + MARGIN
    bw = x1 - x0
    s = lambda px: f"{px / bw:.4f}"  # wall shading: light corners of a fixed width
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} 384" width="{w * 2}" height="768"><defs>'
         f'<linearGradient id="w"><stop offset="0" stop-color="{light}"/><stop offset="{s(30)}" stop-color="{light}"/><stop offset="{s(35)}" stop-color="{wall}"/>'
         f'<stop offset="{s(bw - 48)}" stop-color="{wall}"/><stop offset="{s(bw - 43)}" stop-color="{light}"/><stop offset="{s(bw - 24)}" stop-color="{light}"/><stop offset="{s(bw - 19)}" stop-color="{wall}"/></linearGradient>'
         f'<linearGradient id="d" x2="0" y2="1"><stop offset="0" stop-color="{deep}"/><stop offset=".25" stop-color="{floor}"/><stop offset=".85" stop-color="{floor}"/><stop offset="1" stop-color="{deep}"/></linearGradient>'
         f'<clipPath id="b"><rect x="{x0}" y="{TOP}" width="{bw}" height="{FOOT - TOP}" rx="{R}"/></clipPath></defs>'
         f'<g clip-path="url(#b)"><rect x="{x0}" y="{TOP}" width="{bw}" height="{FOOT - TOP}" fill="url(#w)"/>'
         f'<rect x="{x0}" y="{FOOT - 12}" width="{bw}" height="12" fill="{deep}" opacity=".35"/>'
         f'<rect x="{x0}" y="{TOP - 20}" width="{bw}" height="{LIP - TOP + 20}" rx="{R}" fill="{top}"/>']
    if skin == "wood":
        o.append(f'<g fill="none" stroke="{wall}" stroke-width="3.5" opacity=".55">' + "".join(
            f'<path d="M{x0} {y}' + "".join(f"q16 {-9 if i % 2 else 9} 33 0" for i in range(int(bw / 33) + 1)) + '"/>' for y in range(TOP + 10, FOOT, 15)) + "</g>")
    # light on the front edge of the top face, with a gap and a dash as on the caps
    y, r, a, b = LIP - 4, R - 8, x0 + 8, x1 - 8
    o.append(f'<g fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" opacity="{".6" if skin == "wood" else ".95"}">'
             f'<path d="M{a} {y - r - 14}V{y - r}A{r} {r} 0 0 0 {a + r} {y}H{a + r + 10}M{a + r + 24} {y}h6M{b - r - 40} {y}H{b - r}A{r} {r} 0 0 0 {b} {y - r}v-8"/></g>')
    for c in mid:
        o.append(f'<rect x="{c - 101}" y="124" width="202" height="181" rx="32" fill="{deep}"/><rect x="{c - 93}" y="146" width="186" height="156" rx="26" fill="url(#d)"/>'
                 # the switch: housing and cross stem
                 f'<rect x="{c - 52}" y="196" width="104" height="104" rx="14" fill="#8f9cc6" stroke="#4a5587" stroke-width="5"/><rect x="{c - 40}" y="206" width="80" height="72" rx="10" fill="#b4c0e4"/>'
                 f'<path d="M{c - 9} 216h18v18h18v18h-18v18h-18v-18h-18v-18h18z" fill="#eef2ff" stroke="#4a5587" stroke-width="4" stroke-linejoin="round"/>')
    o.append(f'</g><rect x="{x0}" y="{TOP}" width="{bw}" height="{FOOT - TOP}" rx="{R}" fill="none" stroke="{LINE}" stroke-width="8"/></svg>')
    return "".join(o), w * 2


def keys_icon():
    """The Keys upgrade: the plain cap with the star of the painted icon."""
    im = Image.open(os.path.join(HERE, "src", "assets", "new", "icon_keys.png")).convert("RGBA")
    star = im.crop(STAR)
    k = Image.open(os.path.join(OUT, "kcap_blank.png")).resize((round(384 * ICON),) * 2, Image.LANCZOS)
    im = Image.new("RGBA", im.size)
    im.alpha_composite(k, (round(185 - 192.5 * ICON), round(293 - 292 * ICON)))
    im.alpha_composite(star, STAR[:2])
    im.save(path("icon_keys"), optimize=True)


def render(jobs):
    """Draws (path, svg, width, height) with Chrome, all in one page, and writes each as a PNG."""
    y, cells, html = 0, [], ['<body style="margin:0">']
    for out, svg, w, h in jobs:
        uniq = re.sub(r'(id="|url\(#|href="#)(\w+)\b', rf'\g<1>\g<2>_{y}', svg)  # one page, one id each
        html.append(f'<div style="position:absolute;left:0;top:{y}px">{uniq}</div>')
        cells.append((out, w, h, y))
        y += h
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as t:
        page, shot = os.path.join(t, "p.html"), os.path.join(t, "p.png")
        with open(page, "w") as f:
            f.write("".join(html))
        subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1", "--default-background-color=00000000",
                        f"--user-data-dir={os.path.join(t, 'c')}", f"--window-size=1080,{y}", f"--screenshot={shot}", "file:///" + page.replace("\\", "/")],
                       check=True, timeout=60, capture_output=True)
        im = Image.open(shot).convert("RGBA")
        for out, w, h, top in cells:
            im.crop((0, top, w, top + h)).save(out, optimize=True)


def main():
    os.makedirs(os.path.join(HERE, "keys"), exist_ok=True)
    jobs = []
    for name, skin, keys in JOBS:
        svg, w = base(skin, keys) if skin else cap()
        with open(os.path.join(HERE, "keys", name + ".svg"), "w", newline="\n") as f:
            f.write(svg + "\n")
        jobs.append((path(name), svg, w, 768))
    render(jobs)
    keys_icon()
    print(len(jobs) + 1, "pictures in", os.path.normpath(OUT))


if __name__ == "__main__":
    main()
