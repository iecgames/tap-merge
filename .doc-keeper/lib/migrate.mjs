// One-command migration tool from doc-keeper 1.x to 2.x (`cli.mjs migrate [--dry-run] [--push]`):
// - Backs up & classifies existing docs/ files (code docs -> docs/code/ with `type: code`, scenes -> docs/code/scenes/,
//   untyped notes -> docs/guides/ with `type: guide`, non-md assets preserved verbatim; generated files & old Google Sheet
//   configs `gd-sheet.json` / `qa-sheet.json` skipped).
// - Removes old `docs/` from the current code branch (`git rm -r`), cleans `gd`/`codeDocs` from doc-keeper.json, sets
//   `docsBranch: "docs"`, runs installWiring (adds `docs/` to .gitignore, wires hooks & skill).
//   Relative Markdown links (and front matter `links:`) of migrated files are rewritten to follow the moves.
// - Attaches the orphan `docs` branch worktree at `docs/`, scaffolds starters, writes migrated files, regenerates
//   asset docs, INDEX.md & ARCHITECTURE.md, and commits onto the `docs` branch (with optional `--push`).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { regenerateAssetDocs } from "./assets.mjs";
import { CONFIG_FILE, isGenerated, loadConfig, readRawConfig } from "./config.mjs";
import { parse, update } from "./frontmatter.mjs";
import { cleanEnv, git, revParse } from "./git.mjs";
import { rewriteContent } from "./links.mjs";
import { writeOverview } from "./overview.mjs";
import { initDocs, titleFromSlug } from "./schema.mjs";
import { installWiring } from "./wiring.mjs";
import { attachDocsWorktree, commitDocsChanges, docsBranchConflicts, formatConflictMessage, hasOrigin, isDocsWorktreeAttached } from "./worktree.mjs";

const toPosix = (p) => p.split(path.sep).join("/");
const LEGACY_SKIP = new Set(["gd-sheet.json", "qa-sheet.json"]);

function walkAll(root, dir) {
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
      else if (e.isFile()) out.push(toPosix(path.relative(root, p)));
    }
  };
  visit(path.join(root, dir));
  return out.sort();
}

/**
 * Plans how every file under `cfg.docsDir` maps into the 2.x structure.
 * Returns { moves: [{ from, to, kind, content? }], skipped: [{ from, reason }] }; relative links in the content follow the moves.
 */
