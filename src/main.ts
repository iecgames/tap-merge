// App shell around the game (src/game/game.js, its markup is in index.html). This file only adds what an Android app needs:
// real ads (rewarded, interstitial, banner) and tracking (src/platform/ads.ts), the back button, and keeping the
// game's "away" timer out of ad breaks.
import { App } from "@capacitor/app";
import { AdPolicy } from "./platform/ads.ts";
import { keepRemote } from "./game/config.ts";
import { PlayStore } from "./platform/store.ts";
import { Native, NativeAds, isNative, onNative, pageReady, type EventParams } from "./platform/native.ts";
import "./game/frame.css";
import "./game/game.css";
import "./platform.css";

declare global {
  interface Window {
    /** Read by the game's fakeAd(): present only in the Android app. */
    TMAds?: { ready(): boolean; show(placement: string): Promise<boolean> };
    /** Google Play purchases (src/game/iap.ts); without it the game sells through a demo sheet. */
    TMStore?: PlayStore;
    /** Where the game's own events go (src/game/track.ts). */
    TMLog?: (name: string, params: EventParams) => void;
  }
}

const $ = (s: string) => document.querySelector<HTMLElement>(s);
const shown = (s: string, cls: string) => !!$(s)?.classList.contains(cls);
const click = (s: string) => { const el = $(s); if (!el) return false; el.click(); return true; };

/** Android back: closes the top layer the way its own button would. False = nothing open (the app goes to the background). */
function back(): boolean {
  if (shown("#iap", "show")) return click("#iapcancel"); // demo purchase sheet
  if (shown("#adov", "show")) return true; // the browser's fake ad: only its own button closes it
  if (shown("#dlg", "show")) { if (!click("#dcard .dclose")) click("#dcard .dbtns .buy.gray"); return true; } // Close / Quit / Claim; a dialog without one stays
  if (shown("#boss", "show")) return click("#bclose"); // asks before leaving the fight
  if (shown("#coll", "open")) return click("#cclose");
  if (shown("#shop", "open")) return click("#sclose");
  if (shown("#merge", "open")) return click("#mclose");
  return false;
}

/** The play screen with nothing over it: where the banner shows (Sand Jam: ScreenInGame without a popup). */
function addSettingsLinks() {
  if ($("#dcard h2")?.textContent?.trim() !== "Settings" || $("#privbtn")) return;
  const btns = $("#dcard .dbtns"); // the game's own Settings buttons look the same (buy gray, 40 px)
  if (!btns) return;
  btns.insertAdjacentHTML("beforebegin",
    '<button class="buy gray" id="privbtn" style="margin-top:10px;height:40px">Privacy Policy</button>' +
    '<button class="buy gray" id="mailbtn" style="margin-top:10px;height:40px">Contact us</button>');
  $("#privbtn")!.onclick = () => { void Native.openPrivacyPolicy().catch(() => {}); };
  $("#mailbtn")!.onclick = () => { void Native.contactSupport().catch(() => {}); };
}

function isPlayScreen(): boolean {
  if (["#dlg", "#iap", "#adov", "#boss"].some((s) => shown(s, "show"))) return false;
  if (["#shop", "#coll", "#merge"].some((s) => shown(s, "open"))) return false;
  return !!$("#app") && !$("#intro"); // #intro: the story intro of a first launch
}

if (isNative) {
  $("#hint")?.remove(); // "Cheat mode: hold to tap": the app has no hold cheat
  const ads = new NativeAds();
  const policy = new AdPolicy(ads);
  const store = window.TMStore = new PlayStore();
  window.TMAds = {
    // Called by the game's fakeAd right before it would show a rewarded ad.
    ready: () => { const r = ads.ready(); if (!r) policy.rewardNotReady(); return r; },
    show: (placement) => ads.show(placement).then((ok) => { policy.rewardShown(placement, ok); return ok; }),
  };
  window.TMLog = (name, params) => { void Native.logEvent({ name, params, game: true }).catch(() => {}); };
  // Tunable numbers of the game (src/game/config.ts): a fetched value is used from the next launch on.
  const readConfig = () => { Native.getRemoteString({ key: "MTK_Game_Parameters" }).then(({ value }) => keepRemote(value), () => {}); };
  void onNative("remoteConfig", readConfig).then(readConfig);
  // Interstitial at the end of a level: the button of the game's "Boss defeated!" dialog (Sand Jam: Win > Next).
  // Capture phase: read the dialog's title before the game's own handler replaces it.
  document.addEventListener("click", (e) => {
    const bt = (e.target as HTMLElement | null)?.closest?.("#dcard .dbtns button");
    const title = $("#dcard h2")?.textContent?.trim();
    if (bt && title === "Boss defeated!") setTimeout(() => policy.levelWin(), 400);
  }, true);
  // Settings: Privacy Policy and Contact us, as in Sand Jam's PopupSetting (ServicesConfig privacyPolicy / emailSupport).
  // The game builds its dialogs from strings, so the two buttons are added after any tap that opens Settings.
  document.addEventListener("click", () => setTimeout(addSettingsLinks, 0), true);
  // Banner off for now (MAX banner gave no load callback on the emulator yet); the code is ready in ads.ts / NativePlugin.
  const BANNER_ON = false;
  if (BANNER_ON) policy.startBanner(isPlayScreen);
  setTimeout(() => policy.appOpen(), 3000);
  // A full-screen ad or Google's purchase sheet hides the page: those visibility changes are not the player leaving, so the game's
  // welcome-back (offline reward after 60 s away) must not see them. Registered before the game's own listener.
  document.addEventListener("visibilitychange", (e) => {
    if (ads.showing || store.showing || performance.now() - Math.max(ads.endedAt, store.endedAt) < 1500) e.stopImmediatePropagation();
  }, true);
  void pageReady.then(() => App.addListener("backButton", () => { if (!back()) void App.minimizeApp(); }));
}

void import("./game/game.js"); // after the platform is set up: the game looks for window.TMAds
