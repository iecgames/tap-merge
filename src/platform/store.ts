// Google Play as the game's store (src/game/iap.ts), through the Native plugin (Billing.java).
import type { Bought, Store } from "../game/iap.ts";
import { Native, onNative } from "./native.ts";

export class PlayStore implements Store {
  /** True while Google's sheet is open: it hides the page, which is not the player leaving. */
  showing = false;
  endedAt = 0;
  /** A debug build: the game may use its demo sheet while Play knows none of the packs. */
  debug = false;

  products(ids: string[]) { return Native.billingProducts({ ids }).then((r) => { this.debug = r.debug; return r; }); }
  buy(id: string) {
    this.showing = true;
    return Native.billingBuy({ id }).finally(() => { this.showing = false; this.endedAt = performance.now(); });
  }
  owned() { return Native.billingOwned(); }
  finish(token: string, consume: boolean) { return Native.billingFinish({ token, consume }); }
  onPurchase(fn: (p: Bought) => void) { void onNative("purchase", fn); }
}
