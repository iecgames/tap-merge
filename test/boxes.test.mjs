import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { BOX } from "../src/game/boxes.ts";
import { ITEMS, TIER_SIZE, artAt, fitTier } from "../src/game/items.ts";

const art = (id, t) => t <= 4 ? `${id}_t${t}` : artAt(id, t);

test("every picture of a chain is measured", () => {
  for (const x of Object.values(ITEMS)) for (let t = x.drop ? 1 : 5; t <= 7; t++) {
    const n = art(x.id, t);
    assert.ok(BOX[n], n);
    assert.ok(["new/" + n, n, n.replace("cap_banana", "kcap_banana")].some((p) => existsSync(new URL(`../public/assets/${p}.png`, import.meta.url))), n);
  }
});

test("a higher tier is drawn bigger, and stays on its tile", () => {
  for (const x of Object.values(ITEMS).filter((x) => x.drop)) {
    let before = 0;
    for (let t = 1; t <= 7; t++) {
      const n = art(x.id, t), f = fitTier(n, t), looks = BOX[n][3] * f.width / 100;
      assert.ok(looks > before * 1.03, `${n} level ${t}: ${looks} after ${before}`);
      assert.ok(BOX[n][2] * f.width <= 98.01, n);
      before = looks;
    }
  }
  assert.ok(TIER_SIZE.every((s, i) => !i || s > TIER_SIZE[i - 1]));
});
