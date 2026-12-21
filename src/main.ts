// App shell around the prototype. The game itself is public/proto/game.js (copied from the prototype by
// Tools/sync-prototype.mjs) and its markup is in index.html; this file only adds what an Android app needs:
// real rewarded ads, the back button, and keeping the game's "away" timer out of ad breaks.
import { App } from "@capacitor/app";
import { NativeAds, isNative } from "./platform/native.ts";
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

function startGame() {
  const s = document.createElement("script");
  s.src = "proto/game.js"; // classic script on purpose, see Tools/sync-prototype.mjs
  document.body.appendChild(s);
}

if (isNative) {
  const ads = new NativeAds();
  let adEnd = 0;
  window.TMAds = {
    ready: () => ads.ready(),
    show: (placement) => ads.show(placement).finally(() => { adEnd = performance.now(); }),
  };
  // A full-screen ad hides the page: those visibility changes are not the player leaving, so the game's
  // welcome-back (offline reward after 60 s away) must not see them. Registered before the game's own listener.
  document.addEventListener("visibilitychange", (e) => {
    if (ads.showing || performance.now() - adEnd < 1500) e.stopImmediatePropagation();
  }, true);
  void App.addListener("backButton", () => { if (!back()) void App.minimizeApp(); });
}

startGame();
