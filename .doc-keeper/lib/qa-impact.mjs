// Pure-Git QA impact & run-sheet generator (`cli.mjs qa-impact`, `cli.mjs qa-run`):
// - Reads shared QA checklists & tripwires directly from `cfg.qa.sharedRepo` (default: https://github.com/iecgames/qa-checklists.git),
//   cached locally in `~/.doc-keeper/qa-checklists/` (zero syncing into game repos).
// - Merges shared cases + game-specific `docs/qa/cases/*.md` (`type: qa` with `code:` globs).
// - Evaluates tripwires (global invalidation), ignore globs, shared areas, and platform filtering.
// - Generates per-release Markdown QA run checklists at `docs/qa/runs/<version>.md` (on the `docs` branch).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isGenerated, loadConfig } from "./config.mjs";
import { parse } from "./frontmatter.mjs";
import { cleanEnv, git, revParse } from "./git.mjs";
import { matcher } from "./glob.mjs";
import { cleanSlug } from "./schema.mjs";
import { readyFeatures } from "./vc-feature.mjs";

const toPosix = (p) => p.split(path.sep).join("/");
const asList = (v) => (Array.isArray(v) ? v : typeof v === "string" && v ? [v] : []).map(String);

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

const META_PREFIXES = [".doc-keeper/", ".claude/", ".codex/", ".agents/", ".pi/", ".github/", ".githooks/"];
const META_FILES = new Set(["doc-keeper.json", ".gitignore", ".graphifyignore", "AGENTS.md", "CLAUDE.md", "README.md", "CHANGELOG.md"]);
const isMetaPath = (cfg, p) => p.startsWith(`${cfg.docsDir}/`) || META_PREFIXES.some((pre) => p.startsWith(pre)) || META_FILES.has(p);

/** Matches a path against a list of globs that may include `!negation` exclusions. */
export function matchWithNegations(globs, file) {
  const pos = [];
  const neg = [];
  for (const g of globs ?? []) {
    if (typeof g !== "string" || !g.trim()) continue;
    if (g.startsWith("!")) neg.push(g.slice(1));
    else pos.push(g);
  }
  if (!pos.length) return false;
  let hit = false;
  try {
    hit = matcher(pos)(file);
  } catch {
    return false;
  }
  if (!hit || !neg.length) return hit;
  try {
    return !matcher(neg)(file);
  } catch {
    return hit;
  }
}

/**
 * Resolves the local folder of the shared QA checklists repo (`cfg.qa.sharedRepo`).
 * - Local folder path: used directly.
 * - Git URL: cached in `~/.doc-keeper/qa-checklists` (or `cfg.qa.cacheDir`) via shallow clone / ff-only pull.
 * Returns { dir, synced, warning? } (never throws when offline if cache exists).
 */
export function resolveSharedQaDir(cfg, { refresh = true } = {}) {
  const repo = cfg?.qa?.sharedRepo;
  if (!repo) return { dir: null, synced: false };
  if (fs.existsSync(repo) && fs.statSync(repo).isDirectory()) {
    return { dir: path.resolve(repo), synced: true };
  }
  const cacheDir = cfg.qa.cacheDir || path.join(os.homedir(), ".doc-keeper", "qa-checklists");
  const env = cleanEnv({ DOC_KEEPER_BACKGROUND: "1" });
  if (!fs.existsSync(path.join(cacheDir, ".git"))) {
    fs.mkdirSync(path.dirname(cacheDir), { recursive: true });
    const cl = git(path.dirname(cacheDir), ["clone", "--depth", "1", "--quiet", repo, cacheDir], { env });
    if (!cl.ok) return { dir: null, synced: false, warning: `could not clone shared QA repo (${repo}): ${cl.err || "offline"}` };
    return { dir: cacheDir, synced: true };
  }
  if (refresh) {
    const p = git(cacheDir, ["pull", "--ff-only", "--quiet"], { env });
    if (!p.ok) return { dir: cacheDir, synced: false, warning: `using cached shared QA checklists (pull failed)` };
  }
  return { dir: cacheDir, synced: true };
}

