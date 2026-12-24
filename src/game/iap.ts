// Purchases: the packs, and handing each one over exactly once. What a pack contains is in game.js (grant) with its
// numbers in config.ts (iap); the store itself is Google Play (src/platform/store.ts) or, without it, a demo sheet.
//
// A purchase is granted, remembered by its token, and only then finished with the store (consumed, or acknowledged when it
// can be bought once). If the app dies in between, the store reports it again at the next start: a known token is only
// finished, an unknown one is granted. Google refunds a purchase that is not finished within 3 days.
export interface Pack {
  /** Product id in Play Console: never changes, never reused. */
  id: string;
  /** List price, for reports only: the shop shows the store's own price. */
  usd: number;
  /** Bought once and kept (also after a reinstall); the others can be bought again. */
  once?: boolean;
  name: string;
}
const pack = (id: string, usd: number, name: string, once = false): Pack => ({ id: "mtk_" + id, usd, name, once });
export const PACKS = {
  starter: pack("starter_pack", 1.99, "Starter pack", true),
  noads: pack("remove_ads", 2.99, "No ad breaks", true),
  x2: pack("x2_coins", 4.99, "Double coins", true),
  fx: pack("effect_pack", 2.99, "Best effects", true),
  gems1: pack("gems_small", 0.99, "Diamonds"),
  gems2: pack("gems_medium", 4.99, "Bag of diamonds"),
  gems3: pack("gems_large", 9.99, "Pile of diamonds"),
  chest1: pack("chest_small", 0.99, "Merge chest"),
  chest2: pack("chest_big", 2.99, "Big merge chest"),
  slots: pack("board_slots", 1.99, "More room"),
  piggy: pack("piggy_bank", 2.99, "Piggy bank"),
};
export type PackKey = keyof typeof PACKS;
const KEYS = Object.keys(PACKS) as PackKey[];
export const keyOf = (id: string) => KEYS.find((k) => PACKS[k].id === id);

/** acked: finished with the store before, so found again by a new install. */
export interface Bought { token: string; ids: string[]; qty: number; state: "bought" | "pending"; acked: boolean }
export type BuyStatus = "ok" | "pending" | "cancel" | "owned" | "error";
export interface Store {
  products(ids: string[]): Promise<{ ok: boolean; products: { id: string; price: string }[] }>;
  buy(id: string): Promise<{ status: BuyStatus; code?: number }>;
  /** Everything bought and not used up. */
  owned(): Promise<{ ok: boolean; purchases: Bought[] }>;
  finish(token: string, consume: boolean): Promise<{ ok: boolean }>;
  onPurchase(fn: (p: Bought) => void): void;
}

const KEY = "mtk.iap";
type Box = Pick<Storage, "getItem" | "setItem">;
interface Saved { own: string[]; done: string[] }
const read = (box: Box | null): Saved => {
  try { const o = JSON.parse(box?.getItem(KEY) || "{}"); return { own: Array.isArray(o.own) ? o.own : [], done: Array.isArray(o.done) ? o.done : [] }; } catch { return { own: [], done: [] }; }
};
/** Whether a once-only pack is owned, for code outside the game (the ad policy). */
export const ownsPack = (k: PackKey) => { try { return read(localStorage).own.includes(PACKS[k].id); } catch { return false; } };

export interface Hooks {
  /** Puts the pack into the game and saves it. restored = bought earlier, on another install. */
  grant(k: PackKey, qty: number, restored: boolean): void;
  /** Paid with a slow method (cash): the items come when the payment is through. */
  pending(k: PackKey): void;
  /** Prices or owned packs changed. */
  changed(): void;
}

export class Iap {
  /** The store's prices; a pack without one cannot be bought now. */
  price = new Map<PackKey, string>();
  /** True while the store's own screen is open. */
  busy = false;
  private s: Saved;
  private store: Store;
  private hooks: Hooks;
  private box: Box | null;
  private checking: Promise<boolean> | null = null;
  private told = new Set<string>();

  constructor(store: Store, hooks: Hooks, box: Box | null) {
    this.store = store; this.hooks = hooks; this.box = box; this.s = read(box);
    store.onPurchase((p) => { this.deliver(p); });
  }

  has(k: PackKey) { return this.s.own.includes(PACKS[k].id); }
  can(k: PackKey) { return this.price.has(k) && !(PACKS[k].once && this.has(k)); }

  /** Reads the prices; false when the store does not answer or knows none of the packs. */
  async load(): Promise<boolean> {
    const r = await this.store.products(KEYS.map((k) => PACKS[k].id)).catch(() => ({ ok: false, products: [] }));
    for (const p of r.products) { const k = keyOf(p.id); if (k) this.price.set(k, p.price); }
    if (r.products.length) this.hooks.changed();
    return r.ok && r.products.length > 0;
  }

  /** Asks the store what is bought: hands over what is new, finishes what was left unfinished, and drops once-only packs
   *  that were refunded. Safe to call at any time. False = the store did not answer. */
  check(): Promise<boolean> {
    return this.checking ??= (async () => {
      const before = [...this.s.own];
      const r = await this.store.owned().catch(() => ({ ok: false, purchases: [] as Bought[] }));
      if (!r.ok) return false;
      for (const p of r.purchases) this.deliver(p);
      const now = new Set(r.purchases.filter((p) => p.state === "bought").flatMap((p) => p.ids));
      const gone = before.filter((id) => !now.has(id)); // only what was owned before asking: a purchase may land meanwhile
      if (gone.length) { this.s.own = this.s.own.filter((id) => !gone.includes(id)); this.save(); this.hooks.changed(); }
      return true;
    })().finally(() => { this.checking = null; });
  }

  async buy(k: PackKey): Promise<{ status: BuyStatus; code?: number }> {
    if (this.busy || !this.can(k)) return { status: "error" };
    this.busy = true;
    const r = await this.store.buy(PACKS[k].id).catch(() => ({ status: "error" as const, code: undefined })).finally(() => { this.busy = false; });
    if (r.status === "owned") await this.check(); // left over from an earlier try
    return r;
  }

  private save() { try { this.box?.setItem(KEY, JSON.stringify(this.s)); } catch { /* storage full */ } }

  private deliver(p: Bought) {
    const keys = p.ids.map(keyOf).filter((k): k is PackKey => !!k);
    if (!keys.length) return; // a product this version does not know: left for one that does
    if (p.state === "pending") { if (!this.told.has(p.token)) { this.told.add(p.token); this.hooks.pending(keys[0]); } return; }
    if (!this.s.done.includes(p.token)) {
      for (const k of keys) {
        this.hooks.grant(k, Math.max(1, p.qty), p.acked && !!PACKS[k].once);
        if (PACKS[k].once && !this.has(k)) this.s.own.push(PACKS[k].id);
      }
      this.s.done = [...this.s.done, p.token].slice(-100);
      this.save(); this.hooks.changed();
    } else for (const k of keys) if (PACKS[k].once && !this.has(k)) { this.s.own.push(PACKS[k].id); this.save(); this.hooks.changed(); } // a refund that was undone
    if (!p.acked) void this.store.finish(p.token, !keys.every((k) => PACKS[k].once)).catch(() => {}); // fails: again at the next check
  }
}