export function planMigration(root, cfg = loadConfig(root)) {
  const moves = [];
  const skipped = [];
  const prefix = `${cfg.docsDir}/`;
  const files = walkAll(root, cfg.docsDir);

  for (const rel of files) {
    const inner = rel.slice(prefix.length);
    if (isGenerated(cfg, rel)) {
      skipped.push({ from: rel, reason: "generated (will be regenerated)" });
      continue;
    }
    if (LEGACY_SKIP.has(inner)) {
      skipped.push({ from: rel, reason: "obsolete 1.x Google Sheet config" });
      continue;
    }
    const abs = path.join(root, rel);
    if (!rel.endsWith(".md")) {
      moves.push({ from: rel, to: rel, kind: "binary" });
      continue;
    }

    const raw = fs.readFileSync(abs, "utf8");
    const { data, hasFrontMatter } = parse(raw);
    const baseName = path.basename(inner);
    const slug = path.basename(inner, ".md");

    if (hasFrontMatter && data.type) {
      // Already typed for 2.x — keep its path and content
      moves.push({ from: rel, to: rel, kind: "typed", content: raw });
    } else if (inner.startsWith("scenes/")) {
      const target = `${cfg.docsDir}/code/${inner}`;
      const updates = { type: "code" };
      if (!data.summary) updates.summary = `Scene documentation for ${data.title || titleFromSlug(slug)}`;
      if (!data.terms) updates.terms = [slug];
      const next = hasFrontMatter
        ? update(raw, updates)
        : `---\ntitle: ${titleFromSlug(slug)}\ntype: code\nstatus: current\ncode: []\nsummary: Scene documentation for ${titleFromSlug(slug)}\nterms: [${slug}]\n---\n\n${raw}`;
      moves.push({ from: rel, to: target, kind: "scene", content: next });
    } else if (inner.startsWith("configs/")) {
      // Preserve game-template generated config docs at docs/configs/<name>.md with valid front matter
      const next = hasFrontMatter
        ? update(raw, {
            type: "guide",
            ...(!data.status ? { status: "current" } : {}),
            ...(!data.summary ? { summary: `Config doc: ${data.title || titleFromSlug(slug)}` } : {}),
            ...(!data.terms ? { terms: [slug, "config"] } : {}),
          })
        : `---\ntitle: ${titleFromSlug(slug)}\ntype: guide\nstatus: current\nsummary: Config doc: ${titleFromSlug(slug)}\nterms: [${slug}, config]\n---\n\n${raw}`;
      moves.push({ from: rel, to: rel, kind: "config", content: next });
    } else if (hasFrontMatter && data.code) {
      const target = inner.includes("/") ? `${cfg.docsDir}/code/${inner}` : `${cfg.docsDir}/code/${baseName}`;
      const updates = { type: "code" };
      if (!data.summary) updates.summary = `Code documentation for ${data.title || titleFromSlug(slug)}`;
      if (!data.terms) updates.terms = [slug];
      moves.push({ from: rel, to: target, kind: "code", content: update(raw, updates) });
    } else {
      const target = inner.includes("/") ? `${cfg.docsDir}/guides/${inner}` : `${cfg.docsDir}/guides/${baseName}`;
      const next = hasFrontMatter
        ? update(raw, {
            type: "guide",
            ...(!data.status ? { status: "current" } : {}),
            ...(!data.summary ? { summary: `Guide: ${data.title || titleFromSlug(slug)}` } : {}),
            ...(!data.terms ? { terms: [slug] } : {}),
          })
        : `---\ntitle: ${titleFromSlug(slug)}\ntype: guide\nstatus: current\nsummary: Guide: ${titleFromSlug(slug)}\nterms: [${slug}]\n---\n\n${raw}`;
      moves.push({ from: rel, to: target, kind: "guide", content: next });
    }
  }

  // Import exported Google Docs from legacy game-template `.gd/docs/*.md` into `docs/features/`
  const gdDocsDir = path.join(root, ".gd", "docs");
  const usedTargets = new Set(moves.map((m) => m.to.toLowerCase()));
  if (fs.existsSync(gdDocsDir)) {
    for (const rel of walkAll(root, ".gd/docs")) {
      if (!rel.endsWith(".md")) {
        skipped.push({ from: rel, reason: "legacy .gd/docs non-markdown metadata" });
        continue;
      }
      const raw = fs.readFileSync(path.join(root, rel), "utf8");
      const { data, hasFrontMatter } = parse(raw);
      const slug = path.basename(rel, ".md");
      let target = `${cfg.docsDir}/features/${slug}.md`;
      if (usedTargets.has(target.toLowerCase())) target = `${cfg.docsDir}/features/${slug}-gd.md`;
      usedTargets.add(target.toLowerCase());
      const title = data.title || titleFromSlug(slug);
      const next = hasFrontMatter
        ? update(raw, {
            type: data.type || "feature",
            status: data.status || "draft",
            ...(!data.summary ? { summary: `Imported GD spec: ${title}` } : {}),
            ...(!data.terms ? { terms: [slug] } : {}),
          })
        : `---\ntitle: ${title}\ntype: feature\nstatus: draft\nowner: gd\nsummary: Imported GD spec: ${title}\nterms: [${slug}]\n---\n\n${raw}`;
      moves.push({ from: rel, to: target, kind: "gd-import", content: next });
    }
  }

  const hasGdWorktree = fs.existsSync(path.join(root, ".gd", ".git"));
  const legacyFiles = ["scripts/qa-areas.game.json"].filter((f) => fs.existsSync(path.join(root, f)));

  const map = new Map(moves.map((m) => [m.from, m.to]));
  for (const m of moves) if (m.kind !== "binary") m.content = rewriteContent(root, m, map);
  return { moves, skipped, hasGdWorktree, legacyFiles };
}

/**
 * Migrates a 1.x repo's `docs/` onto the dedicated orphan `docs` branch worktree.
 * Returns { ok, alreadyMigrated, dryRun, moves, skipped, docsCommit, message }.
 */
