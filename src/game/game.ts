// All game rules. Pure TypeScript (no DOM): the UI feeds it taps and frame times, reads its state,
// and renders the effects it asks for through GameUi. Ported 1:1 from the Kotlin app (game/Game.kt).
//
// `now` is a monotonic clock in ms (frame time); `wall` is the wall clock, used for timestamps that are
// saved (coin expiry).
import {
  AD_ITEM_CHANCE, COINS, COLS, FIRST_ITEM_FILLS, GATE_HINT, GIFT_TILE, LEVELS, LOOT_MAX, MAXLV, NAMES, QTIP,
  UPGRADES, type CoinTier, type Level, type Role,
} from "./content.ts";
import { NoStore, State, type Store } from "./state.ts";
import {
  A, MathRng, NoUi, artIcon, btn,
  type AdFly, type AdPlayer, type Anchor, type Btn, type CardView, type CellAnim, type DecorView, type Dialog,
  type GameUi, type GoalView, type Icon, type Pos, type Reveal, type Rng, type Tip,
} from "./types.ts";

interface Countdown { msg: string; n: number; nextAt: number; done: () => void }

const UNITS: [number, string][] = [[1e3, "k"], [1e6, "M"], [1e9, "B"], [1e12, "T"], [1e15, "Q"]];

/** Money text: "0.90", "150", "12.3k", "1.50M". */
export function fmt(n: number): string {
  if (n < 100) return n.toFixed(2);
  if (n < 10000) return String(Math.trunc(n));
  let i = -1;
  UNITS.forEach(([v], k) => { if (n >= v) i = k; });
  // 999,960 would print "1000.0k": move up a unit when rounding reaches 1000.
  const shown = (i: number) => (n / UNITS[i][0]).toFixed(i === 0 ? 1 : 2);
  if (i < UNITS.length - 1 && Number(shown(i)) >= 1000) i++;
  return shown(i) + UNITS[i][1];
}

/** 1.5 -> "1.5", 2.0 -> "2", 0.75 -> "0.75". */
export function trimNum(n: number): string {
  return String(Math.round(n * 100) / 100);
}

export class Game {
  ui: GameUi = NoUi;
  s = new State();

  // ---------- session state (not saved) ----------
  now = 0;
  /** Bumped on every change the UI should redraw. */
  version = 0;
  mergeOpen = false;
  megaEnd = 0;
  x2End = 0;
  adFly: AdFly | null = null;
  dialog: Dialog | null = null;
  reveal: Reveal | null = null;
  tip: Tip | null = null;
  /** Cell picked by a tap, for tap-tap merging. */
  sel: number | null = null;
  sessTaps = 0;
  tapsPerSec = 0;
  readonly cellAnims = new Map<number, CellAnim>();
  /** Rewarded ad player; null = the prototype's 3-second countdown (browser, unit tests). */
  ads: AdPlayer | null = null;

  private nextAd = Number.MAX_SAFE_INTEGER;
  private autoAcc = 0;
  private showerT = 0;
  private lastT = -1;
  private lastUi = 0;
  private dirty = false;
  private lastSave = 0;
  private lootId = 0;
  private nonce = 0;
  private tapTimes: number[] = [];
  private timers: [number, () => void][] = [];
  private countdown: Countdown | null = null;
  // Ads asked for while one is already counting down run after it, so no reward is dropped.
  private adQueue: Countdown[] = [];
  // A reveal asked for while another is open waits for it (the open one may hold the level-end step).
  private revealQueue: Reveal[] = [];
  private boostKey = "";
  private readonly rnd: Rng;
  private readonly store: Store;
  private readonly wall: () => number;

  constructor(rnd: Rng = MathRng, store: Store = NoStore, wall: () => number = Date.now) {
    this.rnd = rnd;
    this.store = store;
    this.wall = wall;
  }

  // ---------- boot / save ----------
  start(now: number) {
    this.now = now;
    this.s = this.store.load() ?? new State();
    this.s.normalize();
    this.lootId = this.s.loot.reduce((m, o) => Math.max(m, o.id), 0);
    this.scheduleAd();
    // The last-set reveal is not saved: finish the level here if it was closed by a restart.
    this.later(600, () => this.checkLevel());
    this.changed();
  }

  save() {
    this.store.save(this.s);
    this.dirty = false;
    this.lastSave = this.now;
  }

  private changed() { this.version++; this.dirty = true; }

  private later(ms: number, fn: () => void) { this.timers.push([this.now + ms, fn]); }

  // ---------- level helpers ----------
  lv(): Level { return LEVELS[this.s.stage - 1]; }
  vC(v: number) { return Math.trunc(v / 10); }
  vT(v: number) { return v % 10; }
  private chainLen(c: number) { return this.lv().chains[c].length; }
  isTop(v: number) { return this.vT(v) >= this.chainLen(this.vC(v)); }
  done(c: number) { return this.s.done[c] ?? false; }
  itemId(v: number) { return this.lv().chains[this.vC(v)][this.vT(v) - 1]; }
  private role(c: number): Role | undefined { return this.lv().roles[c]; }

  private setDone(c: number) {
    while (this.s.done.length <= c) this.s.done.push(false);
    this.s.done[c] = true;
  }

