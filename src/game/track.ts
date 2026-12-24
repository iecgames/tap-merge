// What a player does in a visit, to balance ads (IAA) and purchases (IAP). Firebase only, never one event per tap:
// taps, bars and coin flows are counted here and sent as totals.
//
//   session_end    the visit so far when the app goes to the background; a return within 5 min is the next `part` of the same `sid`
//   stage_end      a boss was beaten: time, tries, ads used, levels
//   currency_flow  coins / diamonds per source, sent with session_end and stage_end
//   offer_show, offer_choose (place = coins | board | jar | trial; choice = sra | gem | iap | close | short = wanted to pay diamonds, had too few)
//   upgrade_buy, gift_open, merge_new_tier, board_unlock, jar_get, paint_use
//   iap_show (shop or a pack's own popup), iap_start, iap_done, iap_fail (status = cancel | pending | owned | error)
//
// Every event carries the player: p_day (1 = first day), p_gems (earned so far), p_sra, p_sra_today, p_iap, level.
export type Params = Record<string, string | number>;
export type Sink = (name: string, params: Params) => void;

export interface Profile {
  firstDay: number; today: number; gems: number; sra: number; sraToday: number; iap: number; iapUsd: number;
  /** Choices in top-up popups, and ad / diamond choices since the last paid offer. */
  picks: { sra: number; gem: number; iap: number; close: number; short: number }; sincePaid: number;
}
interface Session { sid: number; part: number; at: number; tap: number; auto: number; bars: number; sra: number; coinIn: number; coinOut: number; gemIn: number; gemOut: number }
interface Stage { sec: number; tries: number; sra: number }

const KEY = "mtk.track", BACK_MS = 5 * 60_000;
const localDay = (ms: number) => { const d = new Date(ms); return Math.floor((ms - d.getTimezoneOffset() * 60000) / 86400000); };
const r2 = (n: number) => Math.round(n * 100) / 100;

export class Tracker {
  p: Profile;
  private s: Session;
  private st: Stage;
  private flows = new Map<string, { cur: string; source: string; in: number; out: number; n: number }>();
  private hiddenAt = 0;
  private level: () => number = () => 1;
  private balance: () => { coin: number; gem: number } = () => ({ coin: 0, gem: 0 });
  private sink: Sink;
  private now: () => number;
  private store: Pick<Storage, "getItem" | "setItem"> | null;

  constructor(sink: Sink, now = () => Date.now(), store: Pick<Storage, "getItem" | "setItem"> | null = null) {
    this.sink = sink; this.now = now; this.store = store;
    const day = localDay(now());
    const base: Profile = { firstDay: day, today: day, gems: 0, sra: 0, sraToday: 0, iap: 0, iapUsd: 0, picks: { sra: 0, gem: 0, iap: 0, close: 0, short: 0 }, sincePaid: 0 };
    let saved: { p?: Partial<Profile>; st?: Stage; sid?: number } = {};
    try { saved = JSON.parse(store?.getItem(KEY) || "{}") || {}; } catch { /* broken: start over */ }
    this.p = { ...base, ...saved.p, picks: { ...base.picks, ...saved.p?.picks } };
    this.st = { sec: 0, tries: 0, sra: 0, ...saved.st };
    this.st.sec = Math.max(0, this.st.sec); // negative: the app was killed right after a stage end
    this.s = this.fresh((saved.sid || 0) + 1, 1);
  }

  /** The game tells where its level and balances are. */
  bind(level: () => number, balance: () => { coin: number; gem: number }) { this.level = level; this.balance = balance; }
  private fresh(sid: number, part: number): Session { return { sid, part, at: this.now(), tap: 0, auto: 0, bars: 0, sra: 0, coinIn: 0, coinOut: 0, gemIn: 0, gemOut: 0 }; }
  private save() { try { this.store?.setItem(KEY, JSON.stringify({ p: this.p, st: this.st, sid: this.s.sid })); } catch { /* storage full */ } }
  private rollDay() { const d = localDay(this.now()); if (d !== this.p.today) { this.p.today = d; this.p.sraToday = 0; } if (this.p.firstDay > d) this.p.firstDay = d; }

