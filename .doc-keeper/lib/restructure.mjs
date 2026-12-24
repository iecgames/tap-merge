// `cli.mjs restructure [--dry-run]`: migrates a flat (2.x) or 2.7.0 docs/ layout to the numbered layout of 2.8.0:
// - 2.7.0 group folders `features/<id>/…` move to the numbered ones `features/<dir>/…` (overview -> 0-overview,
//   main-gameplay -> 1-main-gameplay, meta-game -> 2-meta, monet -> 3-monet, others -> 4-others), item folders included;
// - each flat `features/<slug>.md` linked from the latest Version Control file moves to its numbered group folder (from the
//   row's Group / Sub-group); a flat `features/overview.md` always goes to `features/0-overview/`; flat
//   `features/history/<slug>-vN.md` files follow their doc into `<its folder>/history/`;
// - the latest Version Control file becomes `features/0-overview/version-control.md` in the grouped format (one `### Group`
//   table per group, part cells `status · PIC · dd/mm/yyyy`); older ones move unchanged to
//   `features/0-overview/version-control-archive/` (tag them with `vc-tag`); `version-control/backlog.md` moves to
//   `features/0-overview/backlog.md`; the overview gets an empty `## Versions` section;
// - relative Markdown links (folder links included) and front matter `links:` follow the moves repo-wide, all computed
//   before any file moves; INDEX is regenerated. Nothing is committed. Running it twice changes nothing.
import fs from "node:fs";
import path from "node:path";
import { isGenerated, loadConfig } from "./config.mjs";
import { parse } from "./frontmatter.mjs";
import { revParse } from "./git.mjs";
import { rewriteContent } from "./links.mjs";
import { writeOverview } from "./overview.mjs";
import { cleanSlug, featureDirOf, findFeatureDoc, groupDir, groupDirName, loadSchema } from "./schema.mjs";
import { LEGACY_VC_DIR, convertVcText, isAbRow, listLegacyVcDocs, parseVcName, parseVcTable, vcFileOf } from "./vc.mjs";
import { versionsSection } from "./versions.mjs";

const toPosix = (p) => p.split(path.sep).join("/");

/** Every file under `dir` (repo-relative posix paths, `.git` skipped); `.md` only with `mdOnly`. */
function walk(root, dir, { mdOnly = true } = {}) {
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
      else if (e.isFile() && (!mdOnly || e.name.endsWith(".md"))) out.push(toPosix(path.relative(root, p)));
    }
  };
  visit(path.join(root, dir));
  return out.sort();
}

const exists = (root, rel) => fs.existsSync(path.join(root, rel));

