// App shell around the prototype. The game itself is public/proto/game.js (copied from the prototype by
// Tools/sync-prototype.mjs) and its markup is in index.html; this file only adds what an Android app needs:
// real ads (rewarded, interstitial, banner) and tracking (src/platform/ads.ts), the back button, and keeping the
// game's "away" timer out of ad breaks.
import { App } from "@capacitor/app";
import { AdPolicy } from "./platform/ads.ts";
import { Native, NativeAds, isNative } from "./platform/native.ts";
import "./proto/game.css";
import "./platform.css";

declare global {
  interface Window {
    /** Read by the game's fakeAd() patch: present only in the Android app. */
    TMAds?: { ready(): boolean; show(placement: string): Promise<boolean> };
  }
}

const $ = (s: string) => document.querySelector<HTMLElement>(s);
const shown = (s: string, cls: string) => !!$(s)?.classList.contains(cls);
const click = (s: string) => { const el = $(s); if (!el) return false; el.click(); return true; };

/** Android back: closes the top layer the way its own button would. False = nothing open (the app goes to the background). */
function back(): boolean {
  if (click(".iap .iapcancel")) return true; // demo purchase sheet
  if (shown("#dlg", "show")) { click("#dcard .dbtns .buy.gray"); return true; } // Close / Cancel / Back / No thanks; an ad countdown stays
  if (shown("#reveal", "show") || shown("#perkov", "show")) return true; // locked: only their own buttons close them
  if (shown("#coll", "open")) return click("#cclose");
  const dual = shown("#app", "dual");
  if (dual) { // Dual flow: Shop / Merge / Locked are tabs; back goes to the Key tab
    const on = $("#nav .ntab.on")?.dataset.v;
    if (on && on !== "key") return click('#nav .ntab[data-v="key"]');
    return false;
  }
  if (shown("#shop", "open")) return click("#sclose");
  if (shown("#merge", "open")) return click("#mclose");
  return false;
}

/** The play screen with nothing over it: where the banner shows (Sand Jam: ScreenInGame without a popup). */
function addSettingsLinks() {
  if ($("#dcard h2")?.textContent?.trim() !== "Settings" || $("#privbtn")) return;
  const btns = $("#dcard .dbtns");
  if (!btns) return;
  btns.insertAdjacentHTML("beforebegin",
    '<button class="buy devbtn" id="privbtn">Privacy Policy</button><button class="buy devbtn" id="mailbtn">Contact us</button>');
  $("#privbtn")!.onclick = () => { void Native.openPrivacyPolicy().catch(() => {}); };
  $("#mailbtn")!.onclick = () => { void Native.contactSupport().catch(() => {}); };
}

function isPlayScreen(): boolean {
  if (shown("#dlg", "show") || shown("#reveal", "show") || shown("#perkov", "show") || $(".iap")) return false;
  if (["#shop", "#coll", "#merge", "#lockv"].some((s) => shown(s, "open"))) return false;
  if (shown("#app", "dual")) {
    const on = $("#nav .ntab.on")?.dataset.v;
    if (on && on !== "key" && on !== "pet") return false;
  }
  return !!$("#app");
}

function startGame() {
  const s = document.createElement("script");
  s.src = "proto/game.js"; // classic script on purpose, see Tools/sync-prototype.mjs
  document.body.appendChild(s);
}

if (isNative) {
  const ads = new NativeAds();
  const policy = new AdPolicy(ads);
  window.TMAds = {
    // Called by the game's fakeAd patch right before it would show a rewarded ad.
    ready: () => { const r = ads.ready(); if (!r) policy.rewardNotReady(); return r; },
    show: (placement) => ads.show(placement).then((ok) => { policy.rewardShown(placement, ok); return ok; }),
  };
  // Interstitial at the end of a level: the button of the game's level-clear dialog (Sand Jam: Win > Next).
  // Capture phase: read the dialog's title before the game's own handler replaces it.
  document.addEventListener("click", (e) => {
    const bt = (e.target as HTMLElement | null)?.closest?.("#dcard .dbtns button");
    const title = $("#dcard h2")?.textContent?.trim();
    if (bt && (title === "Level clear!" || title === "All pets home!")) setTimeout(() => policy.levelWin(), 400);
  }, true);
  // Settings: Privacy Policy and Contact us, as in Sand Jam's PopupSetting (ServicesConfig privacyPolicy / emailSupport).
  // The game builds its dialogs from strings, so the two buttons are added after any tap that opens Settings.
  document.addEventListener("click", () => setTimeout(addSettingsLinks, 0), true);
  // Banner off for now (MAX banner gave no load callback on the emulator yet); the code is ready in ads.ts / NativePlugin.
  const BANNER_ON = false;
  if (BANNER_ON) policy.startBanner(isPlayScreen);
  setTimeout(() => policy.appOpen(), 3000);
  // A full-screen ad hides the page: those visibility changes are not the player leaving, so the game's
  // welcome-back (offline reward after 60 s away) must not see them. Registered before the game's own listener.
  document.addEventListener("visibilitychange", (e) => {
    if (ads.showing || performance.now() - ads.endedAt < 1500) e.stopImmediatePropagation();
  }, true);
  void App.addListener("backButton", () => { if (!back()) void App.minimizeApp(); });
}

startGame();
