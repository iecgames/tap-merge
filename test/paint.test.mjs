// Painting a cap (src/game/paint.ts): the body takes the colour with its shade, everything else stays.
import assert from "node:assert/strict";
import { test } from "node:test";
import { COLORS } from "../src/game/drops.ts";
import { PAINT, repaint, toLab } from "../src/game/paint.ts";

const OUTLINE = [1, 13, 71], EAR = [247, 160, 180], BODY = [172, 168, 190], WALL = [125, 120, 150], CLEAR = [0, 0, 0, 0];
const pic = (...parts) => new Uint8ClampedArray(parts.flatMap(([n, c]) => Array(n).fill([...c, 255].slice(0, 4)).flat()));

test("every jar has a colour", () => { assert.deepEqual(Object.keys(PAINT), COLORS); });

test("body and its shade take the paint; outline, ears and clear pixels stay", () => {
  for (const k of COLORS) {
    const px = pic([40, OUTLINE], [400, BODY], [40, EAR], [120, WALL], [8, CLEAR]), before = px.slice(); repaint(px, PAINT[k].hex);
    const at = (i) => [...px.slice(i * 4, i * 4 + 4)], was = (i) => [...before.slice(i * 4, i * 4 + 4)];
    for (const i of [0, 440, 605]) assert.deepEqual(at(i), was(i), k);
    const n = parseInt(PAINT[k].hex.slice(1), 16), want = toLab(n >> 16, (n >> 8) & 255, n & 255), body = toLab(...at(100).slice(0, 3)), wall = toLab(...at(500).slice(0, 3));
    assert.ok(Math.hypot(body[1] - want[1], body[2] - want[2]) < 0.05, `${k} ${body} ${want}`); assert.ok(wall[0] < body[0] - 0.05, "the wall stays darker");
  }
});

test("a dark cap is painted too, its outline is not", () => {
  const px = pic([40, OUTLINE], [400, [70, 74, 125]]); repaint(px, PAINT.yellow.hex);
  assert.deepEqual([...px.slice(0, 3)], OUTLINE); assert.ok(px[400] > 200 && px[402] < 150, String(px.slice(400, 403)));
});
