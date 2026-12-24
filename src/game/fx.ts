// Tap effects of the caps: one canvas over the play screen, vector sprites drawn once and reused.
// A cap's kind is its item id; the plain cap has none ("plain" with the effect pack). Level 5, 6, 7 = more and bigger. Flame, cloud also grow with
// `heat` (0..1, how fast the player taps). Numbers of pieces are capped, so fast tapping stays smooth.
import type { Rnd } from "./drops.ts";

const LINE = "#010d47", TAU = Math.PI * 2, MAX = 150;
export interface Part {
  s: string; x: number; y: number; vx: number; vy: number; g: number; rot: number; vr: number;
  /** Size at birth and at death (1 = 64 px), life in seconds, peak opacity, seconds before it shows. */
  a: number; b: number; life: number; op: number; wait: number;
  t: number;
  /** Bounces on this height once or twice. */
  floor?: number;
  /** Sways sideways while it rises. */
  sway?: number;
}
const P = (s: string, x: number, y: number, o: Partial<Part>): Part => ({ s, x, y, vx: 0, vy: 0, g: 0, rot: 0, vr: 0, a: 0.5, b: 0.5, life: 0.8, op: 1, wait: 0, t: 0, ...o });

/** What each effect is called in the Collection; "plain" = a key without a cap of its own, only with the effect pack. */
export const FX: Record<string, string> = {
  cap_kitty: "Paw prints", cap_puppy: "Bouncy bones", cap_frog: "Water splash", cap_flame: "Embers: tap fast to burn", cap_ghost: "Rising ghosts",
  cap_cloud: "Rain and lightning", cap_banana: "Flying peels", cap_melon: "Seeds and juice", plain: "Shooting stars",
};

