import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULTS } from "../src/game/config.ts";
import { chest } from "../src/game/drops.ts";
import { Iap, PACKS } from "../src/game/iap.ts";
import { ITEMS } from "../src/game/items.ts";

const box = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const tick = () => new Promise((r) => setTimeout(r, 0));
/** A store like Google Play: keeps a purchase until it is consumed. */
class FakePlay {
  bought = []; finished = []; listener = null; online = true; finishOk = true; n = 0;
  known = Object.values(PACKS).map((p) => p.id);
  async products(ids) { return { ok: this.online, products: this.online ? ids.filter((i) => this.known.includes(i)).map((id) => ({ id, price: "$1" })) : [] }; }
  add(id, o = {}) { const p = { token: "t" + ++this.n, ids: [id], qty: 1, state: "bought", acked: false, ...o }; this.bought.push(p); return p; }
  async buy(id) {
    if (this.answer) return { status: this.answer };
    if (this.bought.some((p) => p.ids.includes(id))) return { status: "owned" };
    const p = this.add(id, this.slow ? { state: "pending" } : {}); this.listener({ ...p }); return { status: this.slow ? "pending" : "ok" };
  }
  async owned() { return { ok: this.online, purchases: this.online ? this.bought.map((p) => ({ ...p })) : [] }; }
  async finish(token, consume) {
    if (!this.finishOk) return { ok: false };
    this.finished.push(token); if (consume) this.bought = this.bought.filter((p) => p.token !== token); else for (const p of this.bought) if (p.token === token) p.acked = true;
    return { ok: true };
  }
  onPurchase(fn) { this.listener = fn; }
}
const start = async (play, b = box()) => {
  const got = [], waits = [], iap = new Iap(play, { grant: (k, qty, restored) => got.push([k, qty, restored]), pending: (k) => waits.push(k), changed() {} }, b);
  await iap.load(); await iap.check(); await tick();
  return { iap, got, waits, b };
};

test("product ids are the ones for Play Console", () => {
  assert.deepEqual(Object.values(PACKS).map((p) => `${p.id} ${p.usd}${p.once ? " once" : ""}`), [
    "mtk_starter_pack 1.99 once", "mtk_remove_ads 2.99 once", "mtk_x2_coins 4.99 once", "mtk_effect_pack 2.99 once",
    "mtk_gems_small 0.99", "mtk_gems_medium 4.99", "mtk_gems_large 9.99", "mtk_chest_small 0.99", "mtk_chest_big 2.99",
    "mtk_board_slots 1.99", "mtk_piggy_bank 2.99"]);
});

test("a pack that can be bought again is granted, used up, and can be bought again", async () => {
  const play = new FakePlay(), { iap, got } = await start(play);
  for (let i = 1; i <= 2; i++) { assert.equal((await iap.buy("gems1")).status, "ok"); await tick(); assert.equal(got.length, i); }
  assert.deepEqual(got[0], ["gems1", 1, false]); assert.equal(play.bought.length, 0); assert.equal(play.finished.length, 2);
  await iap.check(); assert.equal(got.length, 2);
});

test("a once-only pack is acknowledged, kept, and not sold twice", async () => {
  const play = new FakePlay(), { iap, got } = await start(play);
  await iap.buy("x2"); await tick();
  assert.ok(iap.has("x2")); assert.ok(play.bought[0].acked); assert.equal(iap.can("x2"), false);
  assert.equal((await iap.buy("x2")).status, "error"); assert.equal(got.length, 1);
});

test("the app dies before the purchase is finished: finished later, granted once", async () => {
  const play = new FakePlay(); play.finishOk = false;
  const a = await start(play); await a.iap.buy("gems2"); await tick();
  assert.equal(a.got.length, 1); assert.equal(play.bought.length, 1);
  play.finishOk = true;
  const b = await start(play, a.b); assert.equal(b.got.length, 0); assert.equal(play.bought.length, 0);
});

test("the app dies before the purchase is granted: granted at the next start", async () => {
  const play = new FakePlay(); play.add("mtk_gems_large");
  const { got } = await start(play); assert.deepEqual(got, [["gems3", 1, false]]); assert.equal(play.bought.length, 0);
});

test("a new install gets the once-only packs back, marked as restored", async () => {
  const play = new FakePlay(); play.add("mtk_remove_ads", { acked: true });
  const { iap, got } = await start(play); assert.deepEqual(got, [["noads", 1, true]]); assert.ok(iap.has("noads")); assert.equal(play.finished.length, 0);
});

test("a slow payment: told once, granted when it is through", async () => {
  const play = new FakePlay(); play.slow = true;
  const { iap, got, waits } = await start(play);
  assert.equal((await iap.buy("starter")).status, "pending"); await iap.check();
  assert.deepEqual(waits, ["starter"]); assert.equal(got.length, 0); assert.equal(iap.has("starter"), false); assert.equal(play.finished.length, 0);
  play.bought[0].state = "bought"; await iap.check(); await tick();
  assert.deepEqual(got, [["starter", 1, false]]); assert.ok(iap.has("starter"));
});

test("a refund takes a once-only pack away; no answer from the store does not", async () => {
  const play = new FakePlay(), { iap } = await start(play); await iap.buy("noads"); await tick();
  play.online = false; assert.equal(await iap.check(), false); assert.ok(iap.has("noads"));
  play.online = true; play.bought = []; await iap.check(); assert.equal(iap.has("noads"), false); assert.ok(iap.can("noads"));
});

test("a purchase that lands while the store is being asked is not taken for a refund", async () => {
  const play = new FakePlay(), { iap } = await start(play);
  let answer; play.owned = () => new Promise((r) => { answer = r; });
  const c = iap.check(); await iap.buy("fx"); answer({ ok: true, purchases: [] }); await c;
  assert.ok(iap.has("fx"));
});

test("cancel, unknown products, no prices, quantity", async () => {
  const play = new FakePlay(), { iap, got } = await start(play);
  play.answer = "cancel"; assert.equal((await iap.buy("gems1")).status, "cancel"); play.answer = null;
  play.add("something_else"); await iap.check(); assert.equal(got.length, 0); assert.equal(play.finished.length, 0);
  play.listener(play.add("mtk_chest_small", { qty: 3 })); assert.deepEqual(got, [["chest1", 3, false]]);
  const none = new FakePlay(); none.known = []; const b = await start(none); assert.equal(b.iap.can("gems1"), false); assert.equal((await b.iap.buy("gems1")).status, "error");
});

test("chests hold the pieces they promise, the needed one first", () => {
  const s = { stage: 1, phase: 2, slots: 3, active: ["cap_puppy", "sw_red"], done: ["led_aura", "cap_kitty"], stars: {}, board: Array(60).fill(null), rows: 0, giftOpened: true, giftMiss: 0, income: 0, items: 0, auto: 0 };
  s.board[3] = { c: "sw_red", t: 3 };
  for (const n of [DEFAULTS.iap.chestSmall, DEFAULTS.iap.chestBig]) {
    const p = chest(s, DEFAULTS, n, Math.random);
    assert.equal(p.length, n[0] + n[1]); assert.deepEqual(p[0], { c: "sw_red", t: 3 });
    assert.equal(p.filter((v) => v.t === 4).length, n[1]); assert.ok(p.every((v) => ITEMS[v.c].drop && (v.t === 3 || v.t === 4)));
  }
});
