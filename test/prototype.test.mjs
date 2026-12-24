// Checks the copy of the prototype the app ships (Tools/sync-prototype.mjs): the game script still parses as a
// classic script, every app patch is in, and every file the game loads from assets/ is there.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Script } from "node:vm";
import { KEYART, PATCHES, applyPatches, assetList } from "../Tools/sync-prototype.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const game = read("public/proto/game.js").replace(/\r\n/g, "\n");

test("the game script parses as a classic script", () => {
  assert.doesNotThrow(() => new Script(game, { filename: "game.js" }));
});

test("every app patch is applied once", () => {
  for (const [why, , rep] of PATCHES) assert.equal(game.split(rep).length - 1, 1, why);
});

test("a patch whose anchor is gone stops the sync", () => {
  assert.throws(() => applyPatches("{ function other() {} }"), /anchor found 0 times/);
});

test("every image and sound the game loads is in public/assets", () => {
  const { img, sfx } = assetList(game);
  assert.ok(img.length > 50 && sfx.length >= 2);
  for (const f of ["assets/intro_world.jpg", "assets/fx/fx_dust.png", "assets/kk_kitty_sad.png"]) assert.ok(img.includes(f), f); // story intro
  const own = [...game.matchAll(/"(art\/\w+\.png)"/g)].map((m) => m[1]); // the app's own art, named by a patch
  assert.ok(own.length);
  const missing = [...img, ...sfx, ...own].filter((f) => !existsSync(new URL("../public/" + f, import.meta.url)));
  assert.deepEqual(missing, []);
});

test("an asset path built in a new way stops the sync", () => {
  assert.throws(() => assetList(game + "\nnew Image().src = 'assets/new_folder/' + x + '.png';"), /asset paths the sync does not know/);
});

test("index.html holds the game's markup and loads the app shell", () => {
  const html = read("index.html");
  for (const id of ["app", "stage", "merge", "board", "dlg", "shop", "coll", "boss", "iap"]) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /src="\/src\/main\.ts"/);
});

test("every cap and finished base of the game has the app's own key art", () => {
  const { img } = assetList(game);
  const ids = img.map((f) => f.match(/^assets\/new\/((?:cap|base[12])_.+)\.png$/)).filter(Boolean).map((m) => m[1]);
  assert.ok(ids.length > 40);
  assert.deepEqual([...ids, "kbase_nohook", "core2_white", "kcap_blank", "kcap_banana"].filter((id) => !KEYART.includes(id)), []);
});
