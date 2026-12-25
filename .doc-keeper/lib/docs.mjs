// Docs and code: tracked files, the content hash of a doc's code, doc status (current / stale / obsolete / no code),
// confirm and obsolete, units (Decision 5) and which units no doc covers.
// Globs match `git ls-files` only. A path missing on disk (sparse worktree) or under `filter=lfs` is hashed from its
// index blob, so a job worktree and the full checkout agree. CRLF is read as LF.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_UNIT_MAX_FILES, generatedPaths, unitExcludes } from "./config.mjs";
import { globError, matcher } from "./glob.mjs";
import { parse, update } from "./frontmatter.mjs";
import { git } from "./git.mjs";

export const STATUSES = ["draft", "review", "current", "stale", "obsolete"];

/** Map of tracked path -> index blob id (`git ls-files -s`). */
export function listTracked(root) {
  const r = git(root, ["ls-files", "-s", "-z"]);
  const map = new Map();
  for (const entry of String(r.stdout).split("\0")) {
    const tab = entry.indexOf("\t");
    if (tab < 0) continue;
    const [, sha] = entry.slice(0, tab).split(" ");
    map.set(entry.slice(tab + 1), sha);
  }
  return map;
}

/** The paths (of the given ones) that have `filter=lfs` (one `git check-attr --stdin` call). */
export function lfsPaths(root, paths) {
  if (!paths.length) return new Set();
  const r = git(root, ["check-attr", "--stdin", "-z", "filter"], { input: paths.join("\0") + "\0" });
  const parts = String(r.stdout).split("\0");
  const out = new Set();
  for (let i = 0; i + 2 < parts.length; i += 3) if (parts[i + 2] === "lfs") out.add(parts[i]);
  return out;
}

/** Map of blob id -> Buffer (one `git cat-file --batch` process). */
export function readBlobs(root, ids) {
  const out = new Map();
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return out;
  const buf = git(root, ["cat-file", "--batch"], { input: unique.join("\n") + "\n", buffer: true }).stdout;
  let pos = 0;
  for (const id of unique) {
    const nl = buf.indexOf(10, pos);
    if (nl < 0) break;
    const m = /^(\S+) (\S+) (\d+)$/.exec(buf.toString("utf8", pos, nl));
    pos = nl + 1;
    if (!m) continue;
    const size = Number(m[3]);
    out.set(id, buf.subarray(pos, pos + size));
    pos += size + 1;
  }
  return out;
}

const sha256 = (data, enc) => crypto.createHash("sha256").update(data, enc).digest("hex");
const normalised = (buf) => buf.toString("latin1").replace(/\r\n/g, "\n");

/**
 * Map of path -> sha256 of its normalised content (tracked: path -> blob id). Read from the working tree, else (missing,
 * LFS) from the blob; blobsOnly reads every path from its blob (the code of a commit, nothing checked out).
 */
export function fileDigests(root, paths, tracked, { blobsOnly = false } = {}) {
  const out = new Map();
  const lfs = blobsOnly ? new Set() : lfsPaths(root, paths);
  const fromBlob = blobsOnly ? [...paths] : [];
  for (const p of blobsOnly ? [] : paths) {
    if (lfs.has(p)) {
      fromBlob.push(p);
      continue;
    }
    try {
      out.set(p, sha256(normalised(fs.readFileSync(path.join(root, p))), "latin1"));
    } catch {
      fromBlob.push(p);
    }
  }
  const blobs = readBlobs(root, fromBlob.map((p) => tracked.get(p)));
  for (const p of fromBlob) out.set(p, sha256(normalised(blobs.get(tracked.get(p)) ?? Buffer.alloc(0)), "latin1"));
  return out;
}

/** The `checked` hash of a set of paths: sha256 over the sorted "<path>\0<sha256 of normalised content>\n" lines. */
export function codeHash(paths, digests) {
  return sha256([...paths].sort().map((p) => `${p}\0${digests.get(p)}\n`).join(""), "utf8");
}

const toPosix = (p) => p.split(path.sep).join("/");