export function migrateDocsToV2(root, { dryRun = false, push = false, docsBranch = "docs" } = {}) {
  const rawCfg = readRawConfig(root);
  const targetBranch = rawCfg.docsBranch || docsBranch || "docs";
  const cfg = { ...loadConfig(root), docsBranch: targetBranch };

  if (isDocsWorktreeAttached(root, cfg)) {
    return {
      ok: true,
      alreadyMigrated: true,
      dryRun,
      moves: [],
      skipped: [],
      message: `${cfg.docsDir}/ is already a git worktree on branch ${cfg.docsBranch}; nothing to migrate`,
    };
  }

  // Git cannot hold `docs` next to `docs/...` branches: refuse before changing anything. Same rules as the later
  // attachDocsWorktree(fetch: false): an existing origin/<branch> is used as is, otherwise a new orphan branch is created.
  let remoteNote = "";
  if (!revParse(root, `refs/heads/${targetBranch}`)) {
    const conflicts = docsBranchConflicts(root, targetBranch, { remote: true });
    const hasTracking = Boolean(revParse(root, `refs/remotes/origin/${targetBranch}`));
    if (conflicts.local.length || (!hasTracking && (conflicts.tracking.length || conflicts.remote.length))) {
      return {
        ok: false,
        alreadyMigrated: false,
        dryRun,
        ...(dryRun ? planMigration(root, cfg) : { moves: [], skipped: [] }),
        conflicts,
        message: formatConflictMessage(targetBranch, conflicts, { fetchHint: conflicts.remoteHasBranch && !hasTracking }),
      };
    }
    if (!conflicts.remoteChecked && hasOrigin(root)) remoteNote = " Note: origin could not be checked for conflicting branch names.";
  }

  const plan = planMigration(root, cfg);
  if (dryRun) {
    return {
      ok: true,
      alreadyMigrated: false,
      dryRun: true,
      ...plan,
      message: `dry-run: would migrate ${plan.moves.length} file(s) to branch ${cfg.docsBranch} and skip ${plan.skipped.length} file(s).${remoteNote}`,
    };
  }

  // 1. Stage all migrated files into a temp folder before touching git or docs/
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "dk-migrate-"));
  try {
    for (const m of plan.moves) {
      const dest = path.join(stageDir, m.to);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (m.kind === "binary") fs.copyFileSync(path.join(root, m.from), dest);
      else fs.writeFileSync(dest, m.content);
    }

    // 2. Remove tracked docs/ from current code branch and clear directory on disk
    git(root, ["rm", "-r", "-f", "--ignore-unmatch", cfg.docsDir], { env: cleanEnv() });
    fs.rmSync(path.join(root, cfg.docsDir), { recursive: true, force: true });

    // 3. Clean legacy 1.x keys in doc-keeper.json and ensure docsBranch is set
    const cfgPath = path.join(root, CONFIG_FILE);
    const nextCfg = { ...rawCfg };
    delete nextCfg.gd;
    delete nextCfg.codeDocs;
    nextCfg.docsBranch = targetBranch;
    fs.writeFileSync(cfgPath, `${JSON.stringify(nextCfg, null, 2)}\n`);

    // 4. Re-wire .gitignore (adds docs/), hooks (post-checkout), agents, and game-doc-builder skill
    installWiring(root);

    // 5. Attach orphan docs branch worktree at docs/
    const att = attachDocsWorktree(root, cfg, { fetch: false });
    if (!att.ok) return { ok: false, alreadyMigrated: false, dryRun: false, ...plan, message: `could not attach ${cfg.docsDir}/ worktree: ${att.error}` };

    // 6. Copy migrated files into the new docs/ worktree
    for (const m of plan.moves) {
      const src = path.join(stageDir, m.to);
      const dest = path.join(root, m.to);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    }

    // 6b. Detach legacy `.gd/` worktree if present (keeps `gd-progress` branch intact as read-only archive)
    let gdDetached = false;
    if (plan.hasGdWorktree) {
      const rm = git(root, ["worktree", "remove", "--force", ".gd"], { env: cleanEnv() });
      gdDetached = rm.status === 0;
    }

    // 7. Scaffold starter docs without overwriting migrated files, then regenerate docs/assets/ (INDEX.md links
    //    assets/INDEX.md when it exists), INDEX.md & ARCHITECTURE.md. An asset docs error is a warning.
    initDocs(root, cfg);
    const sha = revParse(root, "HEAD") ?? "";
    const warnings = [];
    if (plan.legacyFiles?.length) {
      warnings.push(`legacy QA file(s) still present (${plan.legacyFiles.join(", ")}) — move custom QA cases to docs/qa/cases/*.md and remove`);
    }
    const assetDocs = regenerateAssetDocs(root, cfg, sha);
    if (assetDocs?.error) warnings.push(`asset docs failed: ${assetDocs.error}`);
    writeOverview(root, cfg, sha);

    // 8. Commit migrated docs onto the docs branch (and push if requested)
    const c = commitDocsChanges(root, cfg, "docs: migrate from doc-keeper 1.x to 2.x", { push });
    if (!c.ok) return { ok: false, alreadyMigrated: false, dryRun: false, ...plan, message: `migrated files written, but commit on ${cfg.docsBranch} failed: ${c.message}` };

    const gdNote = gdDetached ? " Detached legacy .gd/ worktree (gd-progress branch kept as archive)." : "";
    return {
      ok: true,
      alreadyMigrated: false,
      dryRun: false,
      ...plan,
      gdDetached,
      docsCommit: c.sha,
      pushed: c.pushed,
      warnings,
      message: `migrated ${plan.moves.length} file(s) to orphan branch ${cfg.docsBranch} (${c.message}).${gdNote}${warnings.map((w) => ` Warning: ${w}.`).join("")} Next: commit the staged removal of ${cfg.docsDir}/ and updated setup files on your code branch.${remoteNote}`,
    };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}
