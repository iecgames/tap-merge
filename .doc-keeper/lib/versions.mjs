// Released versions of the docs: git tags `docs/<build>-<docVer>` on the docs branch commit, listed in the `## Versions`
// table of the overview (`| Build | Doc Ver | Tag | Date | Compare |`, newest first).
// - `vc-new <vN> --build <x.y.z> [--ab ...] [--no-tag] [--push]` (startVersion): tags the current version first, then
//   rolls `version-control.md` forward (vc.mjs createVersionControl).
// - `vc-tag <build> [<commit> | --at <date>] [--push]`: tags a past version; `release-tag` adds a Versions row too.
// - `vc-diff <from> [<to>]` / `doc-diff <slug> <from> [<to>]`: compare two tags (or a tag and the working tree).
// Git paths and refs go through docsGitPath / docsRef (the docs branch tree is rooted at docsDir).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "./config.mjs";
import { parse } from "./frontmatter.mjs";
import { cleanEnv, git, revParse } from "./git.mjs";
import { originRepo } from "./job.mjs";
import { findFeatureDoc, groupDirOnDisk, loadSchema } from "./schema.mjs";
import { LEGACY_VC_DIR, PART_LABEL, VC_PARTS, checkVcNew, cmpBuild, createVersionControl, listVcDocs, normDate, parseVcTable, sortVcNames, toDmy, vcFileOf, vcVersionOf, verNum } from "./vc.mjs";
import { docsGitPath, docsRef, docsTipSha, docsWorktreePath, isDocsDirty, isDocsWorktreeAttached, tagDocsRelease } from "./worktree.mjs";

const genv = () => ({ env: cleanEnv() });
const today = () => new Date().toISOString().slice(0, 10);
const BUILD_RE = /^\d[0-9a-z._]*$/i;

// ---------- Tags ----------

/** `{ build, docVer }` of a version tag `docs/<build>-<docVer>`, else null. */
export function parseDocsTag(tag) {
  const m = /^docs\/(\d[0-9a-z._]*)-(v[0-9a-z._-]+)$/i.exec(String(tag ?? "").trim());
  return m ? { build: m[1], docVer: m[2] } : null;
}

