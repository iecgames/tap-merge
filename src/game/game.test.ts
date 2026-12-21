// Game rules tests, ported from the Kotlin app (GameTest.kt). Run: npm test (node --test, no extra packages).
import assert from "node:assert/strict";
import { test } from "node:test";
import { FIRST_ITEM_FILLS, GIFT_TILE, LEVELS } from "./content.ts";
import { Game, fmt } from "./game.ts";
import { State } from "./state.ts";
import type { Rng } from "./types.ts";

/** Seeded random (mulberry32), so a failing test fails the same way every run. */
function seeded(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { nextDouble: next, nextInt: (n) => Math.floor(next() * n) };
}

function game(seed = 1, wall?: () => number): Game {
  const g = new Game(seeded(seed), undefined, wall);
  g.start(0);
  return g;
}

/** Runs frames for ms so scheduled spawns land. */
function run(g: Game, ms: number) {
  let t = g.now;
  const end = g.now + ms;
  while (t < end) { t += 16; g.frame(t); }
}

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);
const tapN = (g: Game, n: number) => { for (let i = 0; i < n; i++) g.tap(); };

test("coin split adds up to the reward", () => {
  const g = game();
  for (const v of [0.05, 0.9, 1.234, 7.5, 33.0, 120.0, 999.0]) {
    const coins = g.coinSplit(v);
    assert.ok(coins.length >= 1 && coins.length <= 7);
    near(coins.reduce((a, c) => a + c.v, 0), v);
  }
});

test("costs follow the curve", () => {
  const g = game();
  near(g.cost("gain"), 2.5);
  near(g.cost("luck"), 4.0);
  near(g.cost("auto"), 15.0);
  g.s.gain = 1;
  near(g.cost("gain"), 3.5);
});

test("fmt matches the prototype", () => {
  assert.equal(fmt(0.9), "0.90");
  assert.equal(fmt(150.7), "150");
  assert.equal(fmt(12345.0), "12.3k");
  assert.equal(fmt(1_500_000.0), "1.50M");
  assert.equal(fmt(999_960.0), "1.00M");
  assert.equal(fmt(1.2e9), "1.20B");
  assert.equal(fmt(3e12), "3.00T");
});

test("filling the bar drops coins worth the reward", () => {
  const g = game();
  const reward = g.barReward();
  tapN(g, g.barMax());
  assert.equal(g.s.fills, 1);
  run(g, 1000);
  const coins = g.s.loot.filter((o) => o.coin);
  assert.ok(coins.length > 0);
  near(coins.reduce((a, o) => a + o.value, 0), reward);
  coins.forEach((o) => g.collect(o.id));
  near(g.s.coins, reward);
});

test("first item needs Gain 3 and ten fills", () => {
  const g = game();
  g.s.gain = 3;
  for (let i = 0; i < FIRST_ITEM_FILLS; i++) tapN(g, g.barMax());
  run(g, 1000);
  const items = g.s.loot.filter((o) => !o.coin);
  assert.equal(items.length, 1);
  assert.equal(items[0].item, 1); // chain 0, tier 1
  g.collect(items[0].id);
  assert.ok(g.s.seenItem);
  assert.ok(g.s.unlLuck);
  assert.notEqual(g.reveal, null);
});

test("button level chains unlock in order", () => {
  const g = game();
  assert.deepEqual(g.liveChains(), [0]);
  g.s.done = [true];
  assert.deepEqual(g.liveChains(), [0, 1]);
});

test("neck chain waits for the hatch", () => {
  const g = game();
  g.s.stage = 2;
  g.s.done = [true, true];
  assert.deepEqual(g.liveChains(), [0, 1]);
  g.s.egg = LEVELS[1].eggGoal;
  assert.deepEqual(g.liveChains(), [0, 1, 2]);
});

test("merging two equal tiles makes the next tier", () => {
  const g = game();
  g.s.board[0] = 1; g.s.board[1] = 1;
  g.dropOn(0, 1);
  assert.equal(g.s.board[0], 0);
  assert.equal(g.s.board[1], 2);
});

test("different tiles swap", () => {
  const g = game();
  g.s.board[0] = 1; g.s.board[1] = 2;
  g.dropOn(0, 1);
  assert.equal(g.s.board[0], 2);
  assert.equal(g.s.board[1], 1);
});

test("finishing the aura unlocks Auto and the decor multiplier", () => {
  const g = game();
  g.s.board[0] = 4; g.s.board[1] = 4;
  g.dropOn(0, 1);
  assert.ok(g.done(0));
  assert.ok(g.s.unlAuto);
  assert.equal(g.s.board[1], 0); // final item became decor
  near(g.decorMul(), 1.5);
  assert.equal(g.reveal?.title, "Aura unlocked!");
});

