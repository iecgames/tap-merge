// Bridge to the app's own Capacitor plugin "Native" (android/app/src/main/java/com/tap/merge/idle/NativePlugin.java):
// rewarded ads through AppLovin MAX, and the Kotlin app's save for players who update from it.
// In the browser there is no plugin: the game then uses its 3-second fake ad.
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import type { AdPlayer } from "../game/types.ts";
import { SAVE_KEY, readRaw, writeRaw } from "./store.ts";

interface NativeApi {
  isRewardedReady(): Promise<{ ready: boolean }>;
  /** Resolves when the ad closes: rewarded = watched to the reward. At once with false when none is ready. */
  showRewarded(o: { placement: string }): Promise<{ rewarded: boolean }>;
  showMediationDebugger(): Promise<void>;
  /** The Kotlin app's save (SharedPreferences "tapmerge" / "tapmerge.v3"), or null. */
  legacySave(): Promise<{ save: string | null }>;
  addListener(event: "rewardedReady", fn: (e: { ready: boolean }) => void): Promise<PluginListenerHandle>;
}

export const isNative = Capacitor.isNativePlatform();
export const Native = registerPlugin<NativeApi>("Native");

/** Rewarded ads of the native app. ready() must answer at once, so readiness is kept from the plugin's events. */
export class NativeAds implements AdPlayer {
  private loaded = false;
  private busy = false;

  constructor() {
    void Native.addListener("rewardedReady", (e) => { this.loaded = e.ready; });
    const poll = () => Native.isRewardedReady().then((r) => { this.loaded = r.ready; }, () => {});
    poll();
    // Safety net in case an event is missed (the WebView was paused while the SDK loaded).
    setInterval(poll, 5000);
  }

  ready() { return this.loaded && !this.busy; }

  show(placement: string, done: (rewarded: boolean) => void) {
    this.busy = true;
    this.loaded = false;
    Native.showRewarded({ placement }).then(
      (r) => { this.busy = false; done(r.rewarded); },
      () => { this.busy = false; done(false); },
    );
  }
}

/** First start after updating from the Kotlin app: take over its save (same JSON format). */
export async function importLegacySave() {
  if (!isNative || readRaw(SAVE_KEY) !== null) return;
  try {
    const { save } = await Native.legacySave();
    if (save) writeRaw(SAVE_KEY, save);
  } catch {
    // no plugin / no old save: a fresh start
  }
}
