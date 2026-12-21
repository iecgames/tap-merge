// Bridge to the app's own Capacitor plugin "Native" (android/app/src/main/java/com/tap/merge/idle/NativePlugin.java):
// rewarded ads through AppLovin MAX. In the browser there is no plugin and the game keeps the prototype's fake ad.
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

interface NativeApi {
  isRewardedReady(): Promise<{ ready: boolean }>;
  /** Resolves when the ad closes: rewarded = watched to the reward. At once with false when none is ready. */
  showRewarded(o: { placement: string }): Promise<{ rewarded: boolean }>;
  showMediationDebugger(): Promise<void>;
  addListener(event: "rewardedReady", fn: (e: { ready: boolean }) => void): Promise<PluginListenerHandle>;
}

export const isNative = Capacitor.isNativePlatform();
export const Native = registerPlugin<NativeApi>("Native");

/** Rewarded ads of the native app. ready() must answer at once, so readiness is kept from the plugin's events. */
export class NativeAds {
  private loaded = false;
  /** True from show() until the ad has closed (the ad covers the WebView meanwhile). */
  showing = false;

  constructor() {
    void Native.addListener("rewardedReady", (e) => { this.loaded = e.ready; });
    const poll = () => Native.isRewardedReady().then((r) => { this.loaded = r.ready; }, () => {});
    poll();
    // Safety net in case an event is missed (the WebView was paused while the SDK loaded).
    setInterval(poll, 5000);
  }

  ready() { return this.loaded && !this.showing; }

  /** Shows the ad; resolves true when it was watched to the reward. */
  show(placement: string): Promise<boolean> {
    this.showing = true;
    this.loaded = false;
    return Native.showRewarded({ placement }).then(
      (r) => r.rewarded,
      () => false,
    ).finally(() => { this.showing = false; });
  }
}
