// What falls on the merge board: drops, gifts and the locked rows. Pure (the caller passes the random source): used by
// the game, the tests and the simulation.
import type { Config } from "./config.ts";
import { DROP_P, luckyP, type Eco } from "./economy.ts";
import { ITEMS, poolOf } from "./items.ts";

export const COLS = 6, CELLS = 60, TOP = 7;
/** A board cell: a piece of chain c at tier t, a gift, or a paint jar of a colour. */
export interface Piece { c: string; t: number }
export type Cell = Piece | { g: 1 } | { j: string } | null;
export type Rnd = () => number;
export const COLORS = ["red", "orange", "yellow", "green", "blue", "purple"];

export interface Meta extends Eco {
  phase: number; slots: number; active: string[]; board: Cell[];
  /** Rows bought, gifts opened, random gifts since the last one that helped. */
  rows: number; giftOpened: boolean; giftMiss: number;
}
const isPiece = (v: Cell): v is Piece => !!v && "c" in v;
const pick = <T>(a: T[], rnd: Rnd) => a[Math.floor(rnd() * a.length)];

// ---- locked rows

export const openCells = (s: { rows: number }, c: Config) => Math.min(CELLS, c.board.open + COLS * s.rows);
/** Diamond price of the next row; null when the whole board is open. */
export const nextRow = (s: { rows: number }, c: Config): number | null =>
  openCells(s, c) >= CELLS ? null : c.board.rowGems[Math.min(s.rows, c.board.rowGems.length - 1)];

// ---- drops

/** Keeps `slots` unfinished chains dropping. */
export function refill(s: Meta, rnd: Rnd) {
  const pool = poolOf(s.stage);
  s.active = s.active.filter((c) => !s.done.includes(c) && pool.includes(c));
  while (s.active.length < s.slots) {
    const free = pool.filter((c) => !s.active.includes(c) && !s.done.includes(c));
    if (!free.length) break;
    s.active.push(pick(free, rnd));
  }
}
/** Finished chains that still drop, for their levels 6 and 7: three at a time, the furthest first, so the board does not
 *  fill up with loose pieces of all of them. */
export const levelling = (s: Meta) => {
  const pool = poolOf(s.stage), lv = (c: string) => s.stars[c] || 5;
  return s.done.filter((c) => ITEMS[c].drop && pool.includes(c) && lv(c) < TOP).sort((a, b) => lv(b) - lv(a)).slice(0, 3);
};
/** The chain of the next piece: one being built, now and then a finished one. Null when everything is at the top level. */
export function chainPick(s: Meta, rnd: Rnd): string | null {
  const done = levelling(s);
  if (s.phase === 0) return rnd() < 0.04 ? "cap_kitty" : "led_aura";
  if (s.phase === 2 && done.length && rnd() < 0.1) return pick(done, rnd);
  const a = s.active.filter((c) => !s.done.includes(c));
  return a.length ? pick(a, rnd) : done.length ? pick(done, rnd) : null;
}
const piece = (s: Meta, t: number, rnd: Rnd): Cell => { const c = chainPick(s, rnd); return c ? { c, t } : null; };

/** One full bar: nothing, one piece, or a lucky one (two pieces, a gift, or a higher tier). */
export function rollDrop(s: Meta, rnd: Rnd): { cells: Cell[]; lucky: boolean } {
  if (rnd() >= DROP_P) return { cells: [], lucky: false };
  if (rnd() >= luckyP(s)) return { cells: [piece(s, 1, rnd)], lucky: false };
  const r = rnd();
  return { lucky: true, cells: r < 1 / 3 ? [piece(s, 1, rnd), piece(s, 1, rnd)] : r < 2 / 3 ? [{ g: 1 }] : [piece(s, rnd() < 0.25 ? 3 : 2, rnd)] };
}

// ---- gifts

/** The piece that merges at once with one on the board: the highest one without a partner, chains still to finish first. */
export function needed(s: Meta, maxTier: number, open: number = CELLS): Piece | null {
  const n = new Map<string, Piece & { n: number }>();
  for (const v of s.board.slice(0, open)) if (isPiece(v)) { const k = v.c + "|" + v.t, e = n.get(k) || { ...v, n: 0 }; e.n++; n.set(k, e); }
  const odd = [...n.values()].filter((e) => e.n % 2 === 1 && e.t <= maxTier);
  odd.sort((a, b) => Number(s.done.includes(a.c)) - Number(s.done.includes(b.c)) || b.t - a.t);
  return odd.length ? { c: odd[0].c, t: odd[0].t } : null;
}

/** Opens a gift and counts it. First gift ever: 3-5 pieces that start with a pair. Later ones: 2 random pieces, a paint jar
 *  now and then; after gift.pityAfter random gifts, with chance gift.pityChance, one of the two is the needed piece. */
export function openGift(s: Meta, c: Config, rnd: Rnd): { cells: Cell[]; first: boolean; hit: boolean } {
  const first = !s.giftOpened, cells: Cell[] = []; let hit = false;
  s.giftOpened = true;
  if (first) {
    const c0 = s.active.find((x) => !s.done.includes(x)) || chainPick(s, rnd), n = 3 + Math.floor(rnd() * 3);
    if (c0) cells.push({ c: c0, t: 1 }, { c: c0, t: 1 });
    while (cells.length < n) cells.push(piece(s, 1, rnd));
    return { cells: cells.filter(Boolean), first, hit: true };
  }
  if ((s.giftMiss || 0) >= c.gift.pityAfter && rnd() < c.gift.pityChance) {
    const need = needed(s, c.gift.maxTier, openCells(s, c));
    if (need) { cells.push(need); hit = true; }
  }
  s.giftMiss = hit ? 0 : (s.giftMiss || 0) + 1;
  while (cells.length < 2) cells.push(piece(s, rnd() < 0.3 ? 2 : 1, rnd));
  if (rnd() < c.jar.giftChance) cells.push({ j: pick(COLORS, rnd) });
  return { cells: cells.filter(Boolean), first, hit };
}

/** A bought chest: n = how many pieces of tier 3 and of tier 4; the first one merges with a piece on the board when it can. */
export function chest(s: Meta, c: Config, n: number[], rnd: Rnd): Piece[] {
  const out: Piece[] = [], need = needed(s, 4, openCells(s, c));
  n.forEach((count, i) => { for (let k = 0; k < count; k++) {
    const chain = chainPick(s, rnd); if (chain) out.push(need && need.t === 3 + i && !k ? need : { c: chain, t: 3 + i });
  } });
  return out;
}