let step = 0, zap = 0; // where the next paw goes; taps until the next lightning
/** The pieces of one tap at (x, y), the middle of the key; r = half the key's width in px. */
export function tapParts(kind: string, lv: number, x: number, y: number, r: number, heat: number, rnd: Rnd): Part[] {
  if (!FX[kind]) return [];
  const up = Math.min(2, Math.max(0, lv - 5)), k = r / 68 * (1 + 0.15 * up), out: Part[] = [], sp = (m: number) => (rnd() - 0.5) * 2 * m;
  const many = (n: number, f: (i: number) => Part) => { for (let i = 0; i < n; i++) out.push(f(i)); };
  switch (kind) {
    case "cap_kitty": // prints walk round the key; golden at level 7
      many(1 + up, (i) => { const a = (step++ * 0.62) % TAU, d = r * (1.32 + 0.26 * i + 0.08 * (step % 2)); return P(up === 2 && i === 0 ? "pawgold" : "paw", x + Math.cos(a) * d, y + Math.sin(a) * d * 0.95, { rot: a + Math.PI / 2, a: 0.62 * k, b: 0.56 * k, life: 1 + 0.2 * up, op: 0.95 }); });
      break;
    case "cap_puppy":
      many(1 + up, () => P("bone", x + sp(r * 0.5), y - r * 0.6, { vx: sp(170), vy: -330 - rnd() * 150, g: 1050, vr: sp(9), rot: rnd() * TAU, a: 0.5 * k, b: 0.5 * k, life: 1.25, floor: y + r * 1.15 }));
      break;
    case "cap_frog":
      many(4 + 2 * up, () => { const a = -Math.PI / 2 + sp(1.25), v = 260 + rnd() * 190; return P("drop", x + Math.cos(a) * r * 0.8, y - r * 0.35, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 950, a: (0.26 + rnd() * 0.2) * k, b: 0.12 * k, life: 0.75, rot: sp(0.3) }); });
      out.push(P("ring", x, y + r * 0.95, { a: 1.2 * k, b: (3.4 + 0.5 * up) * k, life: 0.45, op: 0.7 }));
      break;
    case "cap_flame":
      many(1 + up + Math.round(heat * 4), () => P(rnd() < 0.55 + 0.3 * heat ? "flame" : "ember", x + sp(r * 1.05), y + r * (0.3 - rnd() * 0.9), { vx: sp(35), vy: -120 - rnd() * 130 - heat * 130, a: (0.36 + rnd() * 0.16 + heat * 0.34) * k, b: 0.06, life: 0.65 + rnd() * 0.35 + heat * 0.2, rot: sp(0.25), sway: 14 }));
      break;
    case "cap_ghost":
      many(1 + (up && rnd() < 0.5 * up ? 1 : 0), () => P("ghost", x + sp(r * 0.9), y - r * 0.4, { vy: -125 - rnd() * 60, a: 0.45 * k, b: (0.95 + 0.15 * up) * k, life: 1.15, op: 0.62, sway: 26 }));
      break;
    case "cap_cloud": {
      many(3 + 2 * up, () => P("rain", x + sp(r * 1.25), y - r * 1.75 + sp(12), { vx: -25, vy: 430 + rnd() * 90, a: 0.3 * k, b: 0.3 * k, life: 0.55, op: 0.9, rot: 0.06 }));
      out.push(P("nimbus", x + sp(6), y - r * 1.85, { a: 1.5 * k, b: 1.55 * k, life: 0.55, op: 0.9 }));
      if (++zap >= 10 - 2 * up - Math.round(heat * 3)) { zap = 0; const bx = x + sp(r * 0.9); out.push(P("bolt", bx, y - r * 0.85, { a: 1.35 * k, b: 1.45 * k, life: 0.34, rot: sp(0.12) }), P("flash", bx, y - r * 0.6, { a: 3.4 * k, b: 4.6 * k, life: 0.26, op: 0.85 })); }
      break;
    }
    case "cap_banana":
      many(1 + up, () => { const a = -Math.PI / 2 + sp(1), v = 300 + rnd() * 160; return P("peel", x + Math.cos(a) * r * 0.7, y - r * 0.4, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 900, vr: sp(8), rot: rnd() * TAU, a: 0.52 * k, b: 0.46 * k, life: 1 }); });
      break;
    case "plain":
      many(2 + up, () => { const a = -Math.PI / 2 + sp(1.5), v = 260 + rnd() * 240; return P("star", x + Math.cos(a) * r * 0.8, y - r * 0.3, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 780, vr: sp(9), rot: rnd() * TAU, a: (0.3 + rnd() * 0.2) * k, b: 0.1 * k, life: 0.9 }); });
      break;
    case "cap_melon":
      many(3 + up, () => { const a = -Math.PI / 2 + sp(1.4), v = 280 + rnd() * 220; return P("seed", x + Math.cos(a) * r * 0.8, y - r * 0.3, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 950, vr: sp(10), rot: rnd() * TAU, a: 0.24 * k, b: 0.24 * k, life: 0.8 }); });
      many(2 + up, () => { const a = -Math.PI / 2 + sp(1.5), v = 220 + rnd() * 180; return P("juice", x + Math.cos(a) * r * 0.7, y - r * 0.3, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 900, a: (0.26 + rnd() * 0.2) * k, b: 0.1 * k, life: 0.7 }); });
  }
  return out;
}

const BOOM: Record<string, string[]> = { cap_kitty: ["paw", "pawgold"], cap_puppy: ["bone"], cap_frog: ["drop"], cap_flame: ["flame", "ember"], cap_ghost: ["ghost"], cap_cloud: ["rain", "bolt"], cap_banana: ["peel"], cap_melon: ["seed", "juice"] };
/** The big one, when the tap meter is full: a flash, two rings, the cap's pieces and stars in every direction. */
export function boomParts(kind: string, x: number, y: number, r: number, rnd: Rnd): Part[] {
  const k = r / 68, set = [...(BOOM[kind] || []), "star"], n = 38;
  const out = [P("flash", x, y, { a: 2 * k, b: 9 * k, life: 0.4, op: 1 }), P("ring", x, y, { a: 1.5 * k, b: 9 * k, life: 0.55, op: 0.9 }), P("ring", x, y, { a: 1 * k, b: 7 * k, life: 0.6, op: 0.7, wait: 0.12 })];
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU + rnd() * 0.2, v = (260 + rnd() * 420) * k, s = set[i % set.length];
    out.push(P(s, x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, { vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, g: s === "ghost" || s === "flame" ? -60 : 620, vr: (rnd() - 0.5) * 12, rot: rnd() * TAU, a: (0.45 + rnd() * 0.4) * k * (s === "seed" ? 0.6 : 1), b: 0.12 * k, life: 0.9 + rnd() * 0.5 }));
  }
  return out;
}

