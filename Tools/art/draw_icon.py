"""The app icon: the game's first key (yellow cap, white base) on rays. Launcher icons of every density, the splash
picture (the adaptive foreground) and drawable/ic_app.png, 512 px, also the picture for the store page.

  python Tools/art/draw_icon.py            # needs Pillow and Chrome (or CHROME=<path>); run it after draw_keys.py
"""
import base64, math, os, tempfile
from PIL import Image, ImageDraw
from draw_keys import HERE, path, render

RES = os.path.join(HERE, "..", "..", "android", "app", "src", "main", "res")
DENSITY = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
YELLOW = "sepia(1) saturate(6) hue-rotate(-40deg) brightness(.98)"  # ORANGE in src/game/game.js
SIZE = 0.63  # the key is 217 of 432 high: inside the circle that every launcher shows


def picture(name, style=""):
    with open(path(name), "rb") as f:
        return f'<image href="data:image/png;base64,{base64.b64encode(f.read()).decode()}" width="384" height="384" style="{style}"/>'


def key():
    return (f'<g transform="translate({216 - 192.5 * SIZE} {216 - 211 * SIZE}) scale({SIZE})"><rect x="64" y="130" width="257" height="270" rx="48" fill="#3a2a86" opacity=".32"/>'
            + picture("kbase_nohook") + picture("kcap_blank", f"filter:{YELLOW}") + "</g>")


def rays():
    wedge = lambda a: "M216 216" + "".join(f"L{216 + 400 * math.cos(t):.1f} {216 + 400 * math.sin(t):.1f}" for t in (math.radians(a), math.radians(a + 15))) + "Z"
    return ('<defs><radialGradient id="bg" gradientUnits="userSpaceOnUse" cx="216" cy="216" r="300"><stop offset="0" stop-color="#fff3d6"/><stop offset=".22" stop-color="#efd8fb"/>'
            '<stop offset=".6" stop-color="#ab95ee"/><stop offset="1" stop-color="#8269dc"/></radialGradient></defs><rect width="432" height="432" fill="url(#bg)"/>'
            f'<path d="{"".join(wedge(a) for a in range(0, 360, 30))}" fill="#fff" opacity=".24"/>')


def svg(body, box="0 0 432 432"):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}" width="1024" height="1024">{body}</svg>'


def cut(im, r):
    """Rounded corners, r = radius / size."""
    m = Image.new("L", im.size)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, im.width - 1, im.height - 1), r * im.width, fill=255)
    out = im.convert("RGBA")
    out.putalpha(m)
    return out


def main():
    with tempfile.TemporaryDirectory() as t:
        a, b, c = (os.path.join(t, n + ".png") for n in "abc")
        # a launcher shows the middle 72 of 108 dp: the same cut for the icons without layers
        render([(a, svg(rays()), 1024, 1024), (b, svg(key()), 1024, 1024), (c, svg(rays() + key(), "72 72 288 288"), 1024, 1024)])
        back, front, app = (Image.open(p).convert("RGBA") for p in (a, b, c))
    for d, k in DENSITY.items():
        out = lambda im, n, size, mode="RGBA": im.resize((round(size * k),) * 2, Image.LANCZOS).convert(mode).save(os.path.join(RES, "mipmap-" + d, n + ".png"), optimize=True)
        out(back, "ic_launcher_background", 108, "RGB")
        out(front, "ic_launcher_foreground", 108)
        out(cut(app, 0.22), "ic_launcher", 48)
        out(cut(app, 0.5), "ic_launcher_round", 48)
    app.resize((512, 512), Image.LANCZOS).convert("RGB").save(os.path.join(RES, "drawable", "ic_app.png"), optimize=True)
    print(len(DENSITY) * 4 + 1, "pictures")


if __name__ == "__main__":
    main()
