// The day-by-day simulation (Tools/sim/sim.ts) stays possible: same seed same run, nothing over its limit.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS } from "../src/game/config.ts";
import { average, simulate } from "../Tools/sim/sim.ts";

const pl = { days: 14, minutes: 20, tps: 4, visits: 3, sra: 3 };
test("the same seed plays the same 14 days, within the game's limits", () => {
  const a = simulate(DEFAULTS, pl, 5); assert.deepEqual(a, simulate(DEFAULTS, pl, 5)); assert.equal(a.days.length, 14);
  for (const [i, d] of a.days.entries()) {
    assert.ok(d.cells <= 60 && d.income <= 30 && d.sra <= pl.sra && d.items <= a.total && d.gems >= 0 && d.gems <= d.gemsEarned);
    if (i) assert.ok(d.items >= a.days[i - 1].items && d.bosses >= a.days[i - 1].bosses && d.cells >= a.days[i - 1].cells);
  }
});
test("more time to play leads further", () => {
  const less = average(DEFAULTS, { ...pl, minutes: 10 }, 10).days[4], more = average(DEFAULTS, { ...pl, minutes: 30 }, 10).days[4];
  assert.ok(more.items > less.items && more.gemsEarned > less.gemsEarned);
});