  event(name: string, params: Params = {}) {
    this.rollDay();
    const p = this.p;
    this.sink(name, { ...params, level: this.level(), p_day: p.today - p.firstDay + 1, p_gems: p.gems, p_sra: p.sra, p_sra_today: p.sraToday, p_iap: p.iap });
  }

  tap(manual: boolean) { if (manual) this.s.tap++; else this.s.auto++; }
  bar() { this.s.bars++; }

  /** Coins or diamonds in (+) or out (-), by where they came from or went. */
  flow(cur: "coin" | "gem", delta: number, source: string) {
    if (!delta) return;
    const k = cur + "|" + source, f = this.flows.get(k) || { cur, source, in: 0, out: 0, n: 0 };
    if (delta > 0) { f.in += delta; this.s[`${cur}In`] += delta; } else { f.out -= delta; this.s[`${cur}Out`] -= delta; }
    f.n++; this.flows.set(k, f);
    if (cur === "gem" && delta > 0) { this.p.gems += delta; this.save(); }
  }

  /** A rewarded ad was watched to the end; its own event is sra_position (src/platform/ads.ts). */
  sra() { this.rollDay(); this.p.sra++; this.p.sraToday++; this.s.sra++; this.st.sra++; this.save(); }

  offerShow(place: string, params: Params = {}) { this.event("offer_show", { place, ...params }); }
  offerChoose(place: string, choice: "sra" | "gem" | "iap" | "close" | "short", params: Params = {}) {
    this.p.picks[choice]++; if (choice === "sra" || choice === "gem") this.p.sincePaid++; if (choice === "iap") this.p.sincePaid = 0;
    this.save(); this.event("offer_choose", { place, choice, ...params });
  }
  /** Time for a paid offer: `after` ad or diamond choices since the last one. Showing it starts the count again. */
  duePaid(after: number) { return this.p.sincePaid >= after; }
  paidShown() { this.p.sincePaid = 0; this.save(); }

  iapDone(id: string, usd: number) { this.p.iap++; this.p.iapUsd = r2(this.p.iapUsd + usd); this.p.sincePaid = 0; this.save(); this.event("iap_done", { id, usd }); }

  bossTry() { this.st.tries++; this.save(); }
  stageEnd(params: Params) {
    const sec = this.st.sec + this.sec();
    this.event("stage_end", { sec: Math.round(sec), boss_tries: this.st.tries, sra: this.st.sra, ...params });
    this.sendFlows("stage");
    this.st = { sec: -this.sec(), tries: 0, sra: 0 }; // counts from now on
    this.save();
  }

  private sec() { return this.hiddenAt ? 0 : (this.now() - this.s.at) / 1000; }
  private sendFlows(at: string) {
    const b = this.balance();
    for (const f of this.flows.values()) this.event("currency_flow", { currency: f.cur, source: f.source, gain: r2(f.in), spend: r2(f.out), count: f.n, balance: r2(f.cur === "gem" ? b.gem : b.coin), at });
    this.flows.clear();
  }

  /** The app goes to the background: the visit so far is sent, it may never come back. */
  hide() {
    if (this.hiddenAt) return;
    const s = this.s, sec = this.sec(), b = this.balance();
    this.st.sec += sec;
    if (sec >= 1) {
      this.event("session_end", { sid: s.sid, part: s.part, sec: Math.round(sec), tap: s.tap, tap_auto: s.auto, bars: s.bars, sra: s.sra,
        coin_gain: r2(s.coinIn), coin_spend: r2(s.coinOut), gem_gain: s.gemIn, gem_spend: s.gemOut, coin: r2(b.coin), gem: b.gem });
      this.sendFlows("session");
    }
    this.hiddenAt = this.now(); this.save();
  }

  /** Back in front: the same visit within 5 minutes, else a new one. */
  show() {
    if (!this.hiddenAt) return;
    const same = this.now() - this.hiddenAt < BACK_MS; this.hiddenAt = 0;
    this.s = this.fresh(this.s.sid + (same ? 0 : 1), same ? this.s.part + 1 : 1); this.save();
  }
}
