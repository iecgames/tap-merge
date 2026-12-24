// Tracking (src/game/track.ts): totals per visit and stage, the player's profile on every event, no event per tap.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Tracker } from "../src/game/track.ts";

function setup() {
  const log = [], mem = {}, clock = { t: Date.UTC(2026, 0, 5, 12) };
  const store = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  const make = () => { const t = new Tracker((n, p) => log.push([n, p]), () => clock.t, store); t.bind(() => 3, () => ({ coin: 7, gem: 2 })); return t; };
  return { log, clock, make, of: (n) => log.filter((e) => e[0] === n).map((e) => e[1]) };
}
const MIN = 60_000;

test("a visit is sent once with its totals when the app leaves the screen", () => {
  const { log, clock, make, of } = setup(), t = make();
  for (let i = 0; i < 500; i++) t.tap(true);
  for (let i = 0; i < 40; i++) t.tap(false);
  t.bar(); t.flow("coin", 10, "bar"); t.flow("coin", 5, "bar"); t.flow("coin", -12, "income"); t.sra();
  assert.equal(log.length, 0, "nothing is sent while playing");
  clock.t += 3 * MIN; t.hide(); t.hide();
  const [s] = of("session_end");
  assert.equal(of("session_end").length, 1);
  assert.deepEqual([s.sec, s.tap, s.tap_auto, s.bars, s.sra, s.coin_gain, s.coin_spend, s.coin, s.p_sra, s.p_day, s.level], [180, 500, 40, 1, 1, 15, 12, 7, 1, 1, 3]);
  const f = of("currency_flow").map((e) => [e.source, e.gain, e.spend, e.count]);
  assert.deepEqual(f, [["bar", 15, 0, 2], ["income", 0, 12, 1]]);
});

test("a stage end inside a visit does not take its coins out of the visit's totals", () => {
  const { clock, make, of } = setup(), t = make();
  t.flow("coin", 10, "bar"); t.flow("gem", 10, "boss"); clock.t += MIN; t.stageEnd({}); t.flow("coin", 3, "bar"); clock.t += MIN; t.hide();
  const [s] = of("session_end");
  assert.deepEqual([s.coin_gain, s.gem_gain, s.sec], [13, 10, 120]);
});

test("back within 5 minutes is the next part of the visit, later is a new visit", () => {
  const { clock, make, of } = setup(), t = make();
  clock.t += MIN; t.hide(); clock.t += 2 * MIN; t.show(); clock.t += MIN; t.hide(); clock.t += 6 * MIN; t.show(); clock.t += MIN; t.hide();
  assert.deepEqual(of("session_end").map((s) => [s.sid, s.part, s.sec]), [[1, 1, 60], [1, 2, 60], [2, 1, 60]]);
});

test("a stage counts time on screen, tries and ads across visits and restarts", () => {
  const { clock, make, of } = setup(); let t = make();
  clock.t += 2 * MIN; t.sra(); t.hide(); clock.t += 60 * MIN;
  t = make(); t.bossTry(); t.bossTry(); clock.t += 3 * MIN; t.stageEnd({ stage: 1 });
  clock.t += MIN; t.stageEnd({ stage: 2 });
  assert.deepEqual(of("stage_end").map((s) => [s.stage, s.sec, s.boss_tries, s.sra]), [[1, 300, 2, 1], [2, 60, 0, 0]]);
});

test("the profile survives a restart; ads today start again the next day", () => {
  const { clock, make, of } = setup(); let t = make();
  t.sra(); t.sra(); t.flow("gem", 10, "boss"); t.flow("gem", -4, "board"); t.iapDone("x", 1.99);
  clock.t += 24 * 60 * MIN; t = make(); t.sra(); t.event("x");
  const [e] = of("x");
  assert.deepEqual([e.p_day, e.p_gems, e.p_sra, e.p_sra_today, e.p_iap], [2, 10, 3, 1, 1]);
});

test("a paid offer is due after enough ad or diamond choices, and a purchase starts the count again", () => {
  const { make } = setup(), t = make();
  for (const c of ["sra", "gem", "close", "sra"]) t.offerChoose("coins", c);
  assert.equal(t.duePaid(3), true); assert.equal(t.duePaid(4), false);
  t.iapDone("x", 1); assert.equal(t.duePaid(1), false);
});

test("events fit Firebase: at most 25 parameters with the 3 the app adds", () => {
  const { log, clock, make } = setup(), t = make();
  t.flow("coin", 1, "bar"); t.offerShow("coins", { price: 1, short: 1, by_sra: 1, gems: 1, paid: 0 }); clock.t += MIN;
  t.stageEnd({ stage: 1, loop: 0, income: 1, keys: 1, auto: 1, items: 1, win: 1 }); t.hide();
  for (const [n, p] of log) { assert.ok(Object.keys(p).length + 3 <= 25, n); assert.match(n, /^[a-z][a-z_]{1,39}$/); }
});