// ---- drawing. Every sprite is 64 x 64 around (0, 0).
type C = CanvasRenderingContext2D;
const fill = (c: C, d: string, f: string, w = 5) => { const p = new Path2D(d); if (w) { c.lineWidth = w * 2; c.strokeStyle = LINE; c.stroke(p); } c.fillStyle = f; c.fill(p); };
const oval = (x: number, y: number, a: number, b: number) => `M${x - a} ${y}a${a} ${b} 0 1 0 ${2 * a} 0a${a} ${b} 0 1 0 ${-2 * a} 0Z`;
const shine = (c: C, d: string, w = 4) => { c.lineWidth = w; c.strokeStyle = "rgba(255,255,255,.9)"; c.stroke(new Path2D(d)); };
const PAW = oval(0, 9, 14, 11) + oval(-18, -3, 6, 8) + oval(-7, -15, 6, 8) + oval(7, -15, 6, 8) + oval(18, -3, 6, 8);
const glow = (c: C, r: number, stops: [number, string][]) => { const g = c.createRadialGradient(0, 0, 0, 0, 0, r); for (const [o, s] of stops) g.addColorStop(o, s); c.fillStyle = g; c.fillRect(-r, -r, 2 * r, 2 * r); };
const DRAW: Record<string, (c: C) => void> = {
  paw: (c) => fill(c, PAW, "#ff9fb8", 3), pawgold: (c) => fill(c, PAW, "#ffd23f", 3),
  bone: (c) => { fill(c, "M-15 -6C-13 -16 -27 -18 -26 -8C-33 -5 -31 6 -24 5C-23 15 -12 13 -14 6L14 6C12 13 23 15 24 5C31 6 33 -5 26 -8C27 -18 13 -16 15 -6Z", "#fff6e2"); shine(c, "M-10 -1H6", 3); },
  drop: (c) => { fill(c, "M0 -24C9 -10 17 0 17 10A17 17 0 0 1 -17 10C-17 0 -9 -10 0 -24Z", "#5ec8ff"); shine(c, "M-8 9C-8 14 -5 17 -2 18"); },
  juice: (c) => { fill(c, "M0 -24C9 -10 17 0 17 10A17 17 0 0 1 -17 10C-17 0 -9 -10 0 -24Z", "#ff5a62"); shine(c, "M-8 9C-8 14 -5 17 -2 18"); },
  ring: (c) => { c.lineWidth = 3.5; c.strokeStyle = "#fff"; c.beginPath(); c.arc(0, 0, 27, 0, TAU); c.stroke(); },
  flame: (c) => { fill(c, "M2 -28C6 -14 20 -8 20 9A20 18 0 0 1 -20 9C-20 -2 -13 -6 -12 -15C-7 -13 -5 -9 -4 -6C0 -11 3 -18 2 -28Z", "#ff6a1f", 4); fill(c, "M1 -8C4 0 11 3 11 12A11 11 0 0 1 -11 12C-11 5 -4 2 1 -8Z", "#ffd84a", 0); },
  ember: (c) => glow(c, 26, [[0, "#fff3b0"], [0.35, "#ffb02e"], [1, "rgba(255,90,20,0)"]]),
  ghost: (c) => { fill(c, "M-20 26V-4A20 21 0 0 1 20 -4V26L13 19L6.500 26L0 19L-6.500 26L-13 19Z", "#eef0ff", 4); fill(c, oval(-7, -5, 3.5, 5) + oval(7, -5, 3.5, 5) + oval(0, 6, 3.5, 4), LINE, 0); },
  rain: (c) => fill(c, "M0 -26C5 -10 9 2 9 11A9 9 0 0 1 -9 11C-9 2 -5 -10 0 -26Z", "#6fc4ff", 3),
  nimbus: (c) => { fill(c, "M-18 14C-31 14 -31 -3 -19 -4C-19 -18 -1 -21 4 -10C14 -17 26 -8 21 1C31 3 29 14 19 14Z", "#8fa3cf", 3); shine(c, "M-13 -5C-12 -10 -7 -12 -4 -11", 3); },
  bolt: (c) => { fill(c, "M6 -29L-14 3H-2L-8 29L15 -6H2L12 -29Z", "#ffe14a", 4); },
  flash: (c) => glow(c, 32, [[0, "rgba(255,255,255,.95)"], [0.4, "rgba(255,246,190,.5)"], [1, "rgba(255,240,170,0)"]]),
  peel: (c) => { fill(c, "M-3 -24H5L6 -15C18 -8 25 6 23 21C14 17 9 9 7 1C8 12 4 21 -4 27C-9 19 -9 9 -5 0C-9 9 -16 15 -25 16C-24 2 -16 -10 -4 -15Z", "#ffd53a", 4); fill(c, "M-3 -24H5V-18H-3Z", "#8a5a2b", 0); },
  seed: (c) => { fill(c, "M0 -22C12 -8 15 4 12 13A13 11 0 0 1 -12 13C-15 4 -12 -8 0 -22Z", "#3a2230"); shine(c, "M-5 2V10", 5); },
  star: (c) => { fill(c, "M0 -26L8 -9L26 -7L12 6L16 24L0 15L-16 24L-12 6L-26 -7L-8 -9Z", "#ffd23f", 4); },
};

