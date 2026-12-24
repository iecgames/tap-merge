// `cli.mjs feature-folder <slug>`: turns a single-file feature item `features/<group>/<slug>.md` into an item folder
// `features/<group>/<slug>/<slug>.md` (so more docs can sit next to it, e.g. `new feature <x> --group <group>/<slug>`).
// Its `history/<slug>-v*.md` files move to `<slug>/history/` and its A/B variants `ab/<slug>-v*.md` to `<slug>/ab/`.
// Relative links (and front matter `links:`) follow the moves repo-wide through the shared rewriter. Nothing is committed.
import fs from "node:fs";
import path from "node:path";
import { isGenerated, loadConfig } from "./config.mjs";
import { rewriteContent } from "./links.mjs";
import { allGroupDirs, cleanSlug, findFeatureDoc, isSubGroupName, listFeatureDocs, loadSchema } from "./schema.mjs";

const toPosix = (p) => p.split(path.sep).join("/");

/** Every .md file under `dir` (repo-relative posix paths, `.git` skipped). */
export function walkMd(root, dir) {
  const out = [];
  const visit = (abs) => {
    let entries = [];
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === ".git") continue;
      const p = path.join(abs, e.name);
      if (e.isDirectory()) visit(p);
      else if (e.isFile() && e.name.endsWith(".md")) out.push(toPosix(path.relative(root, p)));
    }
  };
  visit(path.join(root, dir));
  return out.sort();
}

/** Applies { from -> to } moves of .md files with their links rewritten repo-wide (computed before anything moves). */
export function moveDocs(root, cfg, map) {
  const writes = [];
  for (const rel of walkMd(root, cfg.docsDir)) {
    if (isGenerated(cfg, rel)) continue;
    const original = fs.readFileSync(path.join(root, rel), "utf8");
    const to = map.get(rel) ?? rel;
    const content = rewriteContent(root, { from: rel, to, content: original }, map, { dirLinks: true });
    if (to !== rel || content !== original) writes.push({ from: rel, to, content });
  }
  for (const w of writes) {
    fs.mkdirSync(path.dirname(path.join(root, w.to)), { recursive: true });
    fs.writeFileSync(path.join(root, w.to), w.content);
  }
  for (const w of writes) if (w.from !== w.to) fs.rmSync(path.join(root, w.from), { force: true });
  for (const from of map.keys()) {
    const dir = path.dirname(path.join(root, from));
    try {
      if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
    } catch {}
  }
  return writes;
}

/** Turns `<group>/<slug>.md` into `<group>/<slug>/<slug>.md` (+ its history and A/B files). Returns { ok, moves, message }. */
export function featureFolder(root, cfg = loadConfig(root), rawSlug) {
  const slug = cleanSlug(rawSlug);
  if (!slug) return { ok: false, message: "usage: feature-folder <slug>" };
  const schema = loadSchema(root, cfg);
  if (isSubGroupName(schema, slug)) return { ok: false, message: `"${slug}" is a sub-group name, so it cannot be an item folder: rename the doc first` };
  const found = findFeatureDoc(root, cfg, slug);
  if (!found.ok) return { ok: false, message: found.error };
  const dir = path.posix.dirname(found.rel);
  if (path.posix.basename(dir) === slug) return { ok: false, message: `${found.rel} is already in an item folder` };
  const groupDirs = new Set(allGroupDirs(schema).map((d) => `${cfg.docsDir}/${d}`));
  if (!groupDirs.has(dir)) return { ok: false, message: `${found.rel} is not directly in a group folder (run restructure first, or it is already inside an item folder)` };
  const folder = `${dir}/${slug}`;
  if (fs.existsSync(path.join(root, folder))) return { ok: false, message: `${folder}/ already exists` };

  const map = new Map([[found.rel, `${folder}/${slug}.md`]]);
  const escaped = slug.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");
  const owned = new RegExp("^" + escaped + "-v[0-9a-z._-]*\\.md$", "i");
  // Another feature whose slug starts with `<slug>-v` (e.g. `level` vs `level-vip`) owns its own history/ab files.
  const longer = listFeatureDocs(root, cfg, schema)
    .map((r) => path.posix.basename(r, ".md").toLowerCase())
    .filter((s) => s !== slug && s.startsWith(`${slug}-v`));
  const ownedBy = (n) => owned.test(n) && !longer.some((s) => n.toLowerCase().startsWith(`${s}-v`));
  for (const sub of ["history", "ab"]) {
    let names = [];
    try {
      names = fs.readdirSync(path.join(root, dir, sub)).filter(ownedBy);
    } catch {}
    for (const n of names) map.set(`${dir}/${sub}/${n}`, `${folder}/${sub}/${n}`);
  }
  moveDocs(root, cfg, map);
  const moves = [...map].map(([from, to]) => ({ from, to }));
  return { ok: true, folder, moves, message: `moved ${moves.length} file(s) into ${folder}/ and rewrote the links to them (nothing committed)` };
}
