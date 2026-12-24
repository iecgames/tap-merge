"""Measures what is really painted in every item picture, so the merge board can draw each tier bigger than the one before.

  python Tools/art/boxes.py                # public/assets -> src/game/boxes.ts (needs Pillow, numpy)

Run it last, after any change to an item picture (square_keys.py, draw_keys.py, draw_levels.py); test/boxes.test.mjs
fails when a picture has no entry.
"""
import glob, os, re
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
A = os.path.join(ROOT, "public", "assets")


def box(p):
    im = Image.open(p).convert("RGBA")
    a = np.asarray(im)[..., 3]
    a = a > a.max() / 3  # the first tiers are half transparent
    ys, xs = np.where(a.any(1))[0], np.where(a.any(0))[0]
    n = im.width
    w, h = (xs[-1] + 1 - xs[0]) / n, (ys[-1] + 1 - ys[0]) / n
    big = max(w, h)
    # centre x, y, longest side, how big it looks (between its longest side and its area), height of the picture; all / width
    return [(xs[0] + xs[-1] + 1) / 2 / n, (ys[0] + ys[-1] + 1) / 2 / n, big, (big + (w * h) ** 0.5) / 2, im.height / n]


def main():
    out = {}
    for d in (A, os.path.join(A, "new")):  # the game prefers new/
        for p in glob.glob(d + "/*.png"):
            n = os.path.basename(p)[:-4]
            if re.match(r"(cap|base[12]|sw|kd|led)_[a-z]+(_[tl]\d)?$", n) or n == "kcap_banana":
                out["cap_banana" if n == "kcap_banana" else n] = box(p)
    with open(os.path.join(ROOT, "src", "game", "boxes.ts"), "w", encoding="utf8", newline="\n") as f:
        f.write("// Written by Tools/art/boxes.py: [centre x, centre y, longest side, how big it looks, picture height], all / picture width.\n")
        f.write("export const BOX: Record<string, number[]> = {\n")
        f.writelines(f"  {n}: [{', '.join(f'{v:.3f}'.rstrip('0').rstrip('.') for v in b)}],\n" for n, b in sorted(out.items()))
        f.write("};\n")
    print(len(out), "pictures measured")


if __name__ == "__main__":
    main()
