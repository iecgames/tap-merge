// Tap effects (src/game/fx.ts): every cap has one, higher levels do more, the plain cap has none.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FX, TapFx, boomParts, tapParts } from "../src/game/fx.ts";
import { ITEMS } from "../src/game/items.ts";

const rnd = () => 0.5, sum = (kind, lv, heat = 0) => { let n = 0, big = 0; for (let i = 0; i < 60; i++) for (const p of tapParts(kind, lv, 200, 400, 90, heat, rnd)) { n++; big = Math.max(big, p.a, p.b); } return { n, big }; };
test("every cap has an effect that grows with its level; the plain cap has none", () => {
  assert.deepEqual(Object.keys(FX).filter((k) => k !== "plain").sort(), Object.values(ITEMS).filter((x) => x.cat === "cap").map((x) => x.id).sort());
  for (const k of Object.keys(FX)) { const [a, b, c] = [5, 6, 7].map((lv) => sum(k, lv)); assert.ok(a.n > 0 && c.n > a.n && b.n >= a.n && c.big > a.big, `${k} ${a.n} ${b.n} ${c.n}`); }
  assert.deepEqual(tapParts("", 7, 0, 0, 90, 1, rnd), []);
});
test("fast tapping makes the flame bigger and brings lightning sooner", () => {
  const slow = sum("cap_flame", 5, 0), fast = sum("cap_flame", 5, 1); assert.ok(fast.n > 2 * slow.n && fast.big > 1.5 * slow.big);
  const bolts = (heat) => { let n = 0; for (let i = 0; i < 100; i++) n += tapParts("cap_cloud", 5, 0, 0, 90, heat, rnd).filter((p) => p.s === "bolt").length; return n; };
  assert.ok(bolts(1) > bolts(0) && bolts(0) >= 9);
});
test("the big explosion has the cap's own pieces", () => { const s = new Set(boomParts("cap_puppy", 0, 0, 90, rnd).map((p) => p.s)); assert.ok(s.has("bone") && s.has("star") && s.has("flash")); assert.ok(boomParts("", 0, 0, 90, rnd).length > 20); });
test("nothing stays on the canvas when a panel opens in the middle of an effect", () => {
  const box = []; let m = null; // m = the transform in force; box = what each clearRect wiped, in canvas pixels
  const c = new Proxy({}, { get: (o, k) => k === "setTransform" ? (...a) => { m = a; } : k === "clearRect" ? (x, y, w, h) => box.push([m, x, y, w, h]) : k in o ? o[k] : () => ({ addColorStop() {} }), set: (o, k, v) => (o[k] = v, true) });
  const canvas = () => ({ clientWidth: 400, clientHeight: 800, width: 0, height: 0, getContext: () => c });
  Object.assign(globalThis, { matchMedia: () => ({ matches: false }), devicePixelRatio: 2, ResizeObserver: class { observe() {} }, document: { createElement: canvas }, Path2D: class {} });
  const f = new TapFx(canvas()); f.add(tapParts("cap_ghost", 7, 200, 400, 90, 0, Math.random)); f.frame(0.1); box.length = 0; f.clear();
  assert.equal(f.count, 0); assert.deepEqual(box, [[[1, 0, 0, 1, 0, 0], 0, 0, 800, 1600]]);
});
