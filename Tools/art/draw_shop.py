"""The pictures of the shop, drawn over the game's own (diamond, ad, caps, pieces).

  python Tools/art/draw_shop.py            # needs Pillow and Chrome (or CHROME=<path>); run it after draw_levels.py
"""
from draw_keys import LINE, path, render
from draw_levels import put, svg

LN = f'stroke="{LINE}" stroke-width="11" stroke-linejoin="round" stroke-linecap="round"'
STAR = "M0 -26L8 -9L26 -7L12 6L16 24L0 15L-16 24L-12 6L-26 -7L-8 -9Z"


def star(x, y, k, fill="#ffd23f"):
    return f'<path transform="translate({x} {y}) scale({k})" d="{STAR}" fill="{fill}" stroke="{LINE}" stroke-width="{10 / k:.1f}" stroke-linejoin="round" paint-order="stroke"/>'


def gems(spots):
    return "".join(put("gem", x, y, s, t) for x, y, s, t in spots)


def piggy():
    pink, dark, light = "#ff9dbd", "#e56f98", "#ffd0e0"
    return (
        f'<path d="M62 214C40 214 34 190 50 182" fill="none" {LN}/>'
        f'<path d="M118 284V326H160V298ZM240 298V326H282V278Z" fill="{dark}" {LN}/>'
        f'<path d="M186 104C266 104 322 144 326 200C330 262 276 304 196 304S62 262 66 200C70 144 118 104 186 104Z" fill="{pink}" {LN}/>'
        f'<path d="M72 226C90 276 140 298 196 298S306 274 320 222C318 262 270 298 196 298S78 268 72 226Z" fill="{dark}"/>'
        f'<path d="M228 116C232 88 254 74 282 76C284 104 276 124 262 136Z" fill="{pink}" {LN}/><path d="M246 112C250 100 258 94 268 92C268 104 264 114 258 120Z" fill="{dark}"/>'
        f'<rect x="286" y="172" width="64" height="58" rx="24" fill="{light}" {LN}/><path d="M308 194v14M328 194v14" stroke="{LINE}" stroke-width="10" stroke-linecap="round"/>'
        f'<circle cx="262" cy="176" r="11" fill="{LINE}"/><circle cx="266" cy="172" r="4" fill="#fff"/><path d="M250 224c10 10 24 10 32 2" fill="none" stroke="{LINE}" stroke-width="8" stroke-linecap="round"/>'
        f'<path d="M100 160C112 138 132 128 152 124" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" opacity=".9"/>'
        f'<rect x="146" y="112" width="70" height="15" rx="7.500" fill="{LINE}"/>' + put("gem", 181, 66, 96))


def chest(body, shade, light, trim, inside):
    return (
        f'<path d="M58 178C58 116 92 92 130 92H254C292 92 326 116 326 178Z" fill="{shade}" {LN}/><path d="M78 172C80 130 104 112 134 112H250C280 112 304 130 306 172Z" fill="#4a2a1c"/>'
        + inside +
        f'<path d="M52 178H332V292C332 306 322 316 308 316H76C62 316 52 306 52 292Z" fill="{body}" {LN}/>'
        f'<path d="M58 270H326V292C326 303 318 310 308 310H76C66 310 58 303 58 292Z" fill="{shade}"/><path d="M70 196H180" stroke="{light}" stroke-width="11" stroke-linecap="round"/>'
        f'<path d="M92 178H124V316H92ZM260 178H292V316H260Z" fill="{trim}" {LN}/>'
        f'<rect x="162" y="190" width="60" height="62" rx="15" fill="{trim}" {LN}/><circle cx="192" cy="214" r="9" fill="{LINE}"/><path d="M192 216v18" stroke="{LINE}" stroke-width="9" stroke-linecap="round"/>')


def slots():
    out = []
    for i in range(6):
        x, y = 42 + i % 3 * 102, 92 + i // 3 * 102
        out.append(f'<rect x="{x}" y="{y}" width="96" height="96" rx="22" fill="{("#fff6df", "#f1dfb7")[i % 2]}" {LN}/><path d="M{x + 16} {y + 80}H{x + 80}" stroke="#d9bd86" stroke-width="8" stroke-linecap="round"/>')
    return ("".join(out) + put("cap_frog_t2", 90, 136, 66) + put("kd_star_t1", 294, 238, 62)
            + f'<circle cx="192" cy="190" r="58" fill="#5fd05a" {LN}/><path d="M192 160V220M162 190H222" stroke="#fff" stroke-width="20" stroke-linecap="round"/>')


PICTURES = {
    "shop_gems1": lambda: gems([(136, 214, 168, -12), (252, 196, 190, 10)]),
    "shop_gems2": lambda: gems([(108, 164, 130, -14), (276, 160, 130, 14), (194, 128, 140, 0), (88, 250, 144, -8), (298, 250, 144, 8), (192, 238, 182, 0)]),
    "shop_gems3": lambda: gems([(192, 74, 112, 0), (116, 118, 118, -14), (268, 118, 118, 14), (192, 152, 130, 0), (68, 206, 118, -16), (316, 206, 118, 16), (130, 218, 136, -6), (254, 218, 136, 6),
                                (62, 296, 118, -10), (322, 296, 118, 10), (128, 306, 136, 0), (256, 306, 136, 0), (192, 280, 156, 0)]),
    "shop_noads": lambda: put("ad", 192, 196, 250) + f'<path d="M96 100L288 292" {LN.replace("11", "44")}/><path d="M96 100L288 292" stroke="#ff4a57" stroke-width="24" stroke-linecap="round"/>',
    "shop_fx": lambda: star(66, 128, 1.5) + star(322, 96, 1.9) + star(332, 264, 1.2, "#ff9fb8") + star(54, 266, 1.2, "#5ec8ff") + put("cap_flame", 192, 204, 224),
    "shop_piggy": piggy,
    "shop_chest1": lambda: chest("#c98a4b", "#97602f", "#eab87c", "#ffd23f", put("cap_puppy_t3", 142, 118, 120, -10) + put("sw_blue_t3", 246, 118, 112, 10)),
    "shop_chest2": lambda: chest("#a673ff", "#7340cf", "#d0b3ff", "#ffd23f", put("cap_cloud_t4", 118, 112, 126, -14) + put("kd_crown_t3", 268, 112, 122, 14) + put("cap_flame_t4", 194, 92, 136)),
    "shop_slots": slots,
}

if __name__ == "__main__":
    render([(path(n), svg(f(), 256, 384), 256, 256) for n, f in PICTURES.items()])
    print(len(PICTURES), "pictures")