/** The text with an empty `## Versions` section appended when it has none. */
function withVersionsSection(text) {
  if (/^## Versions\b/m.test(text)) return text;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  return `${text.replace(/\s+$/, "")}${eol}${eol}${versionsSection().join(eol)}${eol}`;
}

/**
 * Plans the restructure without writing anything.
 * Returns { moves: [{ from, to, kind }], writes: [{ from, to, content }], warnings, hints }.
 */
export function planRestructure(root, cfg = loadConfig(root)) {
  const schema = loadSchema(root, cfg);
  const featRoot = `${cfg.docsDir}/${featureDirOf(schema)}`;
  const warnings = [];
  const hints = [];
  const warned = new Set();
  const warn = (msg) => {
    if (!warned.has(msg)) warnings.push(msg);
    warned.add(msg);
  };
  const map = new Map();
  const moves = [];
  const claimed = new Set();
  const move = (from, to, kind) => {
    if (from === to) return false;
    if (exists(root, to) || claimed.has(to)) {
      warn(`${from}: ${to} already exists; left in place`);
      return false;
    }
    map.set(from, to);
    claimed.add(to);
    moves.push({ from, to, kind });
    return true;
  };

  const overviewDir = `${cfg.docsDir}/${groupDir(schema, "overview") ?? `${featureDirOf(schema)}/0-overview`}`;
  const overview = `${featRoot}/overview.md`;
  const overviewGroup = (schema.groups ?? []).find((g) => g.id === "overview");
  const folderMap = new Map();

  // 1. 2.7.0 group folders (features/<id>/…, sub-groups features/<…>/<subId>/…) -> numbered folders (features/<dir>/…)
  for (const g of schema.groups ?? []) {
    const renames = [];
    if (g.id !== groupDirName(g)) renames.push([`${featRoot}/${g.id}`, `${featRoot}/${groupDirName(g)}`]);
    for (const s of g.groups ?? []) {
      if (s.id === groupDirName(s)) continue;
      for (const top of new Set([g.id, groupDirName(g)])) renames.push([`${featRoot}/${top}/${s.id}`, `${featRoot}/${groupDirName(g)}/${groupDirName(s)}`]);
    }
    for (const [fromDir, toDir] of renames) {
      if (!exists(root, fromDir)) continue;
      folderMap.set(fromDir, toDir);
      for (const rel of walk(root, fromDir, { mdOnly: false })) {
        if (map.has(rel)) continue;
        move(rel, `${toDir}/${rel.slice(fromDir.length + 1)}`, rel.endsWith(".md") ? "group" : "asset");
      }
    }
  }

  // 2. Flat feature docs linked from the latest Version Control file -> their numbered group folder (the overview: step 3)
  const vcTarget = vcFileOf(cfg, schema);
  const legacyVc = listLegacyVcDocs(root, cfg);
  const latest = exists(root, vcTarget) ? vcTarget : legacyVc[0];
  if (latest) {
    const rows = parseVcTable(parse(fs.readFileSync(path.join(root, latest), "utf8")).body);
    for (const r of rows) {
      if (!r.docLink || /^[a-z][a-z0-9+.-]*:/i.test(r.docLink)) continue;
      let link = r.docLink;
      try {
        link = decodeURI(link);
      } catch {}
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(latest), link));
      if (isAbRow(r) || /a\/b/i.test(r.change) || target === overview) continue;
      if (path.posix.dirname(target) !== featRoot || !target.endsWith(".md") || !exists(root, target) || map.has(target)) continue;
      const gd = groupDir(schema, r.group, r.subGroup || "");
      if (!gd) {
        warn(`${target}: group "${r.group}${r.subGroup && !/^[-—]$/.test(r.subGroup) ? ` / ${r.subGroup}` : ""}" (${r.item}) is not in the schema; left in place`);
        continue;
      }
      move(target, `${cfg.docsDir}/${gd}/${path.posix.basename(target)}`, "feature");
    }
  }

  // 3. A flat overview (linked or not) -> the overview group folder; its Version Control rows get Group Overview
  if (exists(root, overview)) move(overview, `${overviewDir}/overview.md`, "feature");

  // 4. Flat history files follow the longest moved slug S whose name starts with `S-v`
  const owners = moves
    .filter((m) => m.kind === "feature")
    .map((m) => ({ slug: path.posix.basename(m.from, ".md"), dir: path.posix.dirname(m.to) }))
    .sort((a, b) => b.slug.length - a.slug.length);
  const historyDir = `${featRoot}/history`;
  let historyFiles = [];
  try {
    historyFiles = fs.readdirSync(path.join(root, historyDir), { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".md")).map((e) => e.name).sort();
  } catch {}
  for (const name of historyFiles) {
    const from = `${historyDir}/${name}`;
    const owner = owners.find((o) => name.startsWith(`${o.slug}-v`));
    if (!owner) {
      warn(`${from}: no moved feature doc owns it; left in place`);
      continue;
    }
    move(from, `${owner.dir}/history/${name}`, "history");
  }

  // 5. Version Control: the latest -> features/0-overview/version-control.md (grouped format); older ones -> the archive
  const vcText = new Map();
  const fixRowFor = (rel) => (row) => {
    if (!map.has(overview) || !row.docLink || /^[a-z][a-z0-9+.-]*:/i.test(row.docLink)) return;
    let link = row.docLink;
    try {
      link = decodeURI(link);
    } catch {}
    if (path.posix.normalize(path.posix.join(path.posix.dirname(rel), link)) !== overview) return;
    row.group = overviewGroup?.label ?? "Overview";
    row.subGroup = "";
  };
  if (latest) vcText.set(latest, convertVcText(fs.readFileSync(path.join(root, latest), "utf8"), schema, { fixRow: fixRowFor(latest) }));
  if (latest && latest !== vcTarget) move(latest, vcTarget, "version-control");
  const archived = [];
  for (const rel of legacyVc) {
    if (rel === latest) continue;
    let name = path.posix.basename(rel);
    if (!parseVcName(rel).build) {
      const build = String(parse(fs.readFileSync(path.join(root, rel), "utf8")).data?.build_version ?? "").trim();
      const slug = cleanSlug(build);
      if (build && !/^tbd$/i.test(build) && /^\d[0-9a-z._]*$/.test(slug)) name = `${slug}-${name}`;
      else warn(`${rel}: no build_version set; name kept`);
    }
    if (move(rel, `${overviewDir}/version-control-archive/${name}`, "version-control-archive")) archived.push(name.replace(/\.md$/, ""));
  }
  if (archived.length) {
    hints.push(
      `older Version Control files moved to ${overviewDir}/version-control-archive/ (${archived.join(", ")}): tag each released one with vc-tag <build> --at <dd/mm/yyyy> (or <commit>) --push, so vc-diff can compare them`,
    );
  }
  const legacyBacklog = `${cfg.docsDir}/${LEGACY_VC_DIR}/backlog.md`;
  if (exists(root, legacyBacklog)) move(legacyBacklog, `${overviewDir}/backlog.md`, "backlog");
  if (exists(root, `${cfg.docsDir}/${LEGACY_VC_DIR}`)) folderMap.set(`${cfg.docsDir}/${LEGACY_VC_DIR}`, overviewDir);

  // 6. The overview gets a `## Versions` section
  const overviewFound = findFeatureDoc(root, cfg, "overview");
  const overviewSrc = overviewFound.ok ? overviewFound.rel : null;

  // 7. Every doc's new text (links follow the map; folder links follow the renamed folders), computed before anything moves
  const linkMap = new Map([...folderMap, ...map]);
  const writes = [];
  for (const rel of walk(root, cfg.docsDir)) {
    if (isGenerated(cfg, rel)) continue;
    const original = fs.readFileSync(path.join(root, rel), "utf8");
    const to = map.get(rel) ?? rel;
    let content = rewriteContent(root, { from: rel, to, content: vcText.get(rel) ?? original }, linkMap, { dirLinks: true });
    if (rel === overviewSrc) content = withVersionsSection(content);
    if (to !== rel || content !== original) writes.push({ from: rel, to, content });
  }
  return { moves, writes, warnings, hints };
}