export class TapFx {
  private cv: HTMLCanvasElement;
  private c: C;
  private parts: Part[] = [];
  private art = new Map<string, HTMLCanvasElement>();
  private dpr = 1;
  private calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
  constructor(cv: HTMLCanvasElement) {
    this.cv = cv; this.c = cv.getContext("2d")!;
    const size = () => { this.dpr = Math.min(2, devicePixelRatio || 1); cv.width = Math.round(cv.clientWidth * this.dpr); cv.height = Math.round(cv.clientHeight * this.dpr); };
    size(); new ResizeObserver(size).observe(cv);
  }
  private sprite(s: string) {
    let k = this.art.get(s); if (k) return k;
    const q = 1.3 * this.dpr; k = document.createElement("canvas"); k.width = k.height = Math.round(80 * q);
    const c = k.getContext("2d")!; c.scale(q, q); c.translate(40, 40); c.lineJoin = c.lineCap = "round"; DRAW[s](c);
    this.art.set(s, k); return k;
  }
  add(list: Part[]) {
    if (this.calm) return;
    const over = this.parts.length + list.length - MAX; if (over > 0) this.parts.splice(0, over); // the oldest go first
    this.parts.push(...list);
  }
  /** The whole canvas, whatever transform the last piece left behind. */
  private wipe() { this.c.setTransform(1, 0, 0, 1, 0, 0); this.c.clearRect(0, 0, this.cv.width, this.cv.height); }
  clear() { if (this.parts.length) { this.parts = []; this.wipe(); } }
  get count() { return this.parts.length; }
  frame(dt: number) {
    if (!this.parts.length) return;
    const { c, dpr } = this; this.wipe(); // smoothing stays at the default (low): "high" halves the frame rate on a weak phone
    this.parts = this.parts.filter((p) => {
      if (p.wait > 0) { p.wait -= dt; return true; }
      p.t += dt; if (p.t >= p.life) return false;
      p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      if (p.floor !== undefined && p.y > p.floor && p.vy > 0) { p.y = p.floor; p.vy *= -0.5; p.vx *= 0.7; p.vr *= 0.6; }
      const u = p.t / p.life, z = (p.a + (p.b - p.a) * u) * Math.min(1, 0.45 + p.t * 7), x = p.x + (p.sway ? Math.sin(p.t * 6 + p.a * 40) * p.sway * u : 0);
      c.globalAlpha = p.op * Math.min(1, (1 - u) * 2.6);
      const co = Math.cos(p.rot) * z * dpr, si = Math.sin(p.rot) * z * dpr; c.setTransform(co, si, -si, co, x * dpr, p.y * dpr);
      c.drawImage(this.sprite(p.s), -40, -40, 80, 80);
      return true;
    });
    c.globalAlpha = 1;
  }
}