  ready() { return this.s.egg >= this.lv().eggGoal; }

  /**
   * Sets unlock one at a time in order and finished sets keep dropping;
   * a "neck" set waits for the hatch; the "next" egg set starts once the object is ready
   * and every other set is done.
   */
  liveChains(): number[] {
    const l = this.lv();
    const out: number[] = [];
    let blocked = false;
    for (let c = 0; c < l.chains.length; c++) {
      const r = this.role(c);
      if (r === "next") {
        if (this.ready() && l.chains.every((_, i) => this.role(i) === "next" || this.done(i))) out.push(c);
        continue;
      }
      if (blocked) continue;
      if (r === "neck" && !this.ready()) { blocked = true; continue; }
      out.push(c);
      if (!this.done(c)) blocked = true;
    }
    return out;
  }

  /** Home shows a blue "!" only when a pair at this tier or above can merge. */
  private highTier(c: number) { return Math.max(1, this.chainLen(c) - 2); }

  // ---------- derived numbers ----------
  gainMul() { return 1.25 ** this.s.gain; }
  barMax() { return Math.round(10 * 1.025 ** this.s.fills); }
  barReward() { return 0.9 * this.gainMul() * Math.sqrt(this.barMax() / 10); }
  luckP() { return 0.02 * this.s.luck; }
  private tierUp() { return Math.min(0.6, 0.3 + this.luckP()); }

  /** Each finished decor adds +0.5 to every tap. */
  decorMul() {
    const l = this.lv();
    return 1 + 0.5 * l.chains.filter((_, c) => this.role(c) !== "next" && this.done(c)).length;
  }

  private eggPhase() {
    const l = this.lv();
    return l.roles.includes("next") && l.chains.every((_, c) => this.role(c) === "next" || this.done(c));
  }

  itemChance() {
    const l = this.lv();
    const base = this.eggPhase() && l.nextDrop > 0 ? l.nextDrop : l.drop > 0 ? l.drop : 0.02;
    return base * 0.6;
  }

  autoRate() { return this.s.auto > 0 ? 0.5 + 0.25 * (this.s.auto - 1) : 0; }
  megaOn() { return this.now < this.megaEnd; }
  x2On() { return this.now < this.x2End; }
  tapMul() { return this.x2On() ? 2 : 1; }

  cost(k: string) {
    const m = this.lv().cost;
    const r = (x: number) => Math.round(x * 10) / 10;
    if (k === "gain") return r(m * 2.5 * 1.4 ** this.s.gain);
    if (k === "luck") return r(m * 4 * 1.35 ** this.s.luck);
    return this.s.auto === 0 ? r(m * 15) : r(m * 20 * 1.3 ** this.s.auto);
  }

  /** Random live chain, weighted (eggs 6, unfinished 3, finished 1), tier nudged up by luck; never a chain's last item. */
  rollItem(): number {
    const live = this.liveChains();
    if (live.length === 0 || this.s.phase === "end") return 0;
    const w = live.map((c) => (this.role(c) === "next" ? 6 : this.done(c) ? 1 : 3));
    let x = this.rnd.nextDouble() * w.reduce((a, b) => a + b, 0);
    let i = 0;
    while (i < w.length - 1 && x >= w[i]) { x -= w[i]; i++; }
    const c = live[i];
    let t = 1;
    const p = this.tierUp();
    const cap = this.chainLen(c) - 1;
    while (t < cap && this.rnd.nextDouble() < p) t++;
    return c * 10 + t;
  }

  // ---------- views for the UI ----------
  doneCount() { return this.lv().chains.filter((_, c) => this.done(c)).length; }
  allDone() { return this.doneCount() >= this.lv().chains.length; }

  /** Pets: the egg cracks at 1/3 and 2/3 of its goal and hatches at the goal. */
  eggStage() {
    const l = this.lv();
    const e = this.s.egg;
    if (e >= l.eggGoal) return 3;
    if (e >= (l.eggGoal * 2) / 3) return 2;
    if (e >= l.eggGoal / 3) return 1;
    return 0;
  }

  /** Combined sprite (pet/egg + bed + collar) for the current pet state, or "" for plain sprites. */
  comboId(): string {
    const l = this.lv();
    if (l.kind !== "pet") return "";
    const bed = this.done(l.roles.indexOf("under"));
    const nc = l.roles.indexOf("neck");
    const col = nc >= 0 && this.done(nc);
    const pre = l.pet === "puppy" ? "pup" : "kit";
    const eg = l.pet === "puppy" ? "pegg" : "kegg";
    if (!this.ready()) return bed ? eg + Math.min(2, this.eggStage()) + "_c" : "";
    if (bed && col) return pre + "_cc";
    if (bed) return pre + "_c";
    if (col) return pre + "_k";
    return "";
  }

  /** Art on the tap stage, and whether it is a combined sprite. */
  stageArt(): [string, boolean] {
    const l = this.lv();
    if (l.kind === "button") return ["tap_button", false];
    const cb = this.comboId();
    if (cb !== "") return [cb, true];
    if (!this.ready()) return ["egg" + Math.min(2, this.eggStage()), false];
    return [l.pet, false];
  }

