// The UI side of GameUi: knows where things are on screen (elements registered as anchors) and plays every
// transient effect (fly, burst, float text, coin shower, bumps, press) with the Web Animations API, outside
// Preact, so effects never cost a re-render. Ported from the Kotlin app (ui/Bridge.kt).
import type { Anchor, BumpKey, GameUi, Pos, StageGeom } from "../game/types.ts";
import { artNode } from "./art.ts";

export const EASE_IN = "cubic-bezier(.42,0,1,1)";
export const EASE_OUT = "cubic-bezier(0,0,.58,1)";
export const EASE_BIG = "cubic-bezier(.45,0,.55,1)";
export const EASE_LOOT = "cubic-bezier(.3,.6,.4,1)";

/** One keyframe of an effect: centre position (viewport px), scale, rotation, alpha. */
interface Kf { at: number; x: number; y: number; scale?: number; rot?: number; alpha?: number }

/** Where a floor pickup flew in from, so it can animate into place when it mounts. */
export interface LootAnim { from: Pos; dur: number }

const BUMPS: Record<BumpKey, [number, number]> = {
  coinpill: [300, 1.14], goal: [500, 1.07], total: [220, 1.25], badge: [300, 1.14], tmul: [400, 1.14],
};

/** Stroke width in CSS px for a Compose Stroke(px) of the Kotlin app (it was in device pixels). */
export const strokePx = (devicePx: number) => devicePx / Math.max(1, window.devicePixelRatio || 1);

/** Text with a navy outline (the game's stroked labels), as a detached element. */
export function outlinedNode(text: string, cls: string, stroke: number): HTMLElement {
  const s = document.createElement("span");
  s.className = "ol " + cls;
  s.dataset.t = text;
  s.textContent = text;
  s.style.setProperty("--sw", strokePx(stroke) + "px");
  return s;
}

const center = (el: Element): Pos => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

export class Bridge implements GameUi {
  /** Last tile animation played per board cell, so each one plays once. */
  readonly playedAnims = new Map<number, number>();
  readonly lootAnims = new Map<number, LootAnim>();
  /** Set by the merge board so it can drop a drag when the panel closes. */
  onCancelDrag: (() => void) | null = null;
  fxLayer: HTMLElement | null = null;
  appEl: HTMLElement | null = null;
  lootEl: HTMLElement | null = null;
  stageEl: HTMLElement | null = null;
  pressEl: HTMLElement | null = null;
  private readonly anchors = new Map<string, HTMLElement>();
  private readonly refs = new Map<string, (el: HTMLElement | null) => void>();
  private readonly bumpEls = new Map<string, HTMLElement>();
  private readonly bumpAnims = new Map<string, Animation>();
  private fx = 0;
  private texts = 0;

  /** Stable ref callback that records the element as an anchor (Kotlin Modifier.anchor). */
  anchor(a: Anchor): (el: HTMLElement | null) => void {
    let f = this.refs.get(a);
    if (f === undefined) {
      f = (el) => { if (el) this.anchors.set(a, el); };
      this.refs.set(a, f);
    }
    return f;
  }

  /** Stable ref callback for an element that pops on bump(key). */
  bumpRef(key: BumpKey): (el: HTMLElement | null) => void {
    const k = "bump:" + key;
    let f = this.refs.get(k);
    if (f === undefined) {
      f = (el) => { if (el) this.bumpEls.set(key, el); else this.bumpEls.delete(key); };
      this.refs.set(k, f);
    }
    return f;
  }

  anchorEl(a: Anchor): HTMLElement | null {
    const el = this.anchors.get(a);
    return el !== undefined && el.isConnected ? el : null;
  }

  center(a: Anchor): Pos {
    const el = this.anchorEl(a) ?? (a.startsWith("cell:") ? this.anchorEl("board") : null);
    if (el !== null) return center(el);
    return this.appEl !== null ? center(this.appEl) : { x: innerWidth / 2, y: innerHeight / 2 };
  }

  stageGeom(): StageGeom {
    const l = this.lootEl?.getBoundingClientRect();
    const s = this.stageEl?.getBoundingClientRect();
    if (l === undefined || s === undefined || l.width <= 0) return { w: 360, h: 400, cx: 180, cy: 200, r: 110 };
    return { w: l.width, h: l.height, cx: s.left + s.width / 2 - l.left, cy: s.top + s.height / 2 - l.top, r: s.width / 2 };
  }

