"""Key art seen as a flat rounded rectangle: straightens the sides of the painted caps and base parts, which are drawn as a
trapezoid (narrow top), and lowers their front wall, so the key does not stand up. Faces, colours and outline width stay;
only the zone between the middle and the edge stretches, the wall loses its middle, the top face grows taller instead.

  python Tools/art/square_keys.py          # Tools/art/src/assets -> public/assets (needs Pillow, numpy)

Run it again when a painted source changes. The plain cap, the finished bases and the Keys icon are drawn by
Tools/art/draw_keys.py instead.
"""
import glob, os
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
SRC = os.path.join(ROOT, "Tools", "art", "src", "assets")
OUT = os.path.join(ROOT, "public", "assets")
SS = 4  # supersampling
TALL = 1.1  # and a little higher than wide; the foot stays where it is
FLAT = 26  # what is left of the front wall of a finished cap, px (its corners and the strip at the foot); painted: about 70
CORNER = 38  # its round corners
FACE = 1.16  # the top face takes over some of the lost height
TAPER = 0.01  # what is left of the taper: the top is 1% narrower


def cap_side():
    """The side of a cap, measured on the plain one (all caps share it): half width at each height above the foot."""
    a = np.asarray(Image.open(os.path.join(SRC, "kcap_blank.png")).convert("RGBA"))[..., 3] / 255
    foot = np.where(a.max(1) > 0.5)[0][-1]
    h = np.arange(48, 176)  # between the rounded corners
    half = np.array([a[foot - k].sum() / 2 for k in h])
    c = np.polyfit(h, half, 3)
    return lambda k: np.where(k < 48, np.polyval(c, 48), np.where(k > 175, np.polyval(c, 175) - (k - 175) * 0.2, np.polyval(c, np.clip(k, 48, 175))))


def square(im, slope, tall=TALL, wall=0.0, face=1.0, rest=FLAT, corner=CORNER):
    """slope: how much the half width of the source grows per pixel down the side, None = a cap (cap_side);
    tall: the stretch in height; wall: height of the painted front wall as a part of the half width, 0 = leave the wall;
    face: further stretch of what is above the wall; rest, corner: what is left of the wall, and its round corners (0 = as painted)."""
    im = im.convert("RGBA")
    n = im.width
    a = np.asarray(im)[..., 3]
    a = a > a.max() / 2  # the first tiers are half transparent
    rows = np.where(a.any(1))[0]
    lo = np.array([np.argmax(r) if r.any() else n for r in a])
    hi = np.array([n - 1 - np.argmax(r[::-1]) if r.any() else -1 for r in a])
    low = rows[rows > rows[0] + (rows[-1] - rows[0]) * 0.55]  # the front wall: no ears, leaves or flames there
    half = (hi - lo + 1) / 2
    wb = half[low].max()
    yb = low[np.argmax(half[low] >= wb - 1)]
    foot = rows[-1]
    cx = np.median([(lo[y] + hi[y]) / 2 for y in low])
    size = wb / 114  # 1 = a finished cap
    # premultiplied, so that no dark fringe comes in from transparent pixels
    f = np.asarray(im, float) / 255
    f[..., :3] *= f[..., 3:]
    big = np.stack([np.asarray(Image.fromarray(f[..., i].astype("f4")).resize((n * SS, n * SS), Image.LANCZOS)) for i in range(4)], -1)
    side = cap_side() if slope is None else None
    top = yb - 130 * size  # above the body (ears, stem) the shift stays the same
    out = np.zeros_like(big)
    xs = (np.arange(n * SS) + 0.5) / SS - 0.5 - cx
    keep = rest * size - 3  # the foot of the wall as painted, the rest of the wall squeezed into 3 px, then the top face
    at = ([0, keep, keep + 3, keep + 3 + 1000 * tall * face], [0, keep, wall * wb, wall * wb + 1000]) if wall else ([0, 1000 * tall], [0, 1000])
    for j in range(n * SS):
        h = foot - ((j + 0.5) / SS - 0.5)
        ys = foot - (float(np.interp(h, *at)) if h > 0 else h)  # the source row
        if not 0 <= ys <= n - 1:
            continue
        row = big[int((ys + 0.5) * SS)]
        y = min(max(ys, top), yb)
        w = wb - slope * (yb - y) if side is None else float(side((foot - ys) / size)) / 114 * wb
        W = wb * (1 - TAPER * (yb - y) / (130 * size))
        e, m = 16 * size, 15 * size  # the outline and its shading / the middle keep their shape
        if wall and corner and h < corner * size:  # a lower wall: the round corner is drawn anew, it starts above the wall
            w = min(w, float(np.interp(min(ys, foot), np.arange(n), half)) + 0.5)
            W -= corner * size - (max(0.0, (corner * size) ** 2 - (corner * size - max(h, 0)) ** 2)) ** 0.5
            e, m = min(e, w * 0.3, W * 0.3), min(m, w * 0.3, W * 0.3)
        d = np.abs(xs)
        src = np.interp(d, [0, m, W - e, W], [0, m, w - e, w])
        src = np.where(d > W, d - (W - w), src) * np.sign(xs) + cx
        p = np.clip((src + 0.5) * SS - 0.5, 0, n * SS - 1)
        i = np.minimum(p.astype(int), n * SS - 2)
        t = (p - i)[:, None]
        out[j] = row[i] * (1 - t) + row[i + 1] * t
    out = np.clip(out.reshape(n, SS, n, SS, 4).mean((1, 3)), 0, 1)
    al = out[..., 3:]
    out[..., :3] = np.where(al > 1e-3, out[..., :3] / np.maximum(al, 1e-3), 0)
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype("u1"), "RGBA")


def one(job):
    p, *how = job
    square(Image.open(p), *how).save(os.path.join(OUT, os.path.relpath(p, SRC)), optimize=True)


def main():
    A = SRC
    # the ghost has a wavy hem instead of a wall: it keeps the waves
    jobs = [(p, None if "_t1" not in p or "kitty" in p else 0.22, TALL, 0.61, FACE, *((42, 0) if "ghost" in p and not p.endswith("_t2.png") else ())) for p in glob.glob(A + "/new/cap_*.png") + [A + "/kcap_banana.png"]]
    jobs += [(p, 0.095, TALL, 0.47, 1.08) for p in glob.glob(A + "/new/base1_*_t?.png")]
    jobs += [(p, 0.09, TALL, 0.27, 1.08) for p in glob.glob(A + "/new/base2_*_t?.png")]
    # whole keys with a pet on top (story intro): only as much as the base needs, and no taller, the ears reach the top
    jobs += [(f"{A}/{n}.png", 0.14, 1.0) for n in ("kk_kitty", "kk_kitty_sad", "kk_puppy", "kk_banana")]
    with ProcessPoolExecutor(min(6, os.cpu_count() or 1)) as ex:
        list(ex.map(one, jobs))
    print(len(jobs), "pictures in", os.path.normpath(OUT))


if __name__ == "__main__":
    main()