/** Removes `dir` and its parents up to (not including) `stop` while they are empty. */
function pruneEmpty(dir, stop) {
  let d = dir;
  while (d.length > stop.length && d.startsWith(stop)) {
    try {
      if (fs.readdirSync(d).length) return;
      fs.rmdirSync(d);
    } catch {
      return;
    }
    d = path.dirname(d);
  }
}

/** Runs the restructure (or only plans it with `dryRun`). Returns { ok, dryRun, moves, writes, warnings, hints, message }. */
export function restructureDocs(root, cfg = loadConfig(root), { dryRun = false } = {}) {
  const plan = planRestructure(root, cfg);
  const assets = plan.moves.filter((m) => m.kind === "asset");
  const changed = plan.writes.length + assets.length;
  if (dryRun) {
    return { ok: true, dryRun: true, ...plan, message: changed ? `dry-run: would move ${plan.moves.length} file(s) and rewrite ${plan.writes.length} file(s)` : "dry-run: nothing to restructure" };
  }
  if (!changed) return { ok: true, dryRun: false, ...plan, message: "nothing to restructure (already in the numbered layout)" };

  for (const w of plan.writes) {
    const abs = path.join(root, w.to);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, w.content);
  }
  for (const w of plan.writes) if (w.from !== w.to) fs.rmSync(path.join(root, w.from), { force: true });
  for (const m of assets) {
    fs.mkdirSync(path.dirname(path.join(root, m.to)), { recursive: true });
    fs.renameSync(path.join(root, m.from), path.join(root, m.to));
  }
  // Drop folders the moves emptied (e.g. features/history/, features/main-gameplay/, version-control/)
  const stop = path.join(root, cfg.docsDir);
  for (const dir of new Set(plan.moves.map((m) => path.dirname(path.join(root, m.from))))) pruneEmpty(dir, stop);
  writeOverview(root, cfg, revParse(root, "HEAD") ?? "");
  return {
    ok: true,
    dryRun: false,
    ...plan,
    message: `moved ${plan.moves.length} file(s), rewrote ${plan.writes.length} file(s) and regenerated INDEX; nothing committed: review with git status / git diff in ${cfg.docsDir}/, then commit`,
  };
}
