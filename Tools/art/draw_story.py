"""The keys with a pet on top (story intro): the pets of the painted pictures, on the game's own white key.

  python Tools/art/draw_story.py           # needs Pillow, numpy, scipy; run it after draw_keys.py
"""
import os
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as nd
from draw_keys import OUT, path
from square_keys import SRC

N = 4  # the cut is made on the enlarged picture, for smooth edges
RIM = {"kk_kitty": 8, "kk_kitty_sad": 8, "kk_puppy": 8, "kk_banana": 7}  # width of the pet's outline, px of the source
FOOT, WIDE, HIGH = 206, 190, 200  # where the pet sits on the cap, and how big it may be (384 px canvas)


def pet(name):
    """The pet alone: what the light parts of the key, spreading up to a dark outline, do not reach."""
    im = Image.open(os.path.join(SRC, name + ".png")).convert("RGBA")
    big = np.asarray(im.resize((im.width * N,) * 2, Image.LANCZOS), float)
    dark = (big[..., :3] @ [0.3, 0.59, 0.11] < 62) & (big[..., 3] > 128)
    parts, _ = nd.label(~dark)
    h, w = dark.shape
    key = {parts[0, 0]} | {parts[int(y * h), int(x * w)] for x, y in ((0.2, 0.7), (0.5, 0.72), (0.83, 0.6), (0.5, 0.92))}  # outside, the cap's face and wall, the base
    inside = ~np.isin(parts, list(key)) & ~dark
    parts, n = nd.label(inside)
    size = nd.sum(inside, parts, range(1, n + 1))
    mid = np.array(nd.center_of_mass(inside, parts, range(1, n + 1))) / (h, w)
    pet_part = (size > size.max() * 0.004) & (mid[:, 0] < 0.7) & (mid[:, 1] < 0.77)  # not the switch below, not the key ring on the right
    body = nd.binary_fill_holes(np.isin(parts, 1 + np.where(pet_part)[0]))
    shape = nd.binary_fill_holes((nd.distance_transform_edt(~body) <= RIM[name] * N) & (dark | body))
    # opened with a disc and smoothed: takes off the stubs where the key's outline met the pet's
    r = 4.5 * N
    shape = nd.distance_transform_edt(nd.distance_transform_edt(shape) <= r) < r
    parts, n = nd.label(nd.gaussian_filter(shape * 1.0, 1.6 * N) > 0.5)
    shape = parts == 1 + np.argmax(nd.sum(parts > 0, parts, range(1, n + 1)))
    # the rim takes the colour of the outline a little further in: no light fringe of the old key
    near = nd.distance_transform_edt(~nd.binary_erosion(shape, iterations=2 * N), return_distances=False, return_indices=True)
    rgb = big[..., :3][tuple(near)]
    out = np.dstack([rgb, nd.gaussian_filter(shape * 255.0, 0.35 * N)])
    out = Image.fromarray(np.clip(out, 0, 255).astype("u1"), "RGBA")
    return out.crop(out.getbbox())


def main():
    base, cap = (Image.open(path(n)).convert("RGBA") for n in ("kbase_nohook", "kcap_blank"))
    k = base.width / 384
    for name in RIM:
        p = pet(name)
        s = min(WIDE * k / p.width, HIGH * k / p.height)
        p = p.resize((round(p.width * s), round(p.height * s)), Image.LANCZOS)
        at = (round(192.5 * k - p.width / 2), round(FOOT * k - p.height))
        im = Image.alpha_composite(base, cap)
        # its shadow on the cap
        a = Image.new("L", im.size)
        a.paste(p.getchannel("A"), (at[0] + round(5 * k), at[1] + round(7 * k)))
        on = np.minimum(np.asarray(a.filter(ImageFilter.GaussianBlur(2 * k))) * 0.4, np.asarray(cap.getchannel("A")) * (np.arange(im.height) < 214 * k)[:, None])
        im.alpha_composite(Image.merge("RGBA", [Image.new("L", im.size, v) for v in (120, 80, 100)] + [Image.fromarray(on.astype("u1"))]))
        im.alpha_composite(p, at)
        im.save(os.path.join(OUT, name + ".png"), optimize=True)
    print(len(RIM), "pictures")


if __name__ == "__main__":
    main()