test("merging the last egg starts the next level and sells Home", () => {
  const g = game();
  g.s.done = [true];
  g.s.gain = 5;
  g.s.board[10] = 3; // a leftover item, sold
  g.s.board[0] = 14; g.s.board[1] = 14; // ne4 + ne4 -> egg0 (top of the egg chain)
  g.dropOn(0, 1);
  assert.equal(g.s.stage, 2);
  assert.equal(g.s.gain, 0);
  assert.ok(g.s.board.every((v) => v === 0));
  assert.ok(g.s.coins > 0);
  assert.equal(g.dialog?.title, "Level clear!");
});

test("pet egg hatches at its goal", () => {
  const g = game();
  g.s.stage = 2;
  assert.equal(g.stageArt()[0], "egg0");
  tapN(g, LEVELS[1].eggGoal);
  assert.ok(g.ready());
  assert.equal(g.stageArt()[0], "puppy");
  assert.equal(g.reveal?.title, "The egg hatched!");
});

test("combo sprite follows bed and collar", () => {
  const g = game();
  g.s.stage = 2;
  g.s.done = [true];
  assert.equal(g.comboId(), "pegg0_c");
  g.s.egg = 900;
  assert.equal(g.comboId(), "pup_c");
  g.s.done = [true, true, true];
  assert.equal(g.comboId(), "pup_cc");
});

test("gated upgrade shows a hint instead of buying", () => {
  const g = game();
  g.s.coins = 1000;
  g.buy("luck");
  assert.equal(g.s.luck, 0);
  assert.equal(g.tip?.text, "Find your first item");
  g.buy("gain");
  assert.equal(g.s.gain, 1);
});

test("fake ad pays after its countdown", () => {
  const g = game();
  let paid = false;
  g.fakeAd("test", () => { paid = true; });
  assert.notEqual(g.dialog, null);
  run(g, 3100);
  assert.ok(paid);
  assert.equal(g.dialog, null);
});

test("Auto taps while idle", () => {
  const g = game();
  g.s.auto = 1;
  run(g, 4000);
  assert.ok(g.sessTaps >= 1);
});

test("coins on the floor auto-collect", () => {
  let clock = 0;
  const g = game(3, () => clock);
  tapN(g, g.barMax());
  run(g, 1000);
  assert.ok(g.s.loot.length > 0);
  clock = 31_000;
  run(g, 600);
  assert.equal(g.s.loot.length, 0);
  assert.ok(g.s.coins > 0);
});

test("badge shows for high-tier pairs", () => {
  const g = game();
  g.s.seenItem = true;
  g.s.board[0] = 1; g.s.board[1] = 1;
  assert.equal(g.badge(), null); // tier 1 < highTier(3) on a 5-long chain
  g.s.board[0] = 3; g.s.board[1] = 3;
  assert.equal(g.badge(), false);
});

test("normalize drops items outside the level", () => {
  const st = new State();
  st.board[0] = 11; st.board[1] = 95; st.board[2] = GIFT_TILE; st.board[3] = -11;
  st.queue.push(87, 12);
  st.firstDrop = true;
  st.normalize();
  assert.equal(st.board[0], 11); assert.equal(st.board[1], 0); assert.equal(st.board[2], GIFT_TILE); assert.equal(st.board[3], -11);
  assert.deepEqual(st.queue, [12]);
});

test("a lost first item is given again", () => {
  const st = new State();
  st.firstDrop = true;
  st.normalize();
  assert.equal(st.firstDrop, false);
});

test("a Kotlin save loads unchanged", () => {
  const raw = JSON.stringify({
    coins: 12.5, gems: 0, gain: 2, luck: 1, auto: 0, stage: 2, done: [true, false], phase: "merge", egg: 300.0,
    board: [11, 0, -12, 99], queue: [1], taps: 1234.5, bar: 3.0, fills: 7, seenItem: true, firstGift: true, firstDrop: true,
    unlLuck: true, unlAuto: true, loot: [{ id: 4, coin: true, value: 0.5, item: 0, x: 120.5, y: 80.25, cid: "cs2", exp: 1700000000000 }],
  });
  const s = State.parse(raw);
  s.normalize();
  assert.equal(s.stage, 2);
  assert.equal(s.board.length, 54);
  assert.deepEqual(s.board.slice(0, 4), [11, 0, -12, 99]);
  assert.equal(s.loot[0].cid, "cs2");
  assert.deepEqual(JSON.parse(JSON.stringify(State.parse(JSON.stringify(s)))), JSON.parse(JSON.stringify(s)));
});