  /** Finished pet sets shown around the tap object: cushion under it, bowl beside it. */
  decor(): DecorView[] {
    const l = this.lv();
    if (l.kind !== "pet") return [];
    const out: DecorView[] = [];
    l.chains.forEach((ch, c) => {
      const r = this.role(c);
      if (!this.done(c)) return;
      const last = ch[ch.length - 1];
      const spot = r === "under" ? { art: last, x: 50, y: 86, s: 0.44 } : r === "right" ? { art: last, x: 96, y: 80, s: 0.24 } : null;
      if (spot !== null && !(r === "under" && this.comboId() !== "")) out.push(spot);
    });
    return out;
  }

  auraHidden() {
    const ai = this.lv().roles.indexOf("aura");
    return ai >= 0 && !this.done(ai);
  }

  isGated(k: string) { return k !== "gain" && !(k === "luck" ? this.s.unlLuck : this.s.unlAuto); }

  cards(): CardView[] {
    return UPGRADES.map((k) => {
      const lv = this.s.level(k);
      const gated = this.isGated(k);
      const locked = gated || (k === "auto" && lv === 0);
      const max = lv >= MAXLV;
      const price = fmt(this.cost(k));
      const label = gated ? "Locked" : max ? "MAX" : (locked ? "Unlock $" : "$") + (price.endsWith(".00") ? price.slice(0, -3) : price);
      const off = gated || !this.canPay(this.cost(k)) || max;
      return { k, lv, gated, locked, label, effect: gated ? "" : this.effectText(k), off, nudge: !off && lv === 0 };
    });
  }

  effectText(k: string) {
    if (k === "gain") return "$" + fmt(this.barReward()) + "/bar";
    if (k === "luck") return `${Math.round(this.luckP() * 100)}% luck`;
    return this.s.auto > 0 ? trimNum(this.autoRate()) + " taps/s" : "Button taps itself";
  }

  hasAdItem() { return this.s.board.some((v) => v < 0); }

  mergeReady(): boolean {
    const n = new Map<number, number>();
    let free = 0;
    for (const t of this.s.board) {
      if (t > 0 && t !== GIFT_TILE) n.set(t, (n.get(t) ?? 0) + 1);
      else if (t === 0) free++;
    }
    this.s.queue.slice(0, free).forEach((v) => n.set(v, (n.get(v) ?? 0) + 1));
    for (const [v, cnt] of n) if (this.vT(v) >= this.highTier(this.vC(v)) && !this.isTop(v) && cnt >= 2) return true;
    return false;
  }

  /** Badge on the Home button: null = hidden, true = red (ad item waiting), false = blue. */
  badge(): boolean | null {
    const ad = this.hasAdItem();
    return this.s.seenItem && (ad || this.mergeReady()) ? ad : null;
  }

  goals(): GoalView[] {
    const live = this.liveChains();
    return this.lv().chains.map((ch, c) => ({ art: ch[ch.length - 1], done: this.done(c), lock: !this.done(c) && !live.includes(c) }));
  }

  mergeTitle(): [string, string] {
    const l = this.lv();
    const idx = l.chains.map((_, c) => c);
    const nDec = idx.filter((c) => this.role(c) !== "next").length;
    const dDec = idx.filter((c) => this.role(c) !== "next" && this.done(c)).length;
    const all = dDec >= nDec;
    const hasNext = l.roles.includes("next");
    let sub: string;
    if (this.s.phase === "end") sub = "More pets coming soon";
    else if (all && hasNext) sub = this.ready() ? "Merge the eggs to meet a new pet!" : "Hatch your pet to unlock the eggs";
    else if (all) sub = "All decor is done";
    else if (l.kind === "pet") sub = `Decor for the main screen · ${dDec}/${nDec}`;
    else sub = "Gives your button a glowing aura";
    return [all && !hasNext ? "All made!" : "Make", sub];
  }

  mergeFooter() {
    return this.s.queue.length > 0 ? `Board full - ${this.s.queue.length} item(s) waiting in the bag` : "Drag two matching items together to merge";
  }

  megaLabel() { return (this.x2On() ? "CRAZY MEGA x2 " : "MEGA ") + Math.ceil((this.megaEnd - this.now) / 1000) + "s"; }

  /** Boost chip text while a tap multiplier runs outside Mega, else null. */
  boostLabel(): string | null {
    const bm = this.tapMul();
    return bm > 1 && !this.megaOn() ? `x${bm} taps ` + Math.ceil((this.x2End - this.now) / 1000) + "s" : null;
  }

  // ---------- tap ----------
  tap() {
    const m = this.megaOn() ? 3 : 1;
    const add = this.tapMul() * this.decorMul();
    this.tapTimes.push(this.now);
    this.s.taps += add;
    this.sessTaps += add;
    this.ui.bump("total");
    if (this.s.phase !== "end" && !this.ready()) this.eggTap(add);
    this.s.bar += add;
    if (this.s.bar >= this.barMax()) {
      this.s.bar = 0;
      const v = this.barReward();
      const from = this.ui.center(A.goalBar);
      this.s.fills++;
      this.ui.bump("goal");
      this.payout(v, from);
      if (!this.s.firstDrop && this.s.gain >= 3 && this.s.fills >= FIRST_ITEM_FILLS) {
        const c = this.liveChains()[0];
        if (c !== undefined) {
          this.s.firstDrop = true;
          this.later(250, () => this.spawnLoot(false, 0, c * 10 + 1, "cs1", from));
        }
      }
    }
    if (this.s.seenItem && this.rnd.nextDouble() < this.itemChance() * m) {
      const v = this.rollItem();
      if (v !== 0) this.dropItem(v, this.ui.center(A.base));
    }
    this.changed();
  }

