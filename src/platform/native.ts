// Bridge to the app's own Capacitor plugin "Native" (android/app/src/main/java/com/tap/merge/idle/NativePlugin.java):
// AppLovin MAX rewarded, interstitial and banner, Google Play Billing, Firebase / Facebook events and Remote Config.
// In the browser there is no plugin and the game shows its fake ad.
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { Bought, BuyStatus } from "../game/iap.ts";

export type EventParams = Record<string, string | number>;

interface NativeApi {
  /** ready = a rewarded ad is loaded, inter = an interstitial is. */
  isRewardedReady(): Promise<{ ready: boolean; inter: boolean }>;
  /** Resolves when the ad closes: rewarded = watched to the reward. At once with false when none is ready. */
  showRewarded(o: { placement: string }): Promise<{ rewarded: boolean }>;
  /** Resolves when the interstitial closes, or at once with shown = false when none is loaded. */
  showInter(o: { placement: string }): Promise<{ shown: boolean }>;
  showBanner(): Promise<void>;
  hideBanner(): Promise<void>;
  /** Analytics event to Firebase and Facebook; the plugin adds count, Dx, Dy, cumulative_revenue, remote_ab_name. */
  logEvent(o: { name: string; value?: number; params?: EventParams; /** Firebase only, no value or currency (src/game/track.ts) */ game?: boolean }): Promise<void>;
  /** Remote Config string; without key, the interstitial rules (MTK_SFA_Parameters). */
  getRemoteString(o: { key?: string }): Promise<{ value: string }>;
  /** Google Play Billing, used by src/platform/store.ts. debug = a debug build. */
  billingProducts(o: { ids: string[] }): Promise<{ ok: boolean; code: number; debug: boolean; products: { id: string; price: string }[] }>;
  /** Google's sheet; resolves when it closes. What was bought comes as the event "purchase". */
  billingBuy(o: { id: string }): Promise<{ status: BuyStatus; code: number }>;
  billingOwned(): Promise<{ ok: boolean; purchases: Bought[] }>;
  billingFinish(o: { token: string; consume: boolean }): Promise<{ ok: boolean }>;
  showMediationDebugger(): Promise<void>;
  /** Settings > Privacy Policy: the checklist's URL in the browser. */
  openPrivacyPolicy(): Promise<void>;
  /** Settings > Contact us: a mail to the checklist's support address with the app version and device. */
  contactSupport(): Promise<void>;
  /** Resolves once Capacitor has reset the plugins' listeners for this page: add listeners only after it. */
  pageReady(): Promise<void>;
  addListener(event: "rewardedReady", fn: (e: { ready: boolean; inter: boolean }) => void): Promise<PluginListenerHandle>;
  /** height = CSS px to keep free at the bottom for the banner. */
  addListener(event: "banner", fn: (e: { height: number }) => void): Promise<PluginListenerHandle>;
  addListener(event: "purchase", fn: (p: Bought) => void): Promise<PluginListenerHandle>;
  addListener(event: "remoteConfig", fn: (e: { ok: boolean }) => void): Promise<PluginListenerHandle>;
}

export const isNative = Capacitor.isNativePlatform();
export const Native = registerPlugin<NativeApi>("Native");

/** Capacitor drops plugin listeners when the page starts; on a first launch that comes after this script has run.
 *  Every addListener (Native's and App's back button) goes through here so none is lost. */
export const pageReady: Promise<void> = isNative ? Native.pageReady().catch(() => {}) : Promise.resolve();
export const onNative: NativeApi["addListener"] = ((event: never, fn: never) =>
  pageReady.then(() => Native.addListener(event, fn))) as NativeApi["addListener"];

/** Ads of the native app. ready() must answer at once, so readiness is kept from the plugin's events. */
export class NativeAds {
  private loaded = false;
  private interLoaded = false;
  /** True from show until the ad has closed (the ad covers the WebView meanwhile). */
  showing = false;
  /** performance.now() when the last full-screen ad closed. */
  endedAt = 0;

  constructor() {
    const set = (e: { ready: boolean; inter: boolean }) => { this.loaded = e.ready; this.interLoaded = e.inter; };
    void onNative("rewardedReady", set);
    const poll = () => Native.isRewardedReady().then(set, () => {});
    poll();
    // Safety net in case an event is missed (the WebView was paused while the SDK loaded).
    setInterval(poll, 5000);
  }

  ready() { return this.loaded && !this.showing; }
  interReady() { return this.interLoaded && !this.showing; }

  /** Shows a rewarded ad; resolves true when it was watched to the reward. */
  show(placement: string): Promise<boolean> {
    this.showing = true;
    this.loaded = false;
    return Native.showRewarded({ placement }).then((r) => r.rewarded, () => false)
      .finally(() => { this.showing = false; this.endedAt = performance.now(); });
  }

  /** Shows an interstitial; resolves true when one was shown (and has closed). */
  showInter(placement: string): Promise<boolean> {
    this.showing = true;
    this.interLoaded = false;
    return Native.showInter({ placement }).then((r) => r.shown, () => false)
      .finally(() => { this.showing = false; this.endedAt = performance.now(); });
  }
}
