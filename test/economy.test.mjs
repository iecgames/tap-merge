// The game's numbers (src/game/config.ts, economy.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, withOverrides } from "../src/game/config.ts";
import * as E from "../src/game/economy.ts";

const S = (o = {}) => ({ stage: 1, loop: 0, income: 0, items: 0, auto: 0, done: [], stars: {}, ...o });

test("remote values replace only the fields they name; broken ones are ignored", () => {
  const c = withOverrides('{"sra":{"minutes":3,"nope":1},"gift":{"pityAfter":"4"},"board":{"rowGems":[1,2]},"gems":{"bossWin":-5},"x":{}}');
  assert.equal(c.sra.minutes, 3); assert.equal(c.sra.tapsPerSec, DEFAULTS.sra.tapsPerSec); assert.equal("nope" in c.sra, false);
  assert.equal(c.gift.pityAfter, DEFAULTS.gift.pityAfter); assert.deepEqual(c.board.rowGems, [1, 2]); assert.equal(c.gems.bossWin, DEFAULTS.gems.bossWin);
  for (const bad of ["", "{", "[]", "null", null]) assert.deepEqual(withOverrides(bad), DEFAULTS);
});

test("one ad is worth its minutes of play", () => {
  const s = S(), c = DEFAULTS; // 4 taps/s for 2 min on a 20-tap bar that pays 1 coin
  assert.equal(E.sraCoins(s, c), 24);
  assert.equal(E.sraCoins(s, withOverrides('{"sra":{"minutes":5}}')), 60);
  assert.ok(E.sraCoins(S({ auto: 3, income: 5, done: ["a"] }), c) > E.sraCoins(S({ income: 5 }), c));
});

test("what is missing: an ad when it covers it, else diamonds by play time", () => {
  const s = S(), c = DEFAULTS;
  assert.deepEqual([E.topUp(s, c, 30, 6).bySra, E.topUp(s, c, 30, 6).gems], [true, 1]);
  const far = E.topUp(s, c, 100, 0);
  assert.deepEqual([far.bySra, far.gems, far.gemCoins], [false, 5, 120]);
  assert.ok(far.gemCoins >= far.short);
});

test("prices and rewards of the first levels", () => {
  assert.deepEqual([0, 1, 4].map((income) => E.cost(S({ income }), "income")), [5, 6.3, 12.2]);
  assert.equal(E.cost(S(), "auto"), 25); assert.equal(E.barReward(S({ stage: 2, income: 3 })), 3.2);
  assert.equal(E.barMax(S({ stage: 2, loop: 9 })), 50); assert.equal(E.prepMax(S()), 600);
});