  lootOrigin(): Pos {
    const l = this.lootEl?.getBoundingClientRect();
    return l === undefined ? { x: 0, y: 0 } : { x: l.left, y: l.top };
  }

  /** Plays one effect element through keyframes; it removes itself at the end. */
  private play(node: HTMLElement, size: number, kfs: Kf[], dur: number, easing: string, done?: () => void, text = false) {
    const layer = this.fxLayer;
    if (layer === null) { done?.(); return; }
    const half = size / 2;
    node.classList.add("fx");
    node.style.width = node.style.height = size + "px";
    layer.appendChild(node);
    this.fx++;
    if (text) this.texts++;
    const a = node.animate(
      kfs.map((k) => ({
        offset: k.at,
        transform: `translate(${k.x - half}px,${k.y - half}px) scale(${k.scale ?? 1}) rotate(${k.rot ?? 0}deg)`,
        opacity: k.alpha ?? 1,
      })),
      { duration: dur, easing, fill: "forwards" },
    );
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      node.remove();
      this.fx--;
      if (text) this.texts--;
      done?.();
    };
    a.onfinish = end;
    a.oncancel = end;
  }

  fly(art: string, from: Pos, to: Pos, durMs: number, arc: number, big = false, done?: () => void) {
    if (this.fx > 40) { done?.(); return; }
    const kfs: Kf[] = [{ at: 0, x: from.x, y: from.y, scale: big ? 0.6 : 0.3 }];
    if (arc > 0) kfs.push({ at: 0.35, x: from.x + (Math.random() - 0.5) * 60, y: from.y - arc, scale: big ? 1.35 : 1.2 });
    kfs.push({ at: 1, x: to.x, y: to.y, scale: 0.5, alpha: 0.9 });
    this.play(artNode(art), big ? 70 : 38, kfs, durMs, big ? EASE_BIG : EASE_IN, done);
  }

  floatText(text: string, p: Pos) {
    if (this.texts > 12) return;
    const x = p.x + (Math.random() - 0.5) * 60;
    const box = document.createElement("div");
    box.className = "fx-text";
    box.appendChild(outlinedNode(text, "t22 white", 5));
    this.play(box, 22, [{ at: 0, x, y: p.y, scale: 0.7 }, { at: 1, x, y: p.y - 70, scale: 1.1, alpha: 0 }], 800, EASE_OUT, undefined, true);
  }

  burst(p: Pos, n: number) {
    for (let i = 0; i < n; i++) {
      const ang = (Math.PI * 2 * i) / n + Math.random() * 0.5;
      const d = 40 + Math.random() * 40;
      this.play(
        artNode("sparkle"), 22,
        [{ at: 0, x: p.x, y: p.y, scale: 0.4 }, { at: 1, x: p.x + Math.cos(ang) * d, y: p.y + Math.sin(ang) * d, scale: 1.1, alpha: 0 }],
        600, EASE_OUT,
      );
    }
  }

  shower(art: string) {
    const r = this.appEl?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
    const x = r.left + 20 + Math.random() * (r.width - 40);
    this.play(
      artNode(art), 38,
      [{ at: 0, x, y: -40 }, { at: 1, x: x + (Math.random() - 0.5) * 80, y: r.top + r.height + 40, rot: 360 }],
      1400 + Math.random() * 600, EASE_IN,
    );
  }

  lootSpawned(id: number, from: Pos | null) {
    if (from !== null) this.lootAnims.set(id, { from, dur: 650 + Math.random() * 250 });
  }

  bump(what: BumpKey) {
    const el = this.bumpEls.get(what);
    if (el === undefined) return;
    const [dur, peak] = BUMPS[what];
    this.bumpAnims.get(what)?.cancel();
    // 1 + (peak - 1) * sin(p * PI), sampled.
    const s = (p: number) => `scale(${1 + (peak - 1) * Math.sin(p * Math.PI)})`;
    this.bumpAnims.set(what, el.animate([0, 0.25, 0.5, 0.75, 1].map((p) => ({ offset: p, transform: s(p) })), { duration: dur }));
  }

  press() {
    this.pressEl?.animate([{ transform: "scale(1.06,.86)" }, { transform: "scale(1.06,.86)" }], { duration: 80 });
  }

  cancelDrag() { this.onCancelDrag?.(); }

  fxCount() { return this.fx; }
}
