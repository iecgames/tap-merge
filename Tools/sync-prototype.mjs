#!/usr/bin/env node
// Copies the Keycap Merge HTML prototype (the claude.ai artifact) into the app, verbatim.
//
//   npm run proto -- <frame url | saved .html>   (= node Tools/sync-prototype.mjs ...)
//   node Tools/sync-prototype.mjs <frame url | saved .html> [--assets <folder or url>]
//
// <frame url>: the artifact's page, https://<id>.frame.claudeusercontent.com/_f/current/ (open the artifact,
// "open in new tab"). Writes:
//   public/proto/game.js   the game script, plus the app patches below (each one must apply, else nothing is written)
//   src/proto/game.css     the prototype's stylesheet, unchanged
//   src/proto/frame.css    the artifact frame's own base style, which the game is drawn on (font 14px, img max-width)
//   index.html             the prototype's markup inside the app's <head>
//   public/assets/**       every image the game can load (NEWART + fallbacks, story intro, fx), and the click sounds (assets/sfx)
//   prototype.json         where and when it came from
// The game script stays a classic script, as the prototype runs it (its own IIFE keeps its names private).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const isUrl = (s) => /^https?:\/\//.test(s);

/** The app's own key art (Tools/art/square_keys.py, draw_keys.py): public/art/keys/<id>.png replaces the prototype's picture <id>. */
export const KEYART = readdirSync(join(ROOT, "public/art/keys")).filter((f) => f.endsWith(".png")).map((f) => f.slice(0, -4)).sort();

/** App patches to the game script: [why, find, replace]. Keep this list short: everything else stays the prototype. */
export const PATCHES = [
  [
    "real rewarded ads in the Android app (window.TMAds, src/main.ts); the browser keeps the prototype's fake ad",
    "function fakeAd(msg, done) {\n",
    `/* [app] Android app: a real rewarded ad (AppLovin MAX) instead of the prototype's fake ad. No ad or no reward: a lost
   boss fight gets its "You lose" dialog back, so the player is never left without a way on. */
function nativeAd(msg, done) {
  const again = () => { if (B && B.phase === 'lost') loseDlg(); };
  if (!window.TMAds.ready()) { dlg(\`<h2>No ad right now</h2><div class="bigart">\${A('ad')}</div><p>Try again in a moment.</p>\`, [{ t: 'OK', cls: 'gray', cb: again }]); return; }
  adOpen = true;
  window.TMAds.show(msg).then(ok => { adOpen = false; if (ok) { if (done) done(); } else again(); });
}
function fakeAd(msg, done) {
  if (window.TMAds) { if (!adOpen) nativeAd(msg, done); return; } /* [app] */
`,
  ],
  [
    "no internal tests in the app: Settings loses its Internal tests button (cheats, 3-second ads, hold to auto click)",
    `<button class="buy gray" id="testsbtn" style="margin-top:10px;height:40px">Internal tests</button>`,
    "<!-- [app] no internal tests -->",
  ],
  [
    "no hold-to-auto-click cheat in the app, even when a tester had it on",
    "if (S.hold) { holdOn = true;",
    "if (S.hold && !window.TMAds) { /* [app] no cheats in the app */ holdOn = true;",
  ],
  [
    "Settings shows the store name of the app, not the prototype's working name",
    "<h2>Settings</h2><p>Keycap Merge</p>",
    "<h2>Settings</h2><p>My Tiny Keycap</p><!-- [app] store name -->",
  ],
  [
    "story intro: the button is seen at the keycaps' angle, and its red cap drops alone into a masked base (src/platform.css)",
    `const n2 = () => {\n    isc.insertAdjacentHTML('beforeend', \`<div class="ibtn"><div class="ilyr"><img class="ib" src="\${A_('bbase')}" alt=""><div class="icap"><img src="\${A_('bcap')}" alt=""></div><img src="\${A_('bfront')}" alt=""></div></div>\`);`,
    `const n2 = () => { /* [app] button art and mask */\n    isc.insertAdjacentHTML('beforeend', \`<div class="ibtn"><div class="ilyr"><img class="ib" src="art/btn_base.png" alt=""><div class="bmask"><img src="art/btn_cap.png" alt=""></div></div></div>\`);`,
  ],
  [
    "keys seen as a rounded rectangle: the app's own caps, bases and parts (KEYART) before the prototype's, old art",
    "const F = (src, f) => ({ src: 'assets/' + src + '.png', f: f || '' });",
    `/* [app] key art */ const KEYART = new Set(${JSON.stringify(KEYART)}), keyArt = id => KEYART.has(id) ? 'art/keys/' + id + '.png' : '';
const F = (src, f) => ({ src: keyArt(src) || 'assets/' + src + '.png', f: f || '' });`,
  ],
  [
    "the same, new art",
    "if (hasNew(id)) c.push({ src: 'assets/new/' + id + '.png', f: '' });",
    "if (hasNew(id)) c.push({ src: keyArt(id) || 'assets/new/' + id + '.png', f: '' }); /* [app] key art */",
  ],
  [
    "the same, story intro",
    "const A_ = n => 'assets/' + n + '.png', tms = []",
    "const A_ = n => /* [app] key art */ keyArt(n) || 'assets/' + n + '.png', tms = []",
  ],
];

