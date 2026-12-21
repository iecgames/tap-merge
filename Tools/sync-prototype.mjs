#!/usr/bin/env node
// Copies the Tap & Merge HTML prototype (the claude.ai artifact) into the app, verbatim.
//
//   npm run proto -- <frame url | saved .html>   (= node Tools/sync-prototype.mjs ...)
//   node Tools/sync-prototype.mjs <frame url | saved .html> [--assets <folder or url>]
//
// <frame url>: the artifact's page, https://<id>.frame.claudeusercontent.com/_f/current/ (open the artifact,
// "open in new tab"). Writes:
//   public/proto/game.js   the game script, plus the app patches below (each one must apply, else nothing is written)
//   src/proto/game.css     the prototype's stylesheet, unchanged
//   index.html             the prototype's markup inside the app's <head>
//   public/assets/**       every PNG the game lists in ART, and the click sounds (assets/sfx)
//   prototype.json         where and when it came from
// The game script is a classic script (sloppy mode) on purpose: its inline onerror="lyrFb(this)" needs the
// block's functions to be globals, which a module would not give.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const isUrl = (s) => /^https?:\/\//.test(s);

/** App patches to the game script: [why, find, replace]. Keep this list short: everything else stays the prototype. */
export const PATCHES = [
  [
    "real rewarded ads in the Android app (window.TMAds, src/main.ts); the browser and the 3-second ad cheat keep the prototype's fake ad",
    "function fakeAd(msg, done) {\n",
    `/* [app] Android app: a real rewarded ad (AppLovin MAX) instead of the prototype countdown. Same 30s cooldown after it. */
function nativeAd(msg, done) {
  const tr = cur;
  if (!window.TMAds.ready()) { showDialog(\`<h2>No ad right now</h2><div class="bigem">\${art('ad')}</div><p>Try again in a moment.</p>\`, [{ t: 'OK', cls: 'gray' }]); return; }
  window.TMAds.show(msg).then(ok => {
    adCdEnd = performance.now() + 30000;
    if (!ok) return;
    markValue(); S.adN = (S.adN || 0) + 1; withTrack(tr, done);
  });
}
function fakeAd(msg, done) {
  if (window.TMAds && !ad3On()) { nativeAd(msg, done); return; } /* [app] */
`,
  ],
  [
    "no internal tests in the app: Settings loses its Internal tests button (cheats, flow switch, perks toggle, sound picker)",
    `<button class="buy devbtn" id="testsbtn">Internal tests</button>`,
    "<!-- [app] no internal tests -->",
  ],
  [
    "no hold-to-auto-click cheat in the app, even when a tester had it on",
    "holdOn = () => { try { return localStorage.getItem(HOLD_KEY) === '1'; } catch (e) { return false; } };",
    "holdOn = () => false; /* [app] no internal cheats */",
  ],
  [
    "no 3-second ad cheat in the app: always the real rewarded ad",
    "ad3On = () => { try { return localStorage.getItem(AD3_KEY) === '1'; } catch (e) { return false; } };",
    "ad3On = () => false; /* [app] no internal cheats */",
  ],
];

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
  const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
  if (styles.length !== 1) throw new Error(`expected 1 <style>, found ${styles.length}`);
  const b0 = html.indexOf("<body"), b1 = html.lastIndexOf("</body>");
  if (b0 < 0 || b1 < 0) throw new Error("no <body>");
  const body = html.slice(html.indexOf(">", b0) + 1, b1);
  const scripts = [...body.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  if (scripts.length !== 1) throw new Error(`expected 1 <script> in <body>, found ${scripts.length}`);
  const markup = body.replace(/<script[^>]*>[\s\S]*?<\/script>/g, "").trim();
  const title = ((html.match(/<title>([^<]*)<\/title>/) || [])[1] || "").replace(/&amp;/g, "&");
  return { css: styles[0].trim() + "\n", markup, js: scripts[0], title };
}

/** PNG ids the game loads from assets/ (its ART set) and the click-sound profiles (keys of SND). */
export function assetList(js) {
  const art = js.match(/const ART = new Set\(\[([\s\S]*?)\]\);/);
  if (!art) throw new Error("ART set not found in the game script");
  const ids = [...art[1].matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
  const snd = js.match(/const SND = \{([\s\S]*?)\n\};/);
  const sounds = snd ? [...snd[1].matchAll(/^\s*([a-z]+):/gm)].map((m) => m[1]) : [];
  return {
    png: ids.map((id) => `assets/${id}.png`),
    sfx: sounds.flatMap((k) => [`assets/sfx/${k}_down.mp3`, `assets/sfx/${k}_up.mp3`]),
  };
}

const INDEX = (markup, title) => `<!doctype html>
<html lang="en">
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

  const { css, markup, js, title } = splitPage(html);
  const game = applyPatches(js);
  const list = assetList(js);

  // fetch every asset first: nothing is written when one is missing
  const files = [...list.png, ...list.sfx], got = new Map(), missing = [];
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
  put("index.html", INDEX(markup, title));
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
  console.log(`prototype "${title}"${version ? " " + version : ""}: game.js ${game.length} B, css ${css.length} B, ${files.length} assets (${changed} new or changed)`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
}