  /** A full bar: coins spill onto the floor around the tap object. */
  private payout(v: number, from: Pos) {
    this.coinSplit(v).forEach((c, i) => this.later(i * 60, () => this.spawnLoot(true, c.v, 0, c.id, from)));
  }

  /**
   * Splits a reward into tiered coins: biggest first, then some big ones break into smaller ones
   * (Luck keeps them big). Values are scaled so the coins add up exactly to the reward.
   */
  coinSplit(v: number): CoinTier[] {
    const out: number[] = [];
    let left = v;
    let i = COINS.length - 1;
    while (i >= 0 && out.length < 7) {
      while (left >= COINS[i].v - 1e-9 && out.length < 7) { out.push(i); left -= COINS[i].v; }
      i--;
    }
    const keepBig = Math.min(0.85, 0.3 + this.luckP());
    let k = 0;
    while (k < out.length) {
      const t = out[k];
      if (t !== 0 && this.rnd.nextDouble() >= keepBig) {
        const n = Math.round(COINS[t].v / COINS[t - 1].v);
        if (out.length + n - 1 <= 7) {
          out.splice(k, 1, ...new Array<number>(n).fill(t - 1));
          k += n - 1;
        }
      }
      k++;
    }
    if (out.length === 0) out.push(0);
    const sum = out.reduce((a, t) => a + COINS[t].v, 0);
    const f = v / sum;
    return out.map((t) => ({ id: COINS[t].id, v: COINS[t].v * f }));
  }

  // ---------- floor loot ----------
  private lootSpot(): Pos {
    const g = this.ui.stageGeom();
    for (let k = 0; k < 12; k++) {
      const a = this.rnd.nextDouble() * Math.PI * 2;
      const r = g.r * (0.95 + this.rnd.nextDouble() * 0.45);
      const x = g.cx + Math.cos(a) * r;
      const y = g.cy + Math.sin(a) * r * 0.85;
      if (x > 20 && x < g.w - 20 && y > 20 && y < g.h - 20) return { x, y };
    }
    return { x: 20 + this.rnd.nextDouble() * (g.w - 40), y: g.h - 24 - this.rnd.nextDouble() * 30 };
  }

  private spawnLoot(coin: boolean, value: number, item: number, cid: string, from: Pos | null) {
    const p = this.lootSpot();
    const o = {
      id: ++this.lootId, coin, value, item, x: p.x, y: p.y, cid,
      exp: coin ? this.wall() + 20000 + Math.trunc(this.rnd.nextDouble() * 10000) : 0,
    };
    this.s.loot.push(o);
    this.ui.lootSpawned(o.id, from);
    this.changed();
    while (this.s.loot.length > LOOT_MAX) this.collect(this.s.loot[0].id);
  }

  lootCenter(o: { x: number; y: number }): Pos { const og = this.ui.lootOrigin(); return { x: og.x + o.x, y: og.y + o.y }; }

  /** Picks up one floor item: coins go to the wallet, items to the bag (or straight onto an open board). */
  collect(id: number) {
    const i = this.s.loot.findIndex((o) => o.id === id);
    if (i < 0) return;
    const [o] = this.s.loot.splice(i, 1);
    const p = this.lootCenter(o);
    if (o.coin) {
      this.s.coins += o.value;
      // Home covers the floor: coins picked up behind it (auto-collect) must not fly over the board.
      if (!this.mergeOpen) {
        this.ui.fly(o.cid, p, this.ui.center(A.coinIcon), 450, 30, false, () => this.ui.bump("coinpill"));
        this.ui.floatText("+$" + fmt(o.value), p);
      }
    } else if (!this.s.seenItem) {
      this.firstItem(o.item, p);
    } else {
      if (!(this.mergeOpen && this.placeItem(o.item))) this.s.queue.push(o.item);
      this.maybeAdItem();
      if (!this.mergeOpen) this.ui.fly(this.itemId(o.item), p, this.ui.center(A.bag), 600, 40, false, () => this.ui.bump("badge"));
    }
    this.changed();
  }

  /** Sweep pickup: true when the point (viewport px) is over a floor item, which is then collected. */
  sweepAt(x: number, y: number): boolean {
    if (this.mergeOpen || this.dialog !== null || this.reveal !== null) return false;
    const og = this.ui.lootOrigin();
    let hit = null;
    for (let i = this.s.loot.length - 1; i >= 0; i--) {
      const o = this.s.loot[i];
      const half = o.coin ? 17 : 19;
      if (Math.abs(og.x + o.x - x) <= half && Math.abs(og.y + o.y - y) <= half) { hit = o; break; }
    }
    if (hit === null) return false;
    this.collect(hit.id);
    return true;
  }