/** Parses Markdown tables in `release-checklist.md` or `device-polish.md` into structured case objects. */
export function parseSharedCasesMd(text) {
  const lines = String(text ?? "").split(/\r?\n/);
  const cases = [];
  let section = "General";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const h2 = /^##\s+(.+?)(?:\s*\(\d+\))?\s*$/.exec(line);
    if (h2) {
      section = h2[1].trim();
      continue;
    }
    if (!line.startsWith("|") || i + 1 >= lines.length || !/^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) continue;
    const headers = line.slice(1, -1).split("|").map((h) => h.trim().toLowerCase());
    const idx = (names) => headers.findIndex((h) => names.includes(h));
    const col = {
      id: idx(["id"]),
      title: idx(["title", "detail"]),
      priority: idx(["priority"]),
      level: idx(["level"]),
      platform: idx(["platform"]),
      minutes: idx(["est. min", "minutes"]),
      auto: idx(["auto"]),
      depends: idx(["depends"]),
      steps: idx(["steps"]),
      expected: idx(["expected"]),
    };
    if (col.id < 0 || col.title < 0) continue;
    for (let r = i + 2; r < lines.length; r++) {
      const row = lines[r].trim();
      if (!row.startsWith("|")) {
        i = r - 1;
        break;
      }
      const cells = row.slice(1, -1).split("|").map((c) => c.trim());
      const get = (k) => (col[k] >= 0 ? cells[col[k]] ?? "" : "");
      const id = get("id").replace(/`/g, "").trim();
      if (!id) continue;
      const depRaw = get("depends").replace(/—/g, "").trim();
      const depends = depRaw ? depRaw.split(/[,;]+/).map((d) => d.trim().toLowerCase()).filter(Boolean) : [];
      cases.push({
        id,
        section,
        title: get("title"),
        priority: get("priority") || "P2",
        level: get("level") || "Release",
        platform: (get("platform") || "All").toLowerCase(),
        minutes: Number(get("minutes")) || 0,
        auto: get("auto") || "manual",
        depends,
        steps: get("steps"),
        expected: get("expected"),
      });
    }
  }
  return cases;
}

/** Loads shared QA config + release cases + device polish items from a local shared QA repo directory. */
export function loadSharedQa(sharedDir) {
  if (!sharedDir || !fs.existsSync(sharedDir)) return { config: { tripwires: [], ignore: [], areas: {} }, releaseCases: [], polishCases: [] };
  let config = { tripwires: [], ignore: [], areas: {} };
  const cfgPath = path.join(sharedDir, "qa-config.json");
  if (fs.existsSync(cfgPath)) {
    try {
      config = { ...config, ...JSON.parse(fs.readFileSync(cfgPath, "utf8")) };
    } catch {
      /* ignore malformed */
    }
  }
  const relPath = path.join(sharedDir, "release-checklist.md");
  const polPath = path.join(sharedDir, "device-polish.md");
  const releaseCases = fs.existsSync(relPath) ? parseSharedCasesMd(fs.readFileSync(relPath, "utf8")) : [];
  const polishCases = fs.existsSync(polPath) ? parseSharedCasesMd(fs.readFileSync(polPath, "utf8")) : [];
  return { config, releaseCases, polishCases };
}

/** Lists all game-specific `type: qa` docs under `cfg.docsDir` (excluding `docs/qa/runs/`). */
export function listQaDocs(root, cfg = loadConfig(root)) {
  const out = [];
  for (const rel of walkMd(root, cfg.docsDir)) {
    if (isGenerated(cfg, rel) || rel.startsWith(`${cfg.docsDir}/qa/runs/`)) continue;
    const text = fs.readFileSync(path.join(root, rel), "utf8");
    const { data, hasFrontMatter } = parse(text);
    if (!hasFrontMatter || String(data.type ?? "").trim() !== "qa" || data.status === "obsolete") continue;
    const code = asList(data.code);
    out.push({ path: rel, title: String(data.title || rel), summary: String(data.summary || ""), code });
  }
  return out;
}

const platformMatches = (casePlatform, wanted) => !wanted || wanted === "all" || casePlatform === "all" || casePlatform === wanted;

/**
 * Computes QA impact between `from` and `to` (default: `HEAD`), combining shared QA checklists + tripwires + game QA docs.
 */
export function computeQaImpact(root, { from, to = "HEAD", platform = "all", cfg = loadConfig(root), sharedDir = undefined, refresh = true } = {}) {
  const fromSha = revParse(root, from);
  if (!fromSha) return { ok: false, error: `cannot resolve --from "${from}"` };
  const toSha = revParse(root, to);
  if (!toSha) return { ok: false, error: `cannot resolve --to "${to}"` };

  const diff = git(root, ["-c", "core.quotepath=false", "diff", "--name-only", `${fromSha}..${toSha}`]);
  if (!diff.ok) return { ok: false, error: diff.err || "git diff failed" };

  const shared = sharedDir !== undefined ? { dir: sharedDir, synced: true } : resolveSharedQaDir(cfg, { refresh });
  const { config: sharedCfg, releaseCases, polishCases } = loadSharedQa(shared.dir);

  const ignoreGlobs = [...(sharedCfg.ignore ?? []), ...(cfg.qa?.ignore ?? [])];
  const tripwireGlobs = [...(sharedCfg.tripwires ?? []), ...(cfg.qa?.tripwires ?? [])];

  const changed = diff.out
    .split(/\r?\n/)
    .filter(Boolean)
    .filter((p) => !isMetaPath(cfg, p))
    .filter((p) => !matchWithNegations(ignoreGlobs, p));

  const tripwires = changed.filter((f) => matchWithNegations(tripwireGlobs, f));
  const tripwireHit = tripwires.length > 0;

  // Map changed files -> shared areas
  const affectedAreas = new Map();
  for (const [areaId, globs] of Object.entries(sharedCfg.areas ?? {})) {
    const matched = changed.filter((f) => matchWithNegations(globs, f));
    if (matched.length) affectedAreas.set(areaId, matched);
  }

  const covered = new Set(tripwires);
  for (const list of affectedAreas.values()) for (const f of list) covered.add(f);

  // Evaluate game-specific QA docs
  const qaDocs = listQaDocs(root, cfg);
  const affected = [];
  for (const q of qaDocs) {
    if (tripwireHit) {
      affected.push({ path: q.path, title: q.title, summary: q.summary, matched: tripwires.slice(0, 5), reason: "tripwire" });
      continue;
    }
    if (!q.code.length) continue;
    let match;
    try {
      match = matcher(q.code);
    } catch {
      continue;
    }
    const matched = changed.filter((f) => match(f));
    if (matched.length) {
      for (const f of matched) covered.add(f);
      affected.push({ path: q.path, title: q.title, summary: q.summary, matched, reason: "code glob" });
    }
  }

  // Evaluate shared release cases
  const wantPlat = String(platform || "all").toLowerCase();
  const sharedCases = [];
  for (const c of releaseCases) {
    if (!platformMatches(c.platform, wantPlat)) continue;
    if (tripwireHit) {
      sharedCases.push({ ...c, reason: `tripwire (${tripwires[0]})` });
      continue;
    }
    const hitAreas = c.depends.filter((d) => affectedAreas.has(d));
    if (hitAreas.length) {
      sharedCases.push({ ...c, reason: `area: ${hitAreas.join(", ")}` });
    }
  }

  const sharedMinutes = sharedCases.reduce((acc, c) => acc + (c.minutes || 0), 0);
  const unmapped = changed.filter((f) => !covered.has(f));

  return {
    ok: true,
    from,
    to,
    platform: wantPlat,
    changedCount: changed.length,
    qaDocsCount: qaDocs.length,
    sharedWarning: shared.warning ?? null,
    tripwireHit,
    tripwires,
    affectedAreas: Object.fromEntries(affectedAreas),
    sharedCases,
    sharedMinutes,
    polishCases,
    affected,
    unmapped,
  };
}

/**
 * Generates a per-release Markdown QA run checklist at `docs/qa/runs/<version>.md` (on the `docs` branch).
 */
export function generateQaRun(root, rawVersion, { from = "HEAD~1", to = "HEAD", platform = "all", includeAll = false, includePolish = false, cfg = loadConfig(root), sharedDir = undefined, refresh = true } = {}) {
  const ver = cleanSlug(rawVersion);
  if (!ver) return { ok: false, message: "usage: qa-run <version> [--from <ref>] [--to <ref>] [--platform android|ios|all] [--all] [--polish]" };

  const impact = computeQaImpact(root, { from, to, platform, cfg, sharedDir, refresh });
  if (!impact.ok) return { ok: false, message: impact.error };

  const shared = sharedDir !== undefined ? { dir: sharedDir } : resolveSharedQaDir(cfg, { refresh: false });
  const { releaseCases, polishCases } = loadSharedQa(shared.dir);
  const wantPlat = String(platform || "all").toLowerCase();

  const casesToRun = includeAll
    ? releaseCases.filter((c) => platformMatches(c.platform, wantPlat)).map((c) => ({ ...c, reason: "full run (--all)" }))
    : impact.sharedCases;
  const totalMin = casesToRun.reduce((acc, c) => acc + (c.minutes || 0), 0);

  const rel = `${cfg.docsDir}/qa/runs/${ver}.md`;
  const abs = path.join(root, rel);
  const today = new Date().toISOString().slice(0, 10);

  const lines = [
    "---",
    `title: QA Run — ${ver}`,
    "type: qa",
    "status: draft",
    "owner: qa",
    `summary: QA test run for ${ver} (${casesToRun.length} shared cases, ${impact.affected.length} game QA docs, ~${totalMin} min)`,
    `terms: [qa-run, ${ver}, qa]`,
    "---",
    "",
    `# QA Run — ${ver}`,
    "",
    `- **Date:** ${today}`,
    `- **Range:** \`${from}..${to}\` (${impact.changedCount} changed file(s))`,
    `- **Platform:** \`${wantPlat}\``,
    `- **Tripwire triggered:** ${impact.tripwireHit ? `YES (${impact.tripwires.slice(0, 5).join(", ")})` : "No"}`,
    `- **Shared cases to run:** ${casesToRun.length} (~${totalMin} est. min)`,
    `- **Game QA docs affected:** ${impact.affected.length}`,
    "",
  ];

  if (impact.affected.length) {
    lines.push("## Affected Game QA Docs", "");
    for (const a of impact.affected) {
      const link = path.posix.relative(`${cfg.docsDir}/qa/runs`, a.path);
      lines.push(`- [ ] [${a.title}](${link}) — *${a.reason}* (${a.matched.slice(0, 3).join(", ")})`);
    }
    lines.push("");
  }

  const ready = readyFeatures(root, cfg);
  if (ready) {
    lines.push("## Ready features", "", ...(ready.length ? ready : ["No feature is `done` in the Feature Status table yet."]), "");
  }

  lines.push("## Shared Release Cases", "");
  if (!casesToRun.length) {
    lines.push("No shared release cases triggered for this diff. Pass `--all` for a full pre-release run.", "");
  } else {
    const bySec = new Map();
    for (const c of casesToRun) {
      if (!bySec.has(c.section)) bySec.set(c.section, []);
      bySec.get(c.section).push(c);
    }
    for (const [sec, list] of bySec) {
      lines.push(`### ${sec} (${list.length})`, "");
      for (const c of list) {
        const min = c.minutes ? ` (~${c.minutes}m)` : "";
        lines.push(`- [ ] \`${c.id}\` **[${c.priority}]** ${c.title}${min} — *${c.reason}*`);
      }
      lines.push("");
    }
  }

  if ((includePolish || includeAll) && polishCases.length) {
    lines.push("## Real-Device Polish Checklist", "");
    for (const p of polishCases) {
      lines.push(`- [ ] \`${p.id}\` **[${p.priority}]** ${p.section}: ${p.title}`);
    }
    lines.push("");
  }

  if (impact.unmapped.length) {
    lines.push("## Unmapped Changed Files", "");
    for (const u of impact.unmapped.slice(0, 30)) lines.push(`- \`${u}\``);
    if (impact.unmapped.length > 30) lines.push(`- …and ${impact.unmapped.length - 30} more`);
    lines.push("");
  }

  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, lines.join("\n"));
  return { ok: true, file: rel, casesCount: casesToRun.length, gameDocsCount: impact.affected.length, totalMinutes: totalMin, message: `wrote ${rel} (${casesToRun.length} shared case(s), ${impact.affected.length} game QA doc(s), ~${totalMin} min)` };
}
