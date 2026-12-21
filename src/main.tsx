// Entry: builds the game, wires the platform (save, ads, back button, pause) and runs the frame loop.
// Re-rendering: the UI reads the game's plain fields and is drawn again whenever game.version changed
// (the Kotlin app's rev()); effects run on their own (Web Animations) and never re-render.
import { App } from "@capacitor/app";
import { render } from "preact";
import { NAMES } from "./game/content.ts";
import { Game } from "./game/game.ts";
import { MathRng } from "./game/types.ts";
import { NativeAds, importLegacySave, isNative } from "./platform/native.ts";
import { LocalStore } from "./platform/store.ts";
import { GameApp } from "./ui/app.tsx";
import { preloadArt } from "./ui/art.ts";
import { Bridge } from "./ui/bridge.ts";
import "./ui/styles.css";

async function boot() {
  await importLegacySave();
  const game = new Game(MathRng, LocalStore, Date.now);
  const b = new Bridge();
  game.ui = b;
  if (isNative) game.ads = new NativeAds();
  preloadArt([...Object.keys(NAMES), "sparkle", "cs1", "cs2", "cg1", "cg2", "cd"]);
  game.start(performance.now());

  const host = document.getElementById("app")!;
  const draw = () => render(<GameApp game={game} b={b} />, host);
  let drawn = -1;
  const loop = (t: number) => {
    game.frame(t);
    if (game.version !== drawn) { drawn = game.version; draw(); }
    requestAnimationFrame(loop);
  };
  draw();
  requestAnimationFrame(loop);

  document.addEventListener("visibilitychange", () => { if (document.hidden) game.save(); });
  window.addEventListener("pagehide", () => game.save());
  if (isNative) {
    void App.addListener("pause", () => game.save());
    // Back closes the top layer; with nothing open the app goes to the background, like the Kotlin activity.
    void App.addListener("backButton", () => { if (!game.back()) void App.minimizeApp(); });
  }
  (window as unknown as { tm: unknown }).tm = { game, b };
}

void boot();
