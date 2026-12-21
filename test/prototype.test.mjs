// Checks the copy of the prototype the app ships (Tools/sync-prototype.mjs): the game script still parses as a
// classic script, every app patch is in, and every file the game loads from assets/ is there.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Script } from "node:vm";
import { PATCHES, applyPatches, assetList } from "../Tools/sync-prototype.mjs";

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
  const { png, sfx } = assetList(game);
  assert.ok(png.length > 50 && sfx.length >= 2);
  const missing = [...png, ...sfx].filter((f) => !existsSync(new URL("../public/" + f, import.meta.url)));
  assert.deepEqual(missing, []);
});

test("index.html holds the game's markup and loads the app shell", () => {
  const html = read("index.html");
  for (const id of ["app", "stage", "merge", "board", "dlg", "reveal", "shop", "coll", "nav"]) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /src="\/src\/main\.ts"/);
});
