// The game's files are whole: every picture and sound the game names is in public/, its markup is in index.html.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const game = read("src/game/game.js");

/** Files the game loads: new art (NEWART, minus the ids BLOCKED keeps from loading), older fallback art, effects, sounds. */
function assetList(js) {
  const art = js.match(/const NEWART = new Set\(\/\*NEWART\*\/(\[[\s\S]*?\])(?:\/\*ENDNEW\*\/)?\);/);
  assert.ok(art, "NEWART set not found in the game script");
  const skip = new RegExp(js.match(/const BLOCKED = id => \/(.+?)\/\.test\(id\)/)[1]);
  const rest = js.replace(art[0], "") + ["items", "drops"].map((f) => read(`src/game/${f}.ts`)).join(""), used = (id) => id.replace(/_[tl]\d$/, "").split("_").every((s) => rest.includes(s));
  const fresh = JSON.parse(art[1]).filter((id) => !skip.test(id) && used(id));
  const names = (re) => [...js.matchAll(re)].flatMap((m) => m[1].match(/[a-z0-9_]+/g));
  const old = [...names(/\bF\('([a-z0-9_]+)'/g), ...names(/\bA_\('([a-z0-9_]+)'\)/g), ...names(/\[((?:'[a-z0-9_]+',?\s*)+)\]\.map\(n => `[^`]*A_\(n\)/g)];
  const fx = names(/'(fx_[a-z0-9_]+)'/g), whole = [...js.matchAll(/["']((?:assets|art)\/[\w\/]+\.(?:png|jpg))\b/g)].map((m) => m[1]);
  const snd = js.match(/\[((?:'[a-z]+',?\s*)+)\]\.forEach\(k => \['down', 'up'\]/);
  const sfx = [...snd[1].matchAll(/'([a-z]+)'/g)].flatMap((m) => [`assets/sfx/${m[1]}_down.mp3`, `assets/sfx/${m[1]}_up.mp3`]);
  return { img: [...new Set([...fresh.map((id) => `assets/new/${id}.png`), ...old.map((id) => `assets/${id}.png`), ...fx.map((n) => `assets/fx/${n}.png`), ...whole])], sfx };
}

test("every picture and sound the game names is in public", () => {
  const { img, sfx } = assetList(game);
  assert.ok(img.length > 100 && sfx.length >= 8, `${img.length} pictures, ${sfx.length} sounds`);
  for (const f of ["assets/intro_world.jpg", "assets/fx/fx_dust.png", "assets/new/cap_kitty.png", "assets/new/cap_kitty_l7.png", "assets/new/jar_red.png", "assets/kcap_blank.png"]) assert.ok(img.includes(f), f);
  assert.deepEqual([...img, ...sfx].filter((f) => !existsSync(new URL("../public/" + f, import.meta.url))), []);
});

test("index.html holds the game's markup and loads the app", () => {
  const html = read("index.html");
  for (const id of ["app", "stage", "merge", "board", "dlg", "shop", "coll", "boss", "iap"]) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /src="\/src\/main\.ts"/);
});

test("no cheats in the app: Settings has no Internal tests button", () => {
  assert.doesNotMatch(game, /id="testsbtn"/);
  assert.match(game, /S\.hold && !window\.TMAds/);
});
