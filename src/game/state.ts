// What is saved, and how it is read back. Ported from the Kotlin app (game/State.kt + MainActivity PrefsStore).
// The JSON format is the Kotlin one, so a save of the Kotlin app loads here unchanged.
import { CELLS, GIFT_TILE, LEVELS } from "./content.ts";

/** A pickup lying on the floor around the tap object. Position is in px inside the loot layer. */
export interface Loot {
  id: number;
  coin: boolean;
  /** Coin value in dollars (coins only). */
  value: number;
  /** Board value chain*10+tier (items only). */
  item: number;
  x: number;
  y: number;
  /** Coin art id (coins only). */
  cid: string;
  /** Wall-clock ms when a coin auto-collects (coins only). */
  exp: number;
}

/**
 * Everything that is saved. Board / queue values are chain*10 + tier (1..len);
 * a negative value is an ad-locked item, GIFT_TILE is the gift box.
 */
export class State {
  coins = 0;
  gems = 0;
  gain = 0;
  luck = 0;
  auto = 0;
  stage = 1;
  done: boolean[] = [];
  /** "merge" while playing, "end" after the last level. */
  phase = "merge";
  egg = 0;
  loot: Loot[] = [];
  board: number[] = new Array<number>(CELLS).fill(0);
  queue: number[] = [];
  taps = 0;
  bar = 0;
  fills = 0;
  seenItem = false;
  firstGift = false;
  firstDrop = false;
  unlLuck = false;
  unlAuto = false;

  level(k: string): number { return k === "gain" ? this.gain : k === "luck" ? this.luck : this.auto; }

  levelUp(k: string) {
    if (k === "gain") this.gain++; else if (k === "luck") this.luck++; else this.auto++;
  }

  /** Repairs a loaded save the same way the prototype's boot did. */
  normalize() {
    if (this.board.length !== CELLS) this.board = Array.from({ length: CELLS }, (_, i) => this.board[i] ?? 0);
    if (!(this.stage >= 1 && this.stage <= LEVELS.length)) this.stage = 1;
    if (this.phase !== "merge" && this.phase !== "end") this.phase = "merge";
    if (!this.seenItem && (this.board.some((v) => v !== 0) || this.queue.length > 0)) this.seenItem = true;
    // Drop the board, bag and floor items that the current level has no chain for
    // (old saves, changed content): they would crash the board.
    const chains = LEVELS[this.stage - 1].chains;
    const valid = (v: number) => {
      const c = Math.trunc(v / 10);
      const t = v % 10;
      return c >= 0 && c < chains.length && t >= 1 && t <= chains[c].length;
    };
    for (let i = 0; i < this.board.length; i++) {
      const v = this.board[i];
      if (v !== 0 && v !== GIFT_TILE && !valid(Math.abs(v))) this.board[i] = 0;
    }
    this.queue = this.queue.filter(valid);
    this.loot = this.loot.filter((o) => o.coin || valid(o.item));
    while (this.done.length > chains.length) this.done.pop();
    // The first item spawns a moment after the fill: if the app died in between, give it again.
    if (this.firstDrop && !this.seenItem && !this.loot.some((o) => !o.coin)) this.firstDrop = false;
    if (this.seenItem) { this.firstDrop = true; this.unlLuck = true; }
    if (this.stage > 1 || (this.done[0] ?? false) || this.auto > 0) { this.unlLuck = true; this.unlAuto = true; }
  }

  toJSON(): Record<string, unknown> {
    return {
      coins: this.coins, gems: this.gems, gain: this.gain, luck: this.luck, auto: this.auto,
      stage: this.stage, done: this.done, phase: this.phase, egg: this.egg,
      board: this.board, queue: this.queue,
      taps: this.taps, bar: this.bar, fills: this.fills,
      seenItem: this.seenItem, firstGift: this.firstGift, firstDrop: this.firstDrop,
      unlLuck: this.unlLuck, unlAuto: this.unlAuto,
      loot: this.loot.map((o) => ({ id: o.id, coin: o.coin, value: o.value, item: o.item, x: o.x, y: o.y, cid: o.cid, exp: o.exp })),
    };
  }

  /** Reads a saved JSON string (Kotlin optX defaults for missing or wrong-typed fields). Throws on broken JSON. */
  static parse(raw: string): State {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (o === null || typeof o !== "object") throw new Error("save is not an object");
    const num = (k: string, d = 0) => (typeof o[k] === "number" && Number.isFinite(o[k]) ? (o[k] as number) : d);
    const int = (k: string, d = 0) => Math.trunc(num(k, d));
    const bool = (k: string) => o[k] === true;
    const str = (k: string, d: string) => (typeof o[k] === "string" ? (o[k] as string) : d);
    const ints = (k: string) => (Array.isArray(o[k]) ? (o[k] as unknown[]).map((v) => (typeof v === "number" ? Math.trunc(v) : 0)) : []);
    const s = new State();
    s.coins = num("coins"); s.gems = int("gems"); s.gain = int("gain"); s.luck = int("luck"); s.auto = int("auto");
    s.stage = int("stage", 1);
    s.done = Array.isArray(o.done) ? (o.done as unknown[]).map((v) => v === true) : [];
    s.phase = str("phase", "merge"); s.egg = num("egg");
    const b = ints("board");
    s.board = Array.from({ length: CELLS }, (_, i) => b[i] ?? 0);
    s.queue = ints("queue");
    s.taps = num("taps"); s.bar = num("bar"); s.fills = int("fills");
    s.seenItem = bool("seenItem"); s.firstGift = bool("firstGift"); s.firstDrop = bool("firstDrop");
    s.unlLuck = bool("unlLuck"); s.unlAuto = bool("unlAuto");
    s.loot = Array.isArray(o.loot)
      ? (o.loot as unknown[]).flatMap((l) => {
          if (l === null || typeof l !== "object") return [];
          const r = l as Record<string, unknown>;
          const n = (k: string, d = 0) => (typeof r[k] === "number" ? (r[k] as number) : d);
          return [{
            id: Math.trunc(n("id")), coin: r.coin === true, value: n("value"), item: Math.trunc(n("item")),
            x: n("x"), y: n("y"), cid: typeof r.cid === "string" ? r.cid : "cs1", exp: Math.trunc(n("exp")),
          }];
        })
      : [];
    return s;
  }
}

/** Saves and loads the state; the app implements it with localStorage. */
export interface Store {
  save(s: State): void;
  load(): State | null;
  clear(): void;
}

export const NoStore: Store = { save() {}, load: () => null, clear() {} };
