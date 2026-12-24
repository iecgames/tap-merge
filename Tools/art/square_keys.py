"""Key art seen as a rounded rectangle: straightens the sides of the prototype's caps and base parts, which it draws
as a trapezoid (narrow top). Faces, colours and outline width stay; only the zone between the middle and the edge stretches.

  python Tools/art/square_keys.py          # public/assets -> public/art/keys (needs Pillow, numpy)

Run it again when a sync changes a cap or a base part. The plain cap, the finished bases and the Keys icon are drawn by
Tools/art/draw_keys.py instead.
"""
import glob, os
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
OUT = os.path.join(ROOT, "public", "art", "keys")
SS = 4  # supersampling
TALL = 1.1  # and a little higher than wide; the foot stays where it is
TAPER = 0.01  # what is left of the taper: the top is 1% narrower


def cap_side():
    """The side of a cap, measured on the plain one (all caps share it): half width at each height above the foot."""
    a = np.asarray(Image.open(os.path.join(ROOT, "public/assets/kcap_blank.png")).convert("RGBA"))[..., 3] / 255
    foot = np.where(a.max(1) > 0.5)[0][-1]
    h = np.arange(48, 176)  # between the rounded corners
    half = np.array([a[foot - k].sum() / 2 for k in h])
    c = np.polyfit(h, half, 3)
    return lambda k: np.where(k < 48, np.polyval(c, 48), np.where(k > 175, np.polyval(c, 175) - (k - 175) * 0.2, np.polyval(c, np.clip(k, 48, 175))))


def square(im, slope, tall=TALL):
    """slope: how much the half width of the source grows per pixel down the side, None = a cap (cap_side);
    tall: the stretch in height."""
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
    for j in range(n * SS):
        ys = foot - (foot - ((j + 0.5) / SS - 0.5)) / tall  # the source row
        if not 0 <= ys <= n - 1:
            continue
        row = big[int((ys + 0.5) * SS)]
        y = min(max(ys, top), yb)
        w = wb - slope * (yb - y) if side is None else float(side((foot - ys) / size)) / 114 * wb
        W = wb * (1 - TAPER * (yb - y) / (130 * size))
        e, m = 16 * size, 15 * size  # the outline and its shading / the middle keep their shape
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
    square(Image.open(p), *how).save(os.path.join(OUT, os.path.basename(p)), optimize=True)


def main():
    os.makedirs(OUT, exist_ok=True)
    A = os.path.join(ROOT, "public", "assets")
    jobs = [(p, None) for p in glob.glob(A + "/new/cap_*.png") + [A + "/kcap_banana.png"]]
    jobs += [(p, 0.095) for p in glob.glob(A + "/new/base1_*_t?.png")]
    jobs += [(p, 0.09) for p in glob.glob(A + "/new/base2_*_t?.png")]
    # whole keys with a pet on top (story intro): only as much as the base needs, and no taller, the ears reach the top
    jobs += [(f"{A}/{n}.png", 0.14, 1.0) for n in ("kk_kitty", "kk_kitty_sad", "kk_puppy", "kk_banana")]
    with ProcessPoolExecutor(min(6, os.cpu_count() or 1)) as ex:
        list(ex.map(one, jobs))
    print(len(os.listdir(OUT)), "pictures in", os.path.normpath(OUT))


if __name__ == "__main__":
    main()
