// Interstitial rules (src/platform/sfa.ts) against Sand Jam's defaults: 40 min lifetime play, 120 s between inters,
// 120 s after a rewarded ad, an inter loaded; IntervalWinSfa forces; AppOpenSfa off.
import assert from "node:assert/strict";
import test from "node:test";
import { SFA_DEFAULTS, openInter, parseSfa, timeOk, winInter } from "../src/platform/sfa.ts";

const ok = { playSec: 2400, nowSec: 1000, lastInterSec: -1, lastRewardSec: -1, interLoaded: true, winsToday: 1, lifetimeDay: 0 };

test("first inter of a session once the 40 min of lifetime play are reached", () => {
  assert.equal(winInter(SFA_DEFAULTS, ok), true);
  assert.equal(winInter(SFA_DEFAULTS, { ...ok, playSec: 2399 }), false);
});

test("no inter without one loaded", () => {
  assert.equal(winInter(SFA_DEFAULTS, { ...ok, interLoaded: false }), false);
});

test("120 s between inters (>=) and after a rewarded ad (>)", () => {
  assert.equal(timeOk(SFA_DEFAULTS, { ...ok, lastInterSec: 881 }), false);
  assert.equal(timeOk(SFA_DEFAULTS, { ...ok, lastInterSec: 880 }), true);
  assert.equal(timeOk(SFA_DEFAULTS, { ...ok, lastRewardSec: 880 }), false);
  assert.equal(timeOk(SFA_DEFAULTS, { ...ok, lastRewardSec: 879 }), true);
});

test("wins-today requirement by lifetime day", () => {
  const p = { ...SFA_DEFAULTS, StartingSFAWinRequirementsByDays: { 0: 3 } };
  assert.equal(winInter(p, { ...ok, winsToday: 2 }), false);
  assert.equal(winInter(p, { ...ok, winsToday: 3 }), true);
  assert.equal(winInter(p, { ...ok, winsToday: 1, lifetimeDay: 1 }), true);
});

test("IntervalWinSfa forces one every N wins, ignoring time and cooldowns", () => {
  const p = { ...SFA_DEFAULTS, IntervalWinSfa: 2 };
  const early = { ...ok, playSec: 0, lastInterSec: 999 };
  assert.equal(winInter(p, { ...early, winsToday: 2 }), true);
  assert.equal(winInter(p, { ...early, winsToday: 3 }), false);
});

test("app-open inter only with AppOpenSfa, past level 1", () => {
  assert.equal(openInter(SFA_DEFAULTS, ok, 5), false);
  const p = { ...SFA_DEFAULTS, AppOpenSfa: true };
  assert.equal(openInter(p, ok, 1), false);
  assert.equal(openInter(p, ok, 2), true);
});

test("Remote Config overrides the defaults field by field; a broken value keeps them", () => {
  assert.deepEqual(parseSfa('{"MinPlayTimeSec":600}'), { ...SFA_DEFAULTS, MinPlayTimeSec: 600 });
  assert.deepEqual(parseSfa("not json"), SFA_DEFAULTS);
  assert.deepEqual(parseSfa(""), SFA_DEFAULTS);
});