  private firstItem(v: number, p: Pos) {
    this.s.seenItem = true;
    this.s.unlLuck = true;
    this.s.queue.push(v);
    this.save();
    const id = this.itemId(v);
    this.showReveal(
      artIcon(id), "First item!",
      `${NAMES[id] ?? id} · tier ${this.vT(v)}<br><b>Home unlocked</b>: merge 2 of the same item to level it up.<br><b>Luck unlocked</b>: items drop more often.`,
      p, [btn("Open Home", "green", () => this.openMerge())],
    );
  }

  private dropItem(v: number, p: Pos) {
    if (this.mergeOpen && this.placeItem(v)) { this.changed(); return; }
    this.spawnLoot(false, 0, v, "cs1", p);
    this.save();
  }

  // ---------- upgrades ----------
  /** Coins are summed from scaled doubles; 2.4999999 must still pay for 2.5. */
  private canPay(c: number) { return this.s.coins >= c - 1e-6; }

  buy(k: string) {
    if (this.isGated(k)) { this.showTip(A.cardBuy(k), GATE_HINT[k] ?? ""); return; }
    const c = this.cost(k);
    if (this.s.level(k) >= MAXLV || !this.canPay(c)) return;
    this.s.coins = Math.max(0, this.s.coins - c);
    this.s.levelUp(k);
    this.save();
    this.ui.burst(this.ui.center(A.card(k)), 8);
    this.changed();
  }

  // ---------- ads and Mega ----------
  private scheduleAd() { this.nextAd = this.now + 45000 + Math.trunc(this.rnd.nextDouble() * 15000); }

  private spawnAd() {
    this.nextAd = Number.MAX_SAFE_INTEGER;
    this.adFly = { start: this.now, dur: 8000 };
    this.changed();
  }

  clickAd() {
    if (this.adFly === null) return;
    this.adFly = null;
    // No ad or skipped: the flying ad button comes back later.
    this.rewardedAd("mega", "Mega tap starts in", () => this.scheduleAd(), () => { this.startMega(); this.scheduleAd(); this.maybeX3(); });
    this.changed();
  }

  /**
   * Shows a rewarded ad and runs done only when it was watched to the reward.
   * No ad loaded: a short notice and failed.
   */
  rewardedAd(placement: string, msg: string, failed: () => void, done: () => void) {
    const a = this.ads;
    if (a === null) { this.fakeAd(msg, done); return; }
    if (!a.ready()) {
      this.dialog = { title: "No ad right now", icon: artIcon("ad"), body: ["Please try again in a moment."], buttons: [btn("OK")] };
      failed();
      this.changed();
      return;
    }
    a.show(placement, (ok) => { if (ok) done(); else failed(); this.changed(); });
  }

  /** Stand-in for a rewarded ad: a 3-second countdown, then the reward. */
  fakeAd(msg: string, done: () => void) {
    const c: Countdown = { msg, n: 3, nextAt: this.now + 1000, done };
    if (this.countdown !== null) { this.adQueue.push(c); return; }
    this.countdown = c;
    this.drawCountdown();
  }

  private drawCountdown() {
    const c = this.countdown;
    if (c === null) return;
    this.dialog = { title: "Ad (prototype)", icon: artIcon("ad"), body: [`No real ad here. ${c.msg}`], count: c.n, buttons: [] };
    this.changed();
  }

  /** 20% after a Mega ad: a second ad keeps Mega going for a fresh 10 s and doubles every tap. */
  private maybeX3() {
    if (this.rnd.nextDouble() >= 0.2) return;
    this.later(300, () => {
      this.showReveal(
        { kind: "text", text: "x2" }, "CRAZY MEGA!", "Watch one more ad: Mega tap keeps going<br>and every tap counts <b>x2</b>!", null,
        [
          btn("No thanks", "gray"),
          btn("Watch ad", "green", () => this.rewardedAd("crazy_mega", "CRAZY MEGA starts in", () => {}, () => { this.startMega(); this.x2End = this.megaEnd; })),
        ],
      );
    });
  }

  private startMega() { this.megaEnd = this.now + 10000; this.changed(); }

  private shower() {
    if (this.mergeOpen || this.ui.fxCount() > 30) return;
    const sv = this.rnd.nextDouble() < 0.25 ? this.rollItem() : 0;
    this.ui.shower(sv !== 0 ? this.itemId(sv) : "coin");
  }

  // ---------- merge board ----------
  private emptyCells() { const e: number[] = []; this.s.board.forEach((v, i) => { if (v === 0) e.push(i); }); return e; }

  private anim(i: number, kind: CellAnim["kind"]) { this.cellAnims.set(i, { kind, nonce: ++this.nonce }); }

  /** Ad item: a faded copy of a lone item on the board (its missing pair); an ad makes it real. */
  private spawnAdItem(): boolean {
    if (this.hasAdItem()) return false;
    const e = this.emptyCells();
    if (e.length === 0) return false;
    const n = new Map<number, number>();
    this.s.board.forEach((t) => { if (t > 0 && t !== GIFT_TILE && !this.isTop(t)) n.set(t, (n.get(t) ?? 0) + 1); });
    const tiers = [...n.keys()];
    if (tiers.length === 0) return false;
    const lone = tiers.filter((t) => (n.get(t) ?? 0) % 2 === 1);
    const pool = lone.length > 0 ? lone : tiers;
    const t = pool[this.rnd.nextInt(pool.length)];
    this.s.board[e[this.rnd.nextInt(e.length)]] = -t;
    return true;
  }

