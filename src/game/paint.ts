// Paint: a cap's picture in another colour. The body (the most common colour) takes the paint, with its light and shade;
// the outline, eyes, blush, ears and accessories keep theirs. Works on any cap picture, no extra art needed.

export const PAINT: Record<string, { name: string; hex: string }> = {
  red: { name: "Red", hex: "#f2555f" }, orange: { name: "Orange", hex: "#ff9a3d" }, yellow: { name: "Yellow", hex: "#ffd23f" },
  green: { name: "Green", hex: "#5cc957" }, blue: { name: "Blue", hex: "#4a9df5" }, purple: { name: "Purple", hex: "#a478f5" },
};

type Lab = [number, number, number];
const lin = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const LIN = Float32Array.from({ length: 256 }, (_, i) => lin(i));
const enc = (v: number) => { v = Math.min(1, Math.max(0, v)); return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)); };
export function toLab(r: number, g: number, b: number): Lab {
  const R = LIN[r], G = LIN[g], B = LIN[b];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromLab(L: number, a: number, b: number): Lab {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [enc(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), enc(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), enc(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The body's colour: the fullest bin of the colour plane, dark outline and clear pixels left out. */
export function bodyColour(px: Uint8ClampedArray): Lab {
  const bins = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < px.length; i += 16) { // every 4th pixel is enough
    if (px[i + 3] < 200) continue;
    const [L, a, b] = toLab(px[i], px[i + 1], px[i + 2]); if (L < 0.3) continue;
    const k = Math.round(a / 0.04) * 1000 + Math.round(b / 0.04), v = bins.get(k) || [0, 0, 0, 0];
    v[0]++; v[1] += L; v[2] += a; v[3] += b; bins.set(k, v);
  }
  const top = [...bins.values()].sort((x, y) => y[0] - x[0])[0] || [1, 0.7, 0, 0];
  return [top[1] / top[0], top[2] / top[0], top[3] / top[0]];
}

/** Repaints RGBA pixels in place. */
export function repaint(px: Uint8ClampedArray, hex: string) {
  const [bL, ba, bb] = bodyColour(px), n = parseInt(hex.slice(1), 16), [tL, ta, tb] = toLab(n >> 16, (n >> 8) & 255, n & 255);
  const bodyC = Math.hypot(ba, bb), dark = bL < 0.55 ? 0.24 : 0.36; // a dark body (level 7) sits close to the outline
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue;
    const [L, a, b] = toLab(px[i], px[i + 1], px[i + 2]);
    // How much this pixel belongs to the body: the same colour, or the same hue in a lighter or darker tone. Not the outline.
    const c = Math.hypot(a, b), cos = bodyC > 0.05 && c > 0.02 ? (a * ba + b * bb) / (c * bodyC) : 0;
    const near = Math.max(1 - step(0.05, 0.1, Math.hypot(a - ba, b - bb)), bodyC > 0.05 ? step(0.86, 0.95, cos) * step(0.02, 0.05, c) : 0);
    const w = near * step(dark, dark + (bL < 0.55 ? 0.06 : 0.1), L);
    if (w <= 0) continue;
    const nL = Math.min(0.995, L >= bL ? tL + (L - bL) / (1 - bL) * (1 - tL) : tL * (L / bL) ** 0.9);
    const k = L >= bL ? 1 - ((L - bL) / (1 - bL)) ** 1.3 : 1;
    const [r, g, bl] = fromLab(L + (nL - L) * w, a + (ta * k - a) * w, b + (tb * k - b) * w);
    px[i] = r; px[i + 1] = g; px[i + 2] = bl;
  }
}

const done = new Map<string, string>(), busy = new Set<string>();
/** The painted picture's address, or "" while it is being made (then `ready` is called once). */
export function painted(src: string, color: string, ready: () => void): string {
  const key = src + "|" + color, have = done.get(key);
  if (have !== undefined) return have;
  if (busy.has(key) || !PAINT[color]) return "";
  busy.add(key);
  const im = new Image();
  im.onload = () => {
    const c = document.createElement("canvas"); c.width = im.naturalWidth; c.height = im.naturalHeight;
    const x = c.getContext("2d", { willReadFrequently: true }); if (!x) return;
    x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, c.width, c.height); repaint(d.data, PAINT[color].hex); x.putImageData(d, 0, 0);
    c.toBlob((b) => { busy.delete(key); if (b) { done.set(key, URL.createObjectURL(b)); ready(); } });
  };
  im.onerror = () => busy.delete(key);
  im.src = src;
  return "";
}