/** Every .md file under the docs folder (skips .git), repo-relative. */
function walkMd(root, dir) {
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

const asList = (v) => (Array.isArray(v) ? v : typeof v === "string" && v ? [v] : []).map(String);

/** True for a path under <docsDir>/assets/ (generated asset lists, not docs). */
export const isAssetsPath = (cfg, rel) => rel.startsWith(`${cfg.docsDir}/assets/`);

/** True when a doc is code-bound (tracked for code staleness and unit coverage). */
export const isCodeBoundDoc = (doc) => doc.type === "code" || (!doc.type && (doc.code?.length ?? 0) > 0);

/** The doc record of a .md file's text, or null without front matter. */
function docOf(rel, text) {
  const { data, hasFrontMatter } = parse(text);
  if (!hasFrontMatter) return null;
  const sourceCode = asList(data.source_code);
  return {
    path: rel,
    title: data.title ? String(data.title) : path.basename(rel, ".md"),
    type: data.type ? String(data.type).trim() : null,
    owner: data.owner ? String(data.owner).trim() : null,
    docVersion: data.doc_version ? String(data.doc_version).trim() : null,
    declared: STATUSES.includes(data.status) ? data.status : "current",
    code: asList(data.code),
    links: asList(data.links),
    checked: data.checked ? String(data.checked) : null,
    supersededBy: data.superseded_by ? String(data.superseded_by) : null,
    summary: Array.isArray(data.summary) ? data.summary.join(", ") : data.summary ? String(data.summary) : null,
    terms: asList(data.terms),
    ...(sourceCode.length && { sourceCode, sourceChecked: data.source_checked ? String(data.source_checked) : null }),
  };
}

/** The docs (files under docsDir with front matter; generated files and docs/assets/ excluded): { path, title, declared, code, checked, supersededBy, summary, terms }. */
export function listDocs(root, cfg) {
  const generated = new Set(generatedPaths(cfg));
  const docs = [];
  for (const rel of walkMd(root, cfg.docsDir)) {
    if (generated.has(rel) || isAssetsPath(cfg, rel)) continue;
    let text = "";
    try {
      text = fs.readFileSync(path.join(root, rel), "utf8");
    } catch {
      continue;
    }
    const doc = docOf(rel, text);
    if (doc) docs.push(doc);
  }
  return docs;
}

/**
 * Like listDocs, for the docs of a commit (rev): read with `git show <rev>:<path>`; nothing is checked out. `rooted`: rev is
 * a docs branch commit, whose tree is rooted at docsDir (paths are still returned as `<docsDir>/…`).
 */
export function listDocsAt(root, cfg, rev, { rooted = false } = {}) {
  const generated = new Set(generatedPaths(cfg));
  const names = rooted
    ? git(root, ["-c", "core.quotePath=false", "ls-tree", "-r", "--name-only", rev]).out.split(/\r?\n/).filter((p) => p.endsWith(".md")).map((p) => `${cfg.docsDir}/${p}`)
    : git(root, ["ls-tree", "-r", "--name-only", rev, "--", `${cfg.docsDir}/`]).out.split(/\r?\n/).filter((p) => p.endsWith(".md"));
  const docs = [];
  for (const rel of names) {
    if (generated.has(rel) || isAssetsPath(cfg, rel)) continue;
    const shown = git(root, ["show", `${rev}:${rooted ? rel.slice(cfg.docsDir.length + 1) : rel}`]);
    const doc = shown.ok ? docOf(rel, shown.stdout) : null;
    if (doc) docs.push(doc);
  }
  return docs;
}

/**
 * Every doc with its state: "obsolete" (marked), "no code" (globs match nothing: obsolete candidate), "stale" (hash
 * differs from checked) or "current". Returns { docs, files, tracked }.
 */
export function computeStatus(root, cfg, { tracked = listTracked(root), docs = listDocs(root, cfg) } = {}) {
  const files = [...tracked.keys()];
  const need = new Set();
  const sources = new Map();
  for (const doc of docs) {
    doc.matched = isCodeBoundDoc(doc) ? files.filter(matcher(doc.code)) : [];
    for (const p of doc.matched) need.add(p);
    if (!doc.sourceCode || isCodeBoundDoc(doc) || doc.declared === "obsolete") continue;
    const matched = doc.sourceCode.some(globError) ? [] : files.filter(matcher(doc.sourceCode));
    sources.set(doc, matched);
    for (const p of matched) need.add(p);
  }
  const digests = fileDigests(root, [...need], tracked);
  for (const doc of docs) {
    doc.hash = isCodeBoundDoc(doc) ? codeHash(doc.matched, digests) : null;
    doc.state = docState(doc);
  }
  for (const [doc, matched] of sources) doc.sourceState = sourceState(doc, matched, digests);
  return { docs, files, tracked };
}

/** The warning-only state of a doc's source_code: "no match", "unchecked", "current" or "moved". */
function sourceState(doc, matched, digests) {
  if (!matched.length) return "no match";
  if (!doc.sourceChecked) return "unchecked";
  return codeHash(matched, digests) === doc.sourceChecked ? "current" : "moved";
}

/** A doc's state: non-code docs keep their declared status; code-bound docs are "obsolete", "no code", "current" or "stale". */
export function docState(doc) {
  if (doc.declared === "obsolete") return "obsolete";
  if (!isCodeBoundDoc(doc)) return doc.declared;
  if (!doc.matched.length) return "no code";
  return doc.hash === doc.checked ? "current" : "stale";
}

export class DocError extends Error {}

function readDoc(root, cfg, doc) {
  const rel = toPosix(path.relative(root, path.resolve(root, doc)));
  if (rel.startsWith("..") || !rel.startsWith(`${cfg.docsDir}/`) || !rel.endsWith(".md")) {
    throw new DocError(`${doc}: a doc is a .md file under ${cfg.docsDir}/`);
  }
  if (generatedPaths(cfg).includes(rel) || isAssetsPath(cfg, rel)) throw new DocError(`${rel} is generated, not a doc`);
  let text;
  try {
    text = fs.readFileSync(path.join(root, rel), "utf8");
  } catch {
    throw new DocError(`${rel} does not exist`);
  }
  return { rel, text, ...parse(text) };
}

/** The text with its `source_checked` front matter line set; every other byte is kept. */
function stampSource(text, hash) {
  const lines = text.split("\n");
  const close = lines.findIndex((l, i) => i > 0 && /^---[ \t]*\r?$/.test(l));
  const at = lines.findLastIndex((l, i) => i < close && /^source_checked\s*:/.test(l));
  const line = `source_checked: ${hash}${lines[0].endsWith("\r") ? "\r" : ""}`;
  lines.splice(at < 0 ? close : at, at < 0 ? 0 : 1, line);
  return lines.join("\n");
}

/** Confirm for a doc that is not code-bound: stamps `source_checked` only (status, code and checked stay). */
function confirmSource(root, rel, text, globs) {
  for (const g of globs) {
    const err = globError(g);
    if (err) throw new DocError(`${rel}: source_code ${err}`);
  }
  const tracked = listTracked(root);
  const matched = [...tracked.keys()].filter(matcher(globs));
  if (!matched.length) throw new DocError(`${rel}: the source_code globs match no tracked file`);
  const hash = codeHash(matched, fileDigests(root, matched, tracked));
  fs.writeFileSync(path.join(root, rel), stampSource(text, hash));
  return { path: rel, files: matched.length, hash, source: true };
}

/** Marks a doc current: checks its globs and writes `checked` = the hash of the code they match now. */
export function confirmDoc(root, cfg, doc) {
  const { rel, text, data, hasFrontMatter } = readDoc(root, cfg, doc);
  if (!hasFrontMatter) throw new DocError(`${rel} has no front matter (title, code)`);
  const code = asList(data.code);
  const source = asList(data.source_code);
  if (source.length && !isCodeBoundDoc({ type: data.type ? String(data.type).trim() : null, code })) return confirmSource(root, rel, text, source);
  if (!code.length) throw new DocError(`${rel}: front matter "code" lists no globs`);
  for (const g of code) {
    const err = globError(g);
    if (err) throw new DocError(`${rel}: ${err}`);
  }
  const tracked = listTracked(root);
  const matched = [...tracked.keys()].filter(matcher(code));
  if (!matched.length) throw new DocError(`${rel}: the code globs match no tracked file (obsolete? use: obsolete ${rel} --by <doc>)`);
  const hash = codeHash(matched, fileDigests(root, matched, tracked));
  const next = update(text, { title: data.title ?? path.basename(rel, ".md"), status: "current", code, checked: hash, superseded_by: null });
  fs.writeFileSync(path.join(root, rel), next);
  return { path: rel, files: matched.length, hash };
}

/** Marks a doc obsolete, superseded by another doc. */
export function obsoleteDoc(root, cfg, doc, by) {
  const { rel, text } = readDoc(root, cfg, doc);
  if (!by) throw new DocError("obsolete needs --by <doc>");
  const byRel = toPosix(path.relative(root, path.resolve(root, by)));
  if (!fs.existsSync(path.join(root, byRel))) throw new DocError(`${byRel} does not exist`);
  if (byRel === rel) throw new DocError("a doc cannot supersede itself");
  fs.writeFileSync(path.join(root, rel), update(text, { status: "obsolete", superseded_by: byRel }));
  return { path: rel, by: byRel };
}

/**
 * Units (Decision 5): { id, path, top, glob, files }. Default: each first-level subfolder of an asmdef folder plus the
 * asmdef folder's own top-level files; then the loose scripts (Unity's default assembly, see `looseUnits`); config
 * `units` (folder globs) overrides all of this; without asmdefs, src/ and scripts/ first-level folders hold the files
 * no loose unit has. `.meta` files are not counted. The array carries a non-enumerable `skippedFolders`: folders whose
 * names are not valid globs, so their scripts are in no unit.
 */
export function detectUnits(root, cfg, files) {
  const excluded = matcher(unitExcludes(root, cfg));
  const kept = files.filter((f) => !excluded(f));
  const content = kept.filter((f) => !f.endsWith(".meta"));
  const units = new Map();
  const taken = new Set();
  const skipped = [];
  const add = (id, unitPath, top, file) => {
    if (!units.has(id)) units.set(id, { id, path: unitPath, top, glob: top ? `${unitPath}/*` : `${unitPath}/**`, files: [] });
    units.get(id).files.push(file);
    taken.add(file);
  };
  if (Array.isArray(cfg.units) && cfg.units.length) {
    const isUnit = matcher(cfg.units.map((g) => g.replace(/\/+$/, "")));
    for (const f of content) {
      const segs = f.split("/");
      for (let i = 1; i < segs.length; i++) {
        const dir = segs.slice(0, i).join("/");
        if (isUnit(dir)) {
          add(dir, dir, false, f);
          break;
        }
      }
    }
  } else {
    const asmdirs = [...new Set(kept.filter((f) => f.endsWith(".asmdef")).map((f) => path.posix.dirname(f)))].sort((a, b) => b.length - a.length);
    if (asmdirs.length) {
      for (const f of content) {
        const dir = asmdirs.find((d) => d === "." || f.startsWith(`${d}/`));
        if (!dir) continue;
        const rel = dir === "." ? f : f.slice(dir.length + 1);
        if (rel.includes("/")) {
          const sub = dir === "." ? rel.split("/")[0] : `${dir}/${rel.split("/")[0]}`;
          add(sub, sub, false, f);
        } else add(`${dir} (top-level files)`, dir, true, f);
      }
      for (const [id, u] of units) if (u.top && u.files.every((f) => /\.(asmdef|asmref)$/.test(f))) units.delete(id);
    }
    skipped.push(...looseUnits(cfg, files, kept, content, excluded, add, taken));
    if (!asmdirs.length) {
      for (const f of content) {
        const m = /^(src|scripts)\/([^/]+)\/./.exec(f);
        // Files under an Assets folder are loose-unit territory: a fallback unit never claims them.
        if (m && !taken.has(f) && !assetsOf(f)) add(`${m[1]}/${m[2]}`, `${m[1]}/${m[2]}`, false, f);
      }
    }
  }
  const out = [...units.values()].sort((a, b) => a.id.localeCompare(b.id));
  Object.defineProperty(out, "skippedFolders", { value: skipped, enumerable: false });
  return out;
}

/** The `<prefix>/Assets` folder holding file f (the first path segment named Assets), or null. */
function assetsOf(f) {
  if (f.startsWith("Assets/")) return "Assets";
  const i = f.indexOf("/Assets/");
  return i < 0 ? null : f.slice(0, i + 7);
}

/**
 * Units of the loose scripts: tracked `.cs` files under an `Assets` folder that no asmdef folder holds (Unity's default
 * assembly). Per first-level folder of `Assets/` one unit `<dir>/**`; a folder with more than `unitMaxFiles` loose scripts
 * that has subfolders with loose scripts is split into its subfolders (recursively) plus a `<dir> (top-level files)` unit
 * (`<dir>/*`). A folder with an asmdef folder, an excluded folder or a folder whose name is no valid glob beneath it is
 * always split, so no unit glob matches a file of another unit or of an excluded folder. Counts come from prefix maps (one
 * pass over the files). Adds the units through `add`; returns the topmost folders whose names are not valid globs (sorted).
 */
function looseUnits(cfg, files, kept, content, excluded, add, taken) {
  const max = Number.isInteger(cfg.unitMaxFiles) && cfg.unitMaxFiles >= 1 ? cfg.unitMaxFiles : DEFAULT_UNIT_MAX_FILES;
  const asmDirs = new Set();
  for (const f of files) if (f.endsWith(".asmdef")) asmDirs.add(path.posix.dirname(f));
  // A folder is excluded when both probes match: folder globs ("**/Spine/**") match "<D>/" and "<D>/x/y", file patterns
  // ("**/*.png") and one-level globs ("Assets/X/*") do not, so those never make the folder a split point.
  const isExcludedFolder = (d) => excluded(`${d}/`) && excluded(`${d}/x/y`);
  // Per folder: asm = inside an asmdef folder; bad = the topmost asmdef / excluded / glob-invalid folder at or above it
  // below `Assets`, { dir, kind }.
  const state = new Map();
  const stateOf = (dir, assets) => {
    let s = state.get(dir);
    if (s) return s;
    const up = dir === "." ? null : stateOf(path.posix.dirname(dir), assets);
    let bad = up?.bad ?? null;
    if (!bad && dir.length > assets.length) {
      if (asmDirs.has(dir)) bad = { dir, kind: "asmdef" };
      else if (isExcludedFolder(dir)) bad = { dir, kind: "excluded" };
      else if (globError(`${dir}/**`)) bad = { dir, kind: "invalid" };
    }
    s = { asm: asmDirs.has(dir) || (up?.asm ?? false), bad };
    state.set(dir, s);
    return s;
  };
  // Folders with a bad folder beneath them (first-level folders and deeper).
  const hasBad = new Set();
  const marked = new Set();
  for (const f of files) {
    const assets = assetsOf(f);
    if (!assets) continue;
    const bad = stateOf(path.posix.dirname(f), assets).bad;
    if (!bad || marked.has(bad.dir)) continue;
    marked.add(bad.dir);
    for (let d = path.posix.dirname(bad.dir); d.length > assets.length && !hasBad.has(d); d = path.posix.dirname(d)) hasBad.add(d);
  }
  // Loose scripts: counts per folder below Assets, direct counts, folders with loose scripts per parent.
  const cnt = new Map();
  const direct = new Map();
  const kids = new Map();
  const roots = new Set();
  const skipped = new Set();
  const inc = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const f of kept) {
    if (!f.endsWith(".cs")) continue;
    const assets = assetsOf(f);
    if (!assets) continue;
    // A project root whose own path is no valid glob: record only the root, none of its subfolders.
    if (globError(`${assets}/**`)) {
      skipped.add(assets);
      continue;
    }
    const dir = path.posix.dirname(f);
    const s = stateOf(dir, assets);
    if (s.asm) continue;
    if (s.bad) {
      if (s.bad.kind === "invalid") skipped.add(s.bad.dir);
      continue;
    }
    roots.add(assets);
    inc(direct, dir);
    for (let d = dir; d.length > assets.length; d = path.posix.dirname(d)) {
      inc(cnt, d);
      const p = path.posix.dirname(d);
      if (!kids.has(p)) kids.set(p, new Set());
      kids.get(p).add(d);
    }
  }
  const byDir = new Map();
  const unit = (dir, top) => byDir.set(dir, { id: top ? `${dir} (top-level files)` : dir, path: dir, top });
  const emit = (dir) => {
    const ks = [...(kids.get(dir) ?? [])].sort();
    if ((cnt.get(dir) > max && ks.length) || hasBad.has(dir)) {
      for (const k of ks) emit(k);
      if (direct.has(dir)) unit(dir, true);
    } else unit(dir, false);
  };
  for (const assets of [...roots].sort()) {
    for (const k of [...(kids.get(assets) ?? [])].sort()) emit(k);
    if (direct.has(assets)) unit(assets, true);
  }
  if (!byDir.size) return [...skipped].sort();
  for (const f of content) {
    const assets = assetsOf(f);
    if (!assets || taken.has(f)) continue;
    const dir = path.posix.dirname(f);
    const s = stateOf(dir, assets);
    if (s.asm || s.bad) continue;
    for (let d = dir; ; d = path.posix.dirname(d)) {
      const u = byDir.get(d);
      if (u && (!u.top || d === dir)) {
        add(u.id, u.path, u.top, f);
        break;
      }
      if (d === assets) break;
    }
  }
  return [...skipped].sort();
}

/**
 * The units no doc (obsolete ones excluded) covers with its code globs. Scene docs (<docsDir>/scenes/) never cover a
 * unit; without cfg, a doc directly in a `scenes/` folder counts as a scene doc.
 */
export function uncoveredUnits(units, docs, cfg) {
  const isScene = (p) => (cfg?.docsDir ? p.startsWith(`${cfg.docsDir}/scenes/`) : /(^|\/)scenes\/[^/]+\.md$/.test(p));
  const covers = matcher(docs.filter((d) => d.declared !== "obsolete" && !isScene(d.path)).flatMap((d) => d.code));
  return units.filter((u) => !u.files.some(covers));
}

/** Map of file -> unit. */
export function unitIndex(units) {
  const map = new Map();
  for (const u of units) for (const f of u.files) map.set(f, u);
  return map;
}