  private maybeAdItem() {
    if (this.rnd.nextDouble() < AD_ITEM_CHANCE && this.spawnAdItem()) { this.save(); this.changed(); }
  }

  private unlockAdItem(i: number) {
    const t = -this.s.board[i];
    this.rewardedAd("ad_item", "Item unlocks in", () => {}, () => {
      if (this.s.board[i] !== -t) return;
      this.s.board[i] = t;
      this.anim(i, "pop");
      this.save();
      this.changed();
    });
  }

  /** First Home visit: a gift tile; tapping it gives 3-5 starter items, always a pair. */
  private placeFirstGift() {
    if (this.s.firstGift) return;
    const e = this.emptyCells();
    if (e.length === 0) return;
    this.s.firstGift = true;
    const mid = 3 * COLS + 2;
    const i = this.s.board[mid] === 0 ? mid : e[this.rnd.nextInt(e.length)];
    this.s.board[i] = GIFT_TILE;
    this.anim(i, "spawn");
    this.save();
  }

  private openGiftTile(i: number) {
    this.ui.burst(this.ui.center(A.cell(i)), 14);
    this.s.board[i] = 0;
    const n = 3 + this.rnd.nextInt(3);
    const live = this.liveChains();
    if (live.length > 0) {
      const pick = () => live[this.rnd.nextInt(live.length)];
      const c0 = pick();
      for (let k = 0; k < n; k++) {
        const t = k < 2 ? c0 * 10 + 1 : pick() * 10 + (this.rnd.nextDouble() < 0.5 ? 1 : 2);
        if (!this.placeItem(t)) this.s.queue.push(t);
      }
    }
    this.save();
    this.changed();
  }

  private placeItem(v: number): boolean {
    const e = this.emptyCells();
    if (e.length === 0) return false;
    const i = e[this.rnd.nextInt(e.length)];
    this.s.board[i] = v;
    this.anim(i, "spawn");
    return true;
  }

  private drainQueue() {
    while (this.s.queue.length > 0 && this.placeItem(this.s.queue[0])) this.s.queue.shift();
    this.save();
  }

  openMerge() {
    this.mergeOpen = true;
    this.drainQueue();
    this.placeFirstGift();
    this.changed();
  }

  closeMerge() {
    this.mergeOpen = false;
    this.sel = null;
    this.ui.cancelDrag();
    this.changed();
  }

  bagClick() {
    if (this.s.seenItem) this.openMerge(); else this.showTip(A.bag, "Unlocks with your first item");
  }

  /**
   * Finger went down on a cell. Returns true when a drag of that tile may start;
   * gift tiles, ad items and empty cells are handled right here.
   */
  cellDown(i: number): boolean {
    const t = this.s.board[i];
    if (t === 0) {
      const sl = this.sel;
      if (sl !== null && this.s.board[sl] > 0) { this.sel = null; this.dropOn(sl, i); }
      return false;
    }
    if (t === GIFT_TILE) { this.sel = null; this.openGiftTile(i); return false; }
    if (t < 0) { this.sel = null; this.unlockAdItem(i); return false; }
    return true;
  }

  /** A tile was tapped without dragging: pick it, or merge / move the picked one onto it. */
  cellTap(i: number) {
    const sl = this.sel;
    if (sl !== null && sl !== i && this.s.board[sl] > 0) { this.sel = null; this.dropOn(sl, i); }
    else { this.sel = this.sel === i ? null : i; this.changed(); }
  }

  /** A dragged tile was released over `to` (null = outside the board). */
  dragEnd(from: number, to: number | null) {
    this.sel = null;
    if (to !== null) this.dropOn(from, to); else this.changed();
  }

  dropOn(a: number, b: number) {
    if (a === b) { this.changed(); return; }
    const ta = this.s.board[a];
    const tb = this.s.board[b];
    if (tb === GIFT_TILE || tb < 0) { this.anim(b, "wiggle"); this.changed(); return; }
    if (tb === 0) {
      this.s.board[b] = ta; this.s.board[a] = 0;
    } else if (ta === tb) {
      if (this.isTop(ta)) { this.anim(b, "wiggle"); this.changed(); return; }
      this.s.board[a] = 0;
      this.s.board[b] = ta + 1;
      this.anim(b, "pop");
      this.ui.burst(this.ui.center(A.cell(b)), 10);
      if (this.isTop(ta + 1)) this.completeChain(this.vC(ta), b);
      if (this.mergeOpen && this.s.queue.length > 0) this.drainQueue();
      this.save();
      this.changed();
      return;
    } else {
      this.s.board[a] = tb; this.s.board[b] = ta;
    }
    this.save();
    this.changed();
  }