/** The store name: the page title of the app (the prototype's title is its working name). */
export const APP_NAME = "My Tiny Keycap";

export function applyPatches(js) {
  for (const [why, find, rep] of PATCHES) {
    const n = js.split(find).length - 1;
    if (n !== 1) throw new Error(`patch "${why}": anchor found ${n} times (needs exactly 1). The prototype changed: update PATCHES.`);
    js = js.replace(find, () => rep);
  }
  return js;
}

/** Splits the artifact page into its stylesheet, body markup and game script (the frame runtime is left out). */
export function splitPage(html) {
  // The frame runtime injects its own <style> in front of the page's <title>. It is not the game's stylesheet, but the
  // game is drawn on top of it in the artifact (base font 14px, img max-width), so it is kept apart as frameCss.
  const t = Math.max(0, html.indexOf("</title>"));
  const own = html.slice(t);
  const frameCss = [...html.slice(0, t).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1].trim()).join("\n");
  const styles = [...own.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
  if (styles.length !== 1) throw new Error(`expected 1 <style>, found ${styles.length}`);
  // The frame runtime wraps the page in its own <html><body>: the game's markup is in the page's <body>, after its <title>.
  const b0 = html.indexOf("<body", t), b1 = html.lastIndexOf("</body>");
  if (b0 < 0 || b1 < 0) throw new Error("no <body>");
  const body = html.slice(html.indexOf(">", b0) + 1, b1);
  const scripts = [...body.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  if (scripts.length !== 1) throw new Error(`expected 1 <script> in <body>, found ${scripts.length}`);
  const markup = body.replace(/<script[^>]*>[\s\S]*?<\/script>/g, "").trim();
  const title = ((html.match(/<title>([^<]*)<\/title>/) || [])[1] || "").replace(/&amp;/g, "&");
  return { css: styles[0].trim() + "\n", frameCss: frameCss ? frameCss + "\n" : "", markup, js: scripts[0], title };
}

/**
 * Files the game loads from assets/: its new art (NEWART, assets/new/<id>.png, minus the ids BLOCKED keeps from
 * loading), the older art its fallbacks name (F('<id>') = assets/<id>.png) and the click sounds of every profile.
 */
export function assetList(js) {
  const art = js.match(/const NEWART = new Set\(\/\*NEWART\*\/(\[[\s\S]*?\])(?:\/\*ENDNEW\*\/)?\);/);
  if (!art) throw new Error("NEWART set not found in the game script");
  const blocked = js.match(/const BLOCKED = id => \/(.+?)\/\.test\(id\)/);
  const skip = blocked ? new RegExp(blocked[1]) : null;
  // Listed art nothing else in the script names (cap_music, which the artifact does not even hold) is never drawn.
  const rest = js.replace(art[0], ""), used = (id) => id.replace(/_t\d$/, "").split("_").every((s) => rest.includes(s));
  const fresh = JSON.parse(art[1]).filter((id) => !(skip && skip.test(id)) && used(id));
  // Every way the script builds an assets/ path; a new one stops the sync, else its files would be missing in the app.
  const odd = [...js.matchAll(/["'`](assets\/.{0,24})/g)].map((m) => m[1]).filter((s) =>
    !/^assets\/(new\/' \+ id|' \+ (src|n) \+ '\.png'|fx\/' \+ n \+ '\.png'|sfx\/' \+ k|[\w\/]+\.(png|jpg)\b)/.test(s));
  if (odd.length) throw new Error(`the game builds asset paths the sync does not know: ${odd.join(" | ")}. Update assetList.`);
  const names = (re) => [...js.matchAll(re)].flatMap((m) => m[1].match(/[a-z0-9_]+/g));
  const old = [...names(/\bF\('([a-z0-9_]+)'/g), // fallback art
    ...names(/\bA_\('([a-z0-9_]+)'\)/g), ...names(/\[((?:'[a-z0-9_]+',?\s*)+)\]\.map\(n => `[^`]*A_\(n\)/g)]; // story intro
  const fx = names(/'(fx_[a-z0-9_]+)'/g), whole = [...js.matchAll(/["'](assets\/[\w\/]+\.(?:png|jpg))\b/g)].map((m) => m[1]);
  const snd = js.match(/\[((?:'[a-z]+',?\s*)+)\]\.forEach\(k => \['down', 'up'\]/);
  const sounds = snd ? [...snd[1].matchAll(/'([a-z]+)'/g)].map((m) => m[1]) : [];
  return {
    img: [...new Set([...fresh.map((id) => `assets/new/${id}.png`), ...old.map((id) => `assets/${id}.png`),
      ...fx.map((n) => `assets/fx/${n}.png`), ...whole])],
    sfx: sounds.flatMap((k) => [`assets/sfx/${k}_down.mp3`, `assets/sfx/${k}_up.mp3`]),
  };
}

const INDEX = (markup, title) => `<!doctype html>
<html lang="en" data-theme="light">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />
  <meta name="theme-color" content="#D9D3F5" />
  <title>${title.replace(/&/g, "&amp;")}</title>
  <link rel="preload" href="/fonts/fredoka.ttf" as="font" type="font/ttf" crossorigin />
</head>
<!-- Markup below: generated by tools/sync-prototype.mjs from the prototype, do not edit by hand. -->
<body>
${markup}
<script type="module" src="/src/main.ts"></script>
</body>
</html>
`;

async function get(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" }, redirect: "follow" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return { buf: Buffer.from(await r.arrayBuffer()), url: r.url };
    } catch (e) {
      if (i >= tries) throw new Error(`${url}: ${e.message}`);
      await new Promise((ok) => setTimeout(ok, 1000 * i));
    }
  }
}

async function main() {
  const args = process.argv.slice(2), src = args[0], ai = args.indexOf("--assets");
  if (!src) {
    console.error("usage: node Tools/sync-prototype.mjs <frame url | saved .html> [--assets <folder or url>]");
    process.exit(2);
  }
  let html, base, finalUrl = null;
  if (isUrl(src)) {
    const page = await get(src.endsWith("/") ? src : src + "/");
    html = page.buf.toString("utf8"); base = src.endsWith("/") ? src : src + "/"; finalUrl = page.url;
  } else {
    html = readFileSync(src, "utf8"); base = dirname(resolve(src));
  }
  if (ai >= 0) base = args[ai + 1];

  const { css, frameCss, markup, js, title } = splitPage(html);
  const game = applyPatches(js);
  const list = assetList(js);

  // fetch every asset first: nothing is written when one is missing
  const files = [...list.img, ...list.sfx], got = new Map(), missing = [];
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < files.length) {
      const f = files[next++];
      try {
        got.set(f, isUrl(base) ? (await get(new URL(f, base.endsWith("/") ? base : base + "/").href)).buf : readFileSync(join(base, f)));
      } catch (e) { missing.push(`${f} (${e.message})`); }
    }
  }));
  if (missing.length) throw new Error("assets missing:\n  " + missing.join("\n  "));

  const put = (p, data) => { const f = join(ROOT, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, data); };
  put("public/proto/game.js", "/* Generated by tools/sync-prototype.mjs from the prototype: do not edit, re-run the sync. App patches are marked [app]. */\n" + game);
  put("src/proto/game.css", "/* Generated by tools/sync-prototype.mjs from the prototype: do not edit, re-run the sync. */\n" + css);
  put("src/proto/frame.css", "/* Generated by tools/sync-prototype.mjs: the base style the artifact frame puts under the game. Do not edit. */\n" + frameCss);
  put("index.html", INDEX(markup, APP_NAME));
  let changed = 0;
  for (const [f, data] of got) {
    const p = join(ROOT, "public", f);
    if (existsSync(p) && readFileSync(p).equals(data)) continue;
    put(join("public", f), data); changed++;
  }
  const version = finalUrl && (finalUrl.match(/\/_f\/([^/]+)\//) || [])[1];
  put("prototype.json", JSON.stringify({
    source: isUrl(src) ? src : "(local file)", version: version || null, synced: new Date().toISOString().slice(0, 10),
    sha256: createHash("sha256").update(html).digest("hex"), title, assets: files.length,
  }, null, 2) + "\n");
  // The app sells nothing yet (no Google Play Billing): paid offers stay out. The prototype's demo sheet must not be used.
  const sales = js.split("iapSheet(").length - 2;
  if (sales > 0) console.warn(`WARNING: the prototype calls its demo purchase sheet iapSheet() ${sales} time(s): hide those paid offers in the app (a patch) before shipping.`);
  console.log(`prototype "${title}"${version ? " " + version : ""}: game.js ${game.length} B, css ${css.length} B, ${files.length} assets (${changed} new or changed)`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
}
