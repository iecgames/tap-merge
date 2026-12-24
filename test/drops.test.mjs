// The merge board's rules (src/game/drops.ts): locked rows, drops, gifts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, withOverrides } from "../src/game/config.ts";
import { CELLS, chainPick, needed, nextRow, openCells, openGift, refill, rollDrop } from "../src/game/drops.ts";
import { ITEMS, poolOf } from "../src/game/items.ts";

const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const S = (o = {}) => ({ stage: 1, loop: 0, income: 0, items: 5, auto: 0, done: ["led_aura", "cap_kitty"], stars: {}, phase: 2, slots: 2, active: ["cap_frog", "sw_red"], board: Array(CELLS).fill(null), rows: 0, giftOpened: true, giftMiss: 0, ...o });
const put = (s, ...p) => { p.forEach(([c, t], i) => { s.board[i] = { c, t }; }); return s; };

test("the board opens 24 cells, then a row of 6 for diamonds, up to 60", () => {
  const c = DEFAULTS, s = { rows: 0 }, seen = [];
  assert.equal(openCells(s, c), 24);
  while (nextRow(s, c) !== null) { seen.push(nextRow(s, c)); s.rows++; }
  assert.deepEqual([openCells(s, c), seen], [CELLS, [10, 15, 20, 30, 40, 45]]);
});

test("the first gift always holds a pair to merge", () => {
  for (let i = 0; i < 300; i++) {
    const s = S({ giftOpened: false }), { cells, first } = openGift(s, DEFAULTS, rng(i));
    assert.ok(first && s.giftOpened && cells.length >= 3 && cells.length <= 5);
    assert.deepEqual(cells[0], cells[1]); assert.ok(s.active.includes(cells[0].c));
  }
});

test("after 5 random gifts the 6th holds the needed piece, then the count starts again", () => {
  for (let i = 0; i < 100; i++) {
    const s = put(S(), ["cap_frog", 3], ["cap_frog", 1], ["cap_frog", 1], ["sw_red", 2]), r = rng(i), hits = [];
    for (let k = 0; k < 12; k++) { const g = openGift(s, DEFAULTS, r); hits.push(g.hit); if (g.hit) assert.deepEqual(g.cells[0], { c: "cap_frog", t: 3 }); }
    assert.deepEqual(hits, [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1].map(Boolean));
  }
});

test("X and Y come from the config", () => {
  const run = (json, n) => { const c = withOverrides(json), s = put(S(), ["cap_frog", 2]), r = rng(7); let h = 0; for (let k = 0; k < n; k++) h += openGift(s, c, r).hit; return h; };
  assert.equal(run('{"gift":{"pityAfter":0}}', 50), 50);
  assert.equal(run('{"gift":{"pityChance":0}}', 500), 0);
  const half = run('{"gift":{"pityAfter":0,"pityChance":0.5}}', 4000); assert.ok(half > 1850 && half < 2150, String(half));
});

test("the needed piece: highest one without a partner, unfinished chains first, never above maxTier or in a locked cell", () => {
  assert.deepEqual(needed(put(S(), ["cap_kitty", 3], ["cap_frog", 1], ["sw_red", 2], ["sw_red", 2]), 3), { c: "cap_frog", t: 1 });
  assert.deepEqual(needed(put(S(), ["cap_frog", 4], ["sw_red", 2]), 3), { c: "sw_red", t: 2 });
  assert.equal(needed(put(S(), ["cap_frog", 1], ["cap_frog", 1]), 3), null);
  const s = S(); s.board[30] = { c: "cap_frog", t: 1 }; assert.equal(needed(s, 3, 24), null);
});

test("drops: 35% of the bars, only chains of this stage, never an item that is not in the pool", () => {
  const s = S(), r = rng(3), n = 20000; let some = 0;
  for (let i = 0; i < n; i++) { const { cells } = rollDrop(s, r); if (cells.length) some++; for (const v of cells) if (v && v.c) { assert.ok(poolOf(1).includes(v.c), v.c); assert.ok(v.t >= 1 && v.t <= 3); } }
  assert.ok(Math.abs(some / n - 0.35) < 0.015, String(some / n));
  assert.equal(chainPick(S({ phase: 0 }), () => 0.5), "led_aura");
});

test("refill keeps the slots busy with unfinished chains until none is left", () => {
  const s = S({ slots: 3, active: [] }); refill(s, rng(1));
  assert.equal(s.active.length, 3); assert.equal(new Set(s.active).size, 3); assert.ok(s.active.every((c) => !s.done.includes(c)));
  s.done = Object.keys(ITEMS); refill(s, rng(1)); assert.deepEqual(s.active, []);
});