  /** A chain reached its last item: it becomes decor and the tap object evolves. */
  private completeChain(c: number, cell: number) {
    const l = this.lv();
    const top = l.chains[c][l.chains[c].length - 1];
    const from = this.ui.center(A.cell(cell));
    if (this.role(c) === "next") { this.s.board[cell] = 0; this.closeMerge(); this.levelDone(); return; }
    if (this.done(c)) {
      const bonus = this.barReward() * 5;
      this.s.board[cell] = 0;
      this.s.coins += bonus;
      this.ui.floatText("+$" + fmt(bonus), from);
      this.ui.fly("coin", from, this.ui.center(A.coinIcon), 600, 40, false, () => this.ui.bump("coinpill"));
      this.save();
      return;
    }
    this.setDone(c);
    if (l.kind === "button") this.s.unlAuto = true;
    this.s.board[cell] = 0;
    const fin = this.allDone();
    this.save();
    const isBtn = l.kind === "button";
    this.showReveal(
      isBtn ? artIcon("t5") : artIcon(top),
      isBtn ? "Aura unlocked!" : "New decor!",
      isBtn
        ? "Your button glows now.<br><b>Auto unlocked</b>: your button can tap itself.<br><b>Eggs now drop</b>: merge them in Home to meet a new pet."
        : `${NAMES[top] ?? top} now decorates the main screen · ${this.doneCount()}/${l.chains.length}`,
      from,
      [btn(fin ? "Go tap" : "Nice", "green", () => { if (fin && isBtn) this.closeMerge(); this.checkLevel(); })],
    );
  }

  private checkLevel() { if (this.s.phase !== "end" && this.ready() && this.allDone()) this.levelDone(); }

  private eggTap(n: number) {
    const l = this.lv();
    const before = this.eggStage();
    this.s.egg = Math.min(l.eggGoal, this.s.egg + n);
    const after = this.eggStage();
    if (after === before) return;
    if (after < 3 && l.kind === "button") return;
    const p = this.ui.center(A.base);
    this.ui.burst(p, 12);
    if (after < 3) { this.ui.floatText("Crack!", p); return; }
    this.save();
    const isBtn = l.kind === "button";
    this.showReveal(
      isBtn ? { kind: "keycap" } : artIcon(l.pet),
      isBtn ? "New button!" : "The egg hatched!",
      isBtn
        ? "Your button turned into a keyboard key!<br>Next: finish its aura, then merge a new egg in Home."
        : `Your ${l.name.toLowerCase()} is here!<br>Next: finish its decor` + (l.roles.includes("next") ? ", then merge a new egg in Home." : " in Home."),
      p, [btn("Play")],
    );
  }

  /** New level: every item left in Home, the bag and on the floor is sold (higher tier = worth more). */
  sellHome(): [number, number] {
    const r = this.barReward();
    let n = 0;
    let sum = 0;
    [...this.s.board, ...this.s.queue, ...this.s.loot.filter((o) => !o.coin).map((o) => o.item)].forEach((v) => {
      if (v > 0 && v !== GIFT_TILE) { n++; sum += r * 0.5 * 2 ** (this.vT(v) - 1); }
    });
    return [n, sum];
  }

  /** Level done: next object; upgrades, bar and Home reset; coins and total taps kept. */
  private levelDone() {
    const l = this.lv();
    const next = LEVELS[this.s.stage];
    if (next === undefined) {
      this.s.phase = "end";
      this.save();
      this.showDialog({ title: "Level clear!", icon: artIcon(l.pet || "gift"), body: ["All pets are home. More pets coming soon."], buttons: [btn("Keep tapping")] });
      return;
    }
    const [n, sum] = this.sellHome();
    this.newStage(this.s.stage + 1);
    this.s.coins += sum;
    this.save();
    this.showDialog({
      title: "Level clear!", icon: artIcon("egg0"),
      body: [
        `A new egg appeared: a <b>${next.name.toLowerCase()}</b> is inside.`,
        (n > 0 ? `Home items sold: <b>${n}</b> for <b>+$${fmt(sum)}</b>` : "Home is cleared") +
          `<br>Upgrades reset to <b>Lv 0</b><br>Coins kept: <b>$${fmt(this.s.coins)}</b>`,
        `Tap the egg ${next.eggGoal} times to hatch it, then make its ${next.chains.length} decor in Home.`,
      ],
      buttons: [btn("Tap the egg")],
    });
  }

  private newStage(n: number) {
    this.s.loot.filter((o) => o.coin).map((o) => o.id).forEach((id) => this.collect(id));
    this.s.loot = [];
    this.s.stage = n;
    this.s.done = [];
    this.s.phase = "merge";
    this.s.egg = 0;
    this.s.board = new Array<number>(this.s.board.length).fill(0);
    this.s.queue = [];
    this.cellAnims.clear();
    this.s.gain = 0; this.s.luck = 0; this.s.auto = 0; this.s.bar = 0; this.s.fills = 0;
    this.save();
    this.changed();
  }

  // ---------- dialogs, reveal, tips ----------
  showDialog(d: Dialog) { this.dialog = d; this.changed(); }

  dialogButton(b: Btn) {
    this.dialog = null;
    this.changed();
    b.action?.();
  }

  private showReveal(icon: Icon, title: string, sub: string, from: Pos | null, buttons: Btn[]) {
    const r: Reveal = { nonce: ++this.nonce, icon, title, sub, from, buttons };
    if (this.reveal !== null) this.revealQueue.push(r); else this.reveal = r;
    this.changed();
  }

