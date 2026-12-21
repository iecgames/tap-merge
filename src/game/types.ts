// What the game logic asks of the UI, and the views it hands it. Ported from the Kotlin app (game/Ui.kt).

/** A point in CSS px, in viewport coordinates unless stated otherwise. */
export interface Pos { x: number; y: number }

/**
 * Places on screen the game logic aims effects at. The UI resolves them to positions.
 * "base" (tap object), "goalbar", "coin" (coin icon), "bag", "board", "tmul", "cell:<i>", "card:<k>",
 * "cardbuy:<k>", "goal:<chain>", "q:<key>" (a "?" button: home, f1, f2 or an upgrade key).
 */
export type Anchor = string;

export const A = {
  base: "base",
  goalBar: "goalbar",
  coinIcon: "coin",
  bag: "bag",
  board: "board",
  tmul: "tmul",
  cell: (i: number) => `cell:${i}`,
  card: (k: string) => `card:${k}`,
  cardBuy: (k: string) => `cardbuy:${k}`,
  goalIcon: (c: number) => `goal:${c}`,
  q: (key: string) => `q:${key}`,
} as const;

/** Size of the loot layer and where the stage sits in it, in px. */
export interface StageGeom { w: number; h: number; cx: number; cy: number; r: number }

/** Short scale pop target. */
export type BumpKey = "coinpill" | "goal" | "total" | "badge" | "tmul";

/** What the logic asks the UI to do. Positions are in px. */
export interface GameUi {
  center(a: Anchor): Pos;
  stageGeom(): StageGeom;
  /** Viewport position of the loot layer's top-left corner. */
  lootOrigin(): Pos;
  fly(art: string, from: Pos, to: Pos, durMs: number, arc: number, big?: boolean, done?: () => void): void;
  floatText(text: string, p: Pos): void;
  burst(p: Pos, n: number): void;
  lootSpawned(id: number, from: Pos | null): void;
  bump(what: BumpKey): void;
  press(): void;
  shower(art: string): void;
  cancelDrag(): void;
  fxCount(): number;
}

export const NoUi: GameUi = {
  center: () => ({ x: 0, y: 0 }),
  stageGeom: () => ({ w: 360, h: 400, cx: 180, cy: 200, r: 110 }),
  lootOrigin: () => ({ x: 0, y: 0 }),
  fly: (_a, _f, _t, _d, _arc, _big, done) => { done?.(); },
  floatText() {},
  burst() {},
  lootSpawned() {},
  bump() {},
  press() {},
  shower() {},
  cancelDrag() {},
  fxCount: () => 0,
};

/** Rewarded video ads (AppLovin MAX in the app). */
export interface AdPlayer {
  ready(): boolean;
  /** Plays an ad; done runs when it closes, true when the reward was earned. */
  show(placement: string, done: (rewarded: boolean) => void): void;
}

export type BtnStyle = "green" | "gray" | "red";

export interface Btn { text: string; style: BtnStyle; action?: () => void }

export const btn = (text: string, style: BtnStyle = "green", action?: () => void): Btn => ({ text, style, action });

/** Reveal / dialog icon: an art id, the "x2" badge, or the "TAP" keycap. */
export type Icon = { kind: "art"; id: string } | { kind: "text"; text: string } | { kind: "keycap" };

export const artIcon = (id: string): Icon => ({ kind: "art", id });

/** Modal card. Body lines use <b>bold</b> and <br>. */
export interface Dialog {
  title: string;
  icon?: Icon;
  body: string[];
  count?: number;
  buttons: Btn[];
}

/** Full-screen locked moment; only its own buttons close it. */
export interface Reveal {
  nonce: number;
  icon: Icon;
  title: string;
  sub: string;
  from: Pos | null;
  buttons: Btn[];
}

export interface Tip { anchor: Anchor; text: string; icons: string[]; until: number }

/** The flying "watch ad" button that crosses the main screen. */
export interface AdFly { start: number; dur: number }

/** One-shot tile animation on the board. */
export interface CellAnim { kind: "spawn" | "pop" | "wiggle"; nonce: number }

export interface CardView {
  k: string;
  lv: number;
  gated: boolean;
  locked: boolean;
  label: string;
  effect: string;
  off: boolean;
  nudge: boolean;
}

export interface GoalView { art: string; done: boolean; lock: boolean }

export interface DecorView { art: string; x: number; y: number; s: number }

/** Random source: Kotlin's Random.nextDouble / nextInt(n). */
export interface Rng {
  nextDouble(): number;
  nextInt(n: number): number;
}

export const MathRng: Rng = {
  nextDouble: () => Math.random(),
  nextInt: (n) => Math.floor(Math.random() * n),
};