/** Every `docs/*` tag of the repo. */
export function listDocsTags(root) {
  return git(root, ["tag", "-l", "docs/*"], genv()).out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

export const tagExists = (root, tag) => git(root, ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`], genv()).ok;

/** The version tags of one build, highest doc version first. */
export function buildTags(tags, build) {
  return tags
    .filter((t) => parseDocsTag(t)?.build.toLowerCase() === String(build).toLowerCase())
    .sort((a, b) => verNum(parseDocsTag(b).docVer) - verNum(parseDocsTag(a).docVer));
}

/**
 * Resolves a version argument to a tag: a full tag name, `docs/<arg>` (e.g. `1.0.0-v10`, `v10`), or a build (its
 * `docs/<build>-*` tag with the highest doc version). { ok, tag } or { ok: false, error } listing the candidates.
 */
export function resolveVersionRef(root, arg) {
  const a = String(arg ?? "").trim();
  const tags = listDocsTags(root);
  if (!a) return { ok: false, error: "a build or tag is required" };
  if (tags.includes(a)) return { ok: true, tag: a };
  if (tags.includes(`docs/${a}`)) return { ok: true, tag: `docs/${a}` };
  const m = buildTags(tags, a.replace(/^docs\//, ""));
  if (m.length) return { ok: true, tag: m[0] };
  return { ok: false, error: `no docs tag for "${a}" (tags: ${tags.length ? tags.join(", ") : "none yet; vc-new --push or vc-tag create them"})` };
}

/** Text of `p` (a path in the docs git tree) at `ref`, or null. */
function showAt(root, ref, p) {
  const r = git(root, ["show", `${ref}:${p}`], genv());
  return r.ok ? r.stdout : null;
}

/** The Version Control file at a ref: the new path, else the newest legacy `version-control/*.md`. { file, text, rows, build, docVer } or null. */
export function readVcAt(root, cfg, ref, { build = null } = {}) {
  const schema = loadSchema(root, cfg);
  const vcFile = vcFileOf(cfg, schema);
  const text = showAt(root, ref, docsGitPath(cfg, vcFile));
  const legacyDir = docsGitPath(cfg, `${cfg.docsDir}/${LEGACY_VC_DIR}`);
  const legacy = () => {
    const names = git(root, ["ls-tree", "--name-only", ref, "--", `${legacyDir}/`], genv())
      .out.split(/\r?\n/)
      .filter((f) => f.endsWith(".md") && path.posix.basename(f).toLowerCase() !== "backlog.md");
    const sorted = sortVcNames(names);
    const pick = build ? sorted.find((f) => vcVersionOf(showAt(root, ref, f) ?? "").build === build) : sorted[0];
    return pick ? { gitPath: pick, text: showAt(root, ref, pick) } : null;
  };
  let hit = text !== null ? { gitPath: docsGitPath(cfg, vcFile), text } : null;
  if (!hit || (build && vcVersionOf(hit.text).build !== build)) hit = legacy() ?? hit;
  if (!hit?.text) return null;
  const file = cfg.docsBranch ? `${cfg.docsDir}/${hit.gitPath}` : hit.gitPath;
  return { file, text: hit.text, rows: parseVcTable(parse(hit.text).body), ...vcVersionOf(hit.text) };
}

/** The Version Control file of the working tree as readVcAt returns it (null when there is none). */
function readVcWorking(root, cfg) {
  const file = listVcDocs(root, cfg)[0];
  if (!file) return null;
  const text = fs.readFileSync(path.join(root, file), "utf8");
  return { file, text, rows: parseVcTable(parse(text).body), ...vcVersionOf(text) };
}

// ---------- Build history (docs commits that changed build_version) ----------

/**
 * Builds of the Version Control file over time, oldest first: [{ build, firstSha, lastSha, lastDate }] where lastSha is
 * the last docs commit at that build (null for the current one: use the docs tip). One `git log -G` over the VC paths.
 */
export function buildHistory(root, cfg = loadConfig(root)) {
  const schema = loadSchema(root, cfg);
  const paths = [docsGitPath(cfg, vcFileOf(cfg, schema)), docsGitPath(cfg, `${cfg.docsDir}/${LEGACY_VC_DIR}`)];
  const r = git(root, ["log", docsRef(root, cfg), "-G^build_version:", "-p", "--format=DKCOMMIT%x09%H%x09%P%x09%cs", "--", ...paths], genv());
  if (!r.ok) return [];
  const commits = [];
  for (const line of r.stdout.split(/\r?\n/)) {
    if (line.startsWith("DKCOMMIT\t")) {
      const [, sha, parents, date] = line.split("\t");
      commits.push({ sha, parent: String(parents ?? "").split(" ")[0] || null, date, added: [] });
      continue;
    }
    const m = /^\+build_version:\s*["']?([^"'\s]+)/.exec(line);
    if (m && commits.length && !/^tbd$/i.test(m[1])) commits.at(-1).added.push(m[1]);
  }
  const segs = [];
  for (const c of commits.reverse()) {
    if (!c.added.length) continue;
    const build = c.added.sort((a, b) => cmpBuild(b, a))[0];
    const cur = segs.at(-1);
    if (cur && cur.build === build) continue;
    if (cur) cur.lastSha = c.parent;
    segs.push({ build, firstSha: c.sha, firstDate: c.date, lastSha: null });
  }
  return segs;
}

/** The last docs commit whose Version Control build was `build` (the docs tip for the current build), or null. */
export function lastCommitOfBuild(root, cfg, build, history = buildHistory(root, cfg)) {
  const seg = [...history].reverse().find((s) => s.build === build);
  if (!seg) return null;
  return seg.lastSha ?? docsTipSha(root, cfg);
}

// ---------- Versions table (overview) ----------

const VERSIONS_HEADER = ["| Build | Doc Ver | Tag | Date | Compare |", "| --- | --- | --- | --- | --- |"];
export const versionsSection = () => ["## Versions", "", "Released versions: git tags `docs/<build>-<docVer>`, newest first. Compare with `vc-diff <from> [<to>]`.", "", ...VERSIONS_HEADER];

/** The overview doc (`features/0-overview/overview.md`, or wherever the `overview` feature doc is). */
export function overviewRel(root, cfg = loadConfig(root)) {
  const found = findFeatureDoc(root, cfg, "overview");
  if (found.ok) return found.rel;
  const schema = loadSchema(root, cfg);
  return `${cfg.docsDir}/${groupDirOnDisk(root, cfg, schema, "overview") ?? "features/0-overview"}/overview.md`;
}

const plainCell = (s) => String(s ?? "").replace(/`/g, "").trim();

/**
 * Adds a version to the `## Versions` table of the overview (section created when missing; a tag already listed is
 * kept). Rows are newest first and their Compare cells point at the next older version (GitHub compare link when
 * origin is on GitHub, else a `vc-diff` command). Returns { ok, added, file, message }.
 */
export function addVersionRow(root, cfg, { build, docVer, tag, date = today() }) {
  const rel = overviewRel(root, cfg);
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return { ok: false, added: false, file: rel, message: `${rel} not found: Versions row for ${tag} not added` };
  const text = fs.readFileSync(abs, "utf8");
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  let lines = text.split(/\r?\n/);
  let h = lines.findIndex((l) => /^## Versions\b/.test(l));
  if (h < 0) {
    while (lines.length && !lines.at(-1).trim()) lines.pop();
    lines.push("", ...versionsSection(), "");
    h = lines.findIndex((l) => /^## Versions\b/.test(l));
  }
  let headerLine = -1;
  for (let i = h + 1; i < lines.length && !/^#{1,2}\s/.test(lines[i]); i++) {
    if (/^\|\s*Build\s*\|/i.test(lines[i].trim())) {
      headerLine = i;
      break;
    }
  }
  if (headerLine < 0) {
    let at = h + 1;
    while (at < lines.length && !/^#{1,2}\s/.test(lines[at])) at++;
    while (at > h + 1 && !lines[at - 1].trim()) at--;
    lines.splice(at, 0, "", ...VERSIONS_HEADER);
    headerLine = at + 1;
  }
  let end = headerLine + 2;
  while (end < lines.length && lines[end].trim().startsWith("|")) end++;
  const rows = lines.slice(headerLine + 2, end).map((l) => {
    const c = l.trim().slice(1, -1).split("|").map((x) => x.trim());
    return { build: plainCell(c[0]), docVer: plainCell(c[1]), tag: plainCell(c[2]), date: c[3] ?? "—" };
  });
  if (rows.some((r) => r.tag === tag)) return { ok: true, added: false, file: rel, message: `${rel} already lists ${tag}` };
  rows.push({ build, docVer, tag, date: toDmy(normDate(date) ?? date) });
  rows.sort((a, b) => cmpBuild(b.build, a.build) || verNum(b.docVer) - verNum(a.docVer));
  const repo = originRepo(root);
  const short = (t) => t.replace(/^docs\//, "");
  const out = rows.map((r, i) => {
    const prev = rows[i + 1];
    let cmp = "—";
    if (prev && repo) cmp = `[${prev.build} → ${r.build}](https://github.com/${repo}/compare/${prev.tag}...${r.tag})`;
    else if (prev) cmp = prev.build !== r.build ? `\`vc-diff ${prev.build} ${r.build}\`` : `\`vc-diff ${short(prev.tag)} ${short(r.tag)}\``;
    return `| ${r.build} | ${r.docVer} | \`${r.tag}\` | ${r.date || "—"} | ${cmp} |`;
  });
  lines = [...lines.slice(0, headerLine + 2), ...out, ...lines.slice(end)];
  fs.writeFileSync(abs, lines.join(eol));
  return { ok: true, added: true, file: rel, message: `added ${tag} to the Versions table of ${rel}` };
}

// ---------- vc-new / vc-tag / release-tag ----------

/**
 * `vc-new <vN> --build <x.y.z> [--ab ...] [--no-tag] [--push]`. Before changing anything: when the current Version
 * Control build is set and `docs/<build>-<docVer>` does not exist, tags the docs branch commit (refused while the attached
 * docs worktree has uncommitted changes, unless `noTag`), pushes the tag with `push`, and adds the overview Versions row.
 * Then rolls the Version Control forward (createVersionControl). Returns { ok, file, tag, messages, hint, message }.
 */
export function startVersion(root, cfg = loadConfig(root), rawVersion, { buildVersion = null, ab = [], noTag = false, push = false, date = today() } = {}) {
  const c = checkVcNew(root, cfg, rawVersion, { buildVersion, ab });
  if (!c.ok) return { ok: false, message: c.message, messages: [] };
  const messages = [];
  let tagged = null;
  const cur = c.current;
  if (cur?.build && cur.docVer && !noTag) {
    const name = `${cur.build}-${cur.docVer}`;
    const tag = `docs/${name}`;
    if (tagExists(root, tag)) {
      // A rerun after a failed push or a missing row: finish both (the row is kept when already listed; push is idempotent).
      messages.push(`${tag} already exists (not tagged again)`);
      messages.push(addVersionRow(root, cfg, { build: cur.build, docVer: cur.docVer, tag, date }).message);
      if (push) {
        const p = git(root, ["push", "origin", `refs/tags/${tag}`]);
        messages.push(p.ok ? `pushed ${tag}` : `push of ${tag} failed: ${(p.err || p.out || "").split(/\r?\n/)[0]}`);
      }
    } else {
      if (cfg.docsBranch && isDocsWorktreeAttached(root, cfg) && isDocsDirty(root, cfg)) {
        return {
          ok: false,
          messages,
          message: `${cfg.docsDir}/ has uncommitted changes, so ${tag} would miss them: commit them first (sync --commit "<message>"), or pass --no-tag to start ${c.build} / ${c.ver} without tagging`,
        };
      }
      const t = tagDocsRelease(root, cfg, name, { push, message: `Docs for build ${cur.build}, doc ${cur.docVer}` });
      if (!t.ok) return { ok: false, messages, message: `could not tag ${tag}: ${t.message} (pass --no-tag to start without tagging)` };
      tagged = t;
      messages.push(t.message);
      messages.push(addVersionRow(root, cfg, { build: cur.build, docVer: cur.docVer, tag, date }).message);
    }
  }
  const r = createVersionControl(root, cfg, rawVersion, { buildVersion, ab, date });
  if (!r.ok) return { ok: false, messages, message: r.message };
  messages.push(r.message);
  return { ok: true, file: r.file, mode: r.mode, tag: tagged?.tag ?? null, pushed: tagged?.pushed ?? false, messages, hint: r.hint ?? null, message: messages.join("; ") };
}

/** The doc version of `build` at a docs commit (Version Control front matter or legacy file name), or null. */
function docVerAt(root, cfg, sha, build) {
  const vc = readVcAt(root, cfg, sha, { build });
  if (!vc) return { docVer: null, warning: null };
  if (vc.build && vc.build !== build) return { docVer: vc.docVer, warning: `the Version Control at ${sha.slice(0, 7)} is build ${vc.build}, not ${build}; used its doc version ${vc.docVer}` };
  return { docVer: vc.docVer, warning: null };
}

/**
 * `vc-tag <build> [<commit> | --at <date>] [--push]`: tags a past version `docs/<build>-<docVer>` (doc version read from
 * the Version Control file at that commit) and adds its Versions row. `at` (dd/mm/yyyy or yyyy-mm-dd): the last docs
 * commit on or before that day; neither: the last docs commit whose build was `build` (else the docs tip).
 */
export function vcTag(root, cfg = loadConfig(root), rawBuild, { commit = null, at = null, push = false } = {}) {
  const usage = "usage: vc-tag <build> [<commit> | --at <dd/mm/yyyy>] [--push]";
  const build = String(rawBuild ?? "").trim();
  if (!BUILD_RE.test(build)) return { ok: false, message: usage };
  const ref = docsRef(root, cfg);
  let sha = null;
  if (at) {
    const iso = normDate(at);
    if (!iso) return { ok: false, message: `invalid --at date "${at}" (expected dd/mm/yyyy or yyyy-mm-dd)` };
    sha = git(root, ["log", "-1", "--format=%H", `--before=${iso}T23:59:59`, ref], genv()).out || null;
    if (!sha) return { ok: false, message: `no docs commit on or before ${toDmy(iso)} (${ref})` };
  } else if (commit) {
    sha = revParse(root, commit, genv());
    if (!sha) return { ok: false, message: `unknown commit "${commit}"` };
  } else {
    sha = lastCommitOfBuild(root, cfg, build) ?? docsTipSha(root, cfg);
    if (!sha) return { ok: false, message: "the docs branch has no commits yet" };
  }
  const { docVer, warning } = docVerAt(root, cfg, sha, build);
  if (!docVer) return { ok: false, message: `no Version Control file (doc_version) at ${sha.slice(0, 7)}` };
  const name = `${build}-${docVer}`;
  const tag = `docs/${name}`;
  if (tagExists(root, tag)) return { ok: false, message: `${tag} already exists` };
  const t = tagDocsRelease(root, cfg, name, { sha, push, message: `Docs for build ${build}, doc ${docVer}` });
  if (!t.ok) return { ok: false, message: t.message };
  const date = git(root, ["log", "-1", "--format=%cs", sha], genv()).out || today();
  const v = addVersionRow(root, cfg, { build, docVer, tag, date });
  return { ok: true, tag, sha, pushed: t.pushed, warnings: warning ? [warning] : [], message: `${t.message}; ${v.message}` };
}

/** `release-tag <version> [--push]`: tags `docs/<version>` as before; a `<build>-<vN>` version also gets a Versions row. */
export function releaseTag(root, cfg = loadConfig(root), version, { push = false } = {}) {
  const r = tagDocsRelease(root, cfg, version, { push });
  if (!r.ok) return r;
  const v = parseDocsTag(r.tag);
  if (!v) return r;
  const row = addVersionRow(root, cfg, { build: v.build, docVer: v.docVer, tag: r.tag });
  return { ...r, message: `${r.message}; ${row.message}` };
}

// ---------- vc-diff / doc-diff ----------

const FIELDS = [
  ["change", "Change"],
  ["docVer", "Doc Ver"],
  ...VC_PARTS.flatMap((p) => [
    [p, PART_LABEL[p]],
    [`${p}Pic`, `${PART_LABEL[p]} PIC`],
    [`${p}Deadline`, `${PART_LABEL[p]} deadline`],
  ]),
];
const norm = (v) => toDmy(String(v ?? "").replace(/`/g, "").trim().replace(/^[-—]$/, ""));

/** Per item: added / removed / changed (Change, Doc Ver, part status, PIC, deadline) between two row lists. */
export function diffVcRows(fromRows, toRows) {
  const key = (r) => `${norm(r.item).toLowerCase()}|${/^ab test$/i.test(norm(r.group)) ? norm(r.subGroup).toLowerCase() : ""}`;
  const a = new Map(fromRows.map((r) => [key(r), r]));
  const b = new Map(toRows.map((r) => [key(r), r]));
  const out = [];
  for (const [k, r] of b) {
    const o = a.get(k);
    if (!o) {
      out.push({ item: r.item, group: r.group, subGroup: r.subGroup, kind: "added", changes: [] });
      continue;
    }
    const changes = FIELDS.filter(([f]) => norm(o[f]) !== norm(r[f])).map(([f, label]) => ({ field: f, label, from: norm(o[f]), to: norm(r[f]) }));
    if (changes.length) out.push({ item: r.item, group: r.group, subGroup: r.subGroup, kind: "changed", changes });
  }
  for (const [k, r] of a) if (!b.has(k)) out.push({ item: r.item, group: r.group, subGroup: r.subGroup, kind: "removed", changes: [] });
  return out;
}

/** `git diff --name-status` of the docs between a tag and another tag or the working tree: [{ status, path }]. */
function changedDocs(root, cfg, fromTag, toTag) {
  const attached = cfg.docsBranch && isDocsWorktreeAttached(root, cfg);
  let cwd = root;
  let args;
  if (toTag) args = [fromTag, toTag, "--", docsGitPath(cfg, cfg.docsDir)];
  else if (!cfg.docsBranch) args = [fromTag, "--", cfg.docsDir];
  else if (attached) {
    cwd = docsWorktreePath(root, cfg);
    args = [fromTag, "--", "."];
  } else args = [fromTag, docsRef(root, cfg)];
  const r = git(cwd, ["diff", "--name-status", "--no-renames", ...args], genv());
  if (!r.ok) return [];
  return r.out
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [status, p] = l.split("\t");
      return { status, path: cfg.docsBranch ? `${cfg.docsDir}/${p}` : p };
    });
}

/**
 * `vc-diff <fromBuild> [<toBuild>]`: the Version Control items and the docs changed between two versions (`to` = the
 * working tree when omitted). Returns { ok, from, to, items, docs } or { ok: false, error }.
 */
export function vcDiff(root, cfg = loadConfig(root), fromArg, toArg = null) {
  const from = resolveVersionRef(root, fromArg);
  if (!from.ok) return from;
  let to = null;
  if (toArg) {
    to = resolveVersionRef(root, toArg);
    if (!to.ok) return to;
  }
  const a = readVcAt(root, cfg, from.tag);
  if (!a) return { ok: false, error: `no Version Control file in ${from.tag}` };
  const b = to ? readVcAt(root, cfg, to.tag) : readVcWorking(root, cfg);
  const side = (ref, vc) => ({ ref, file: vc?.file ?? null, build: vc?.build ?? null, docVer: vc?.docVer ?? null });
  return {
    ok: true,
    from: side(from.tag, a),
    to: side(to?.tag ?? "working tree", b),
    items: diffVcRows(a.rows, b?.rows ?? []),
    docs: changedDocs(root, cfg, from.tag, to?.tag ?? null),
  };
}

/** A doc found by slug at a ref (any path in the tree; history/ and ab/ copies only when nothing else matches). */
function findDocAt(root, cfg, ref, slug) {
  const names = git(root, ["ls-tree", "-r", "--name-only", ref], genv()).out.split(/\r?\n/).filter((f) => path.posix.basename(f).toLowerCase() === `${slug}.md`);
  const inDocs = cfg.docsBranch ? names : names.filter((f) => f.startsWith(`${cfg.docsDir}/`));
  const pick = inDocs.find((f) => !/(^|\/)(history|ab)\//.test(f)) ?? inDocs[0];
  if (!pick) return null;
  return { path: cfg.docsBranch ? `${cfg.docsDir}/${pick}` : pick, text: showAt(root, ref, pick) ?? "" };
}

/** A doc found by slug in the working tree (feature docs first, then any doc under docsDir). */
function findDocWorking(root, cfg, slug) {
  const f = findFeatureDoc(root, cfg, slug);
  if (f.ok) return { path: f.rel, text: fs.readFileSync(f.abs, "utf8") };
  const hit = [];
  const visit = (rel) => {
    let entries = [];
    try {
      entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === ".git") continue;
      if (e.isDirectory()) visit(`${rel}/${e.name}`);
      else if (e.name.toLowerCase() === `${slug}.md`) hit.push(`${rel}/${e.name}`);
    }
  };
  visit(cfg.docsDir);
  const pick = hit.find((p) => !/\/(history|ab)\//.test(p)) ?? hit[0];
  return pick ? { path: pick, text: fs.readFileSync(path.join(root, pick), "utf8") } : null;
}

/**
 * `doc-diff <slug> <fromBuild> [<toBuild>]`: a unified diff of one doc between two versions (`to` = the working tree).
 * Returns { ok, from, to, diff } (diff "" when equal) or { ok: false, error }.
 */
export function docDiff(root, cfg = loadConfig(root), rawSlug, fromArg, toArg = null) {
  const slug = String(rawSlug ?? "").trim().toLowerCase().replace(/\.md$/, "");
  if (!slug || !fromArg) return { ok: false, error: "usage: doc-diff <slug> <fromBuild> [<toBuild>]" };
  const from = resolveVersionRef(root, fromArg);
  if (!from.ok) return from;
  let to = null;
  if (toArg) {
    to = resolveVersionRef(root, toArg);
    if (!to.ok) return to;
  }
  const a = findDocAt(root, cfg, from.tag, slug);
  const b = to ? findDocAt(root, cfg, to.tag, slug) : findDocWorking(root, cfg, slug);
  if (!a && !b) return { ok: false, error: `no doc "${slug}" in ${from.tag} or ${to?.tag ?? "the working tree"}` };
  const toLabel = to?.tag ?? "working tree";
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dk-doc-diff-"));
  try {
    fs.mkdirSync(path.join(tmp, "a"));
    fs.mkdirSync(path.join(tmp, "b"));
    fs.writeFileSync(path.join(tmp, "a", `${slug}.md`), a?.text ?? "");
    fs.writeFileSync(path.join(tmp, "b", `${slug}.md`), b?.text ?? "");
    const r = git(tmp, ["diff", "--no-index", "--no-color", "--", `a/${slug}.md`, `b/${slug}.md`], genv());
    if (r.status > 1) return { ok: false, error: r.err || "git diff failed" };
    let inHeader = true;
    const diff = String(r.stdout)
      .split(/\r?\n/)
      .map((l) => {
        if (l.startsWith("@@")) inHeader = false;
        if (!inHeader) return l;
        if (l.startsWith("diff --git ")) return `diff ${from.tag}:${a?.path ?? "(none)"} ${toLabel}:${b?.path ?? "(none)"}`;
        if (l.startsWith("--- ")) return `--- ${from.tag}:${a?.path ?? "/dev/null"}`;
        if (l.startsWith("+++ ")) return `+++ ${toLabel}:${b?.path ?? "/dev/null"}`;
        return l;
      })
      .join("\n");
    return { ok: true, from: { ref: from.tag, path: a?.path ?? null }, to: { ref: toLabel, path: b?.path ?? null }, diff: diff.trim() ? diff : "" };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