  revealButton(b: Btn) {
    this.reveal = null;
    this.changed();
    b.action?.();
    if (this.reveal === null) {
      const r = this.revealQueue.shift();
      if (r !== undefined) this.reveal = { ...r, nonce: ++this.nonce };
    }
  }

  showTip(a: Anchor, text: string, icons: string[] = []) {
    this.tip = { anchor: a, text, icons, until: this.now + 2500 };
    this.changed();
  }

  qTip(key: string) { this.showTip(A.q(key), QTIP[key] ?? ""); }

  /** Tap a goal in the Home header: what it gives, or how to unlock it. */
  goalTip(c: number) {
    const g = this.goals()[c];
    const r = this.role(c);
    if (!g.lock) { if (r !== "next") this.showTip(A.goalIcon(c), "Adds +0.5 bonus tap multiplier!"); return; }
    this.showTip(A.goalIcon(c), r === "next" ? "Complete all decor for eggs!" : r === "neck" ? "Hatch your pet first!" : "Finish the decor before it first!");
  }

  multTip() {
    const l = this.lv();
    const icons = l.chains.flatMap((ch, c) => (this.role(c) !== "next" && this.done(c) ? [ch[ch.length - 1]] : []));
    this.showTip(A.tmul, `Each tap multiplied by x${trimNum(this.decorMul())}!<br>Decors:`, icons);
  }

  openSettings() {
    this.showDialog({
      title: "Settings", body: ["Tap & Merge"],
      buttons: [
        btn("Close", "gray"),
        btn("Reset progress", "red", () => {
          this.showDialog({ title: "Reset?", body: ["All progress will be erased."], buttons: [btn("Cancel", "gray"), btn("Yes, reset", "red", () => this.resetAll())] });
        }),
      ],
    });
  }

  resetAll() {
    this.store.clear();
    this.s = new State();
    this.megaEnd = 0; this.x2End = 0; this.tapTimes = []; this.sessTaps = 0;
    this.countdown = null; this.adQueue = []; this.revealQueue = []; this.timers = []; this.cellAnims.clear(); this.lootId = 0;
    this.closeMerge();
    this.save();
    this.changed();
  }

  /** Back press: closes the top layer. Returns false when there was nothing to close. */
  back(): boolean {
    if (this.reveal !== null || this.countdown !== null) return true;
    if (this.dialog !== null) { this.dialog = null; this.changed(); return true; }
    if (this.mergeOpen) { this.closeMerge(); return true; }
    return false;
  }

  // ---------- main loop ----------
  frame(t: number) {
    if (this.lastT < 0) this.lastT = t;
    const dt = Math.min(0.1, (t - this.lastT) / 1000);
    this.lastT = t;
    this.now = t;

    const due = this.timers.filter((x) => x[0] <= t);
    if (due.length > 0) {
      this.timers = this.timers.filter((x) => x[0] > t);
      due.forEach((x) => x[1]());
    }

    const c = this.countdown;
    if (c !== null && t >= c.nextAt) {
      c.n--;
      // Back from the background: keep counting real seconds instead of catching up at once.
      c.nextAt = Math.max(c.nextAt + 1000, t + 500);
      if (c.n <= 0) {
        this.countdown = null; this.dialog = null; this.changed(); c.done();
        const n = this.adQueue.shift();
        if (n !== undefined) { n.nextAt = this.now + 1000; this.countdown = n; this.drawCountdown(); }
      } else this.drawCountdown();
    }

    const mega = this.megaOn();
    const rate = mega ? 15 : this.autoRate();
    if (rate > 0 && this.dialog === null && this.reveal === null) {
      this.autoAcc += dt * rate;
      let n = 0;
      while (this.autoAcc >= 1 && n < 6 && this.dialog === null && this.reveal === null) { this.autoAcc -= 1; this.tap(); n++; }
      if (n > 0) this.ui.press();
      if (this.autoAcc > 6) this.autoAcc = 0;
    }
    if (mega) {
      this.showerT -= dt;
      if (this.showerT <= 0) { this.showerT = 0.12; this.shower(); }
    }
    // Mega/x2 labels change once a second; redraw the screen only then.
    const bk = mega || this.x2On() ? this.megaLabel() + "|" + this.boostLabel() : "";
    if (bk !== this.boostKey) { this.boostKey = bk; this.version++; }

    if (this.adFly !== null && t >= this.adFly.start + this.adFly.dur) { this.adFly = null; this.scheduleAd(); this.changed(); }
    if (this.tip !== null && t >= this.tip.until) { this.tip = null; this.changed(); }

    if (t - this.lastUi > 250) {
      this.lastUi = t;
      while (this.tapTimes.length > 0 && t - this.tapTimes[0] > 3000) this.tapTimes.shift();
      const w = this.wall();
      this.s.loot.filter((o) => o.coin && o.exp >= 1 && o.exp < w).map((o) => o.id).forEach((id) => this.collect(id));
      const tps = this.tapTimes.length / 3;
      if (tps !== this.tapsPerSec) { this.tapsPerSec = tps; this.version++; }
    }
    if (t >= this.nextAd && !this.mergeOpen && this.dialog === null && this.reveal === null && !mega) this.spawnAd();
    if (this.dirty && t - this.lastSave > 2000) this.save();
  }
}
