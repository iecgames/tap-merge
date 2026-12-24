// Merge-back ("merge when safe", Decision 11), called by the session-start and prompt hooks through `cli.mjs notice`:
// a detached fetch of origin/doc-keeper/<branch> (at most once a minute), a merge of it when the tracked tree is clean
// and its Doc-Keeper-Base is in HEAD, and short lines for the agent (merged / job failed / job skipped / N stale).
// It never rehashes: the stale count comes from the status cache (refreshed by session-start in the background).
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { generatedPaths, isGenerated, loadConfig } from "./config.mjs";
import { RESERVED, cleanEnv, currentBranch, firstLine, git, gitDir, isAncestor, revParse, trailer } from "./git.mjs";
import { BASE_TRAILER } from "./job.mjs";
import { concludeCommand, openQaRuns } from "./qa-runs.mjs";
import { releaseSuggestions } from "./release.mjs";
import { writeOverview } from "./overview.mjs";
import { emptyHooksDir, readJson, reportedOnce, stateDir, stateFile, writeJsonAtomic } from "./state.mjs";
import { isSetupPath, setupFiles } from "./wiring.mjs";
import { hasOrigin, isDocsDirty, isDocsWorktreeAttached, syncDocsWorktree } from "./worktree.mjs";

const FETCH_EVERY_MS = 60_000;

/** Starts `git fetch` of origin/doc-keeper/<branch> in the background (once a minute at most). */
export function backgroundFetch(root, state, branch, now = Date.now()) {
  const stamp = path.join(state, "last-fetch.json");
  const last = readJson(stamp, {});
  if (last[branch] && now - last[branch] < FETCH_EVERY_MS) return false;
  writeJsonAtomic(stamp, { ...last, [branch]: now });
  const hooks = emptyHooksDir(state);
  const child = spawn("git", ["-c", `core.hooksPath=${hooks}`, "fetch", "--no-tags", "--quiet", "origin", `+refs/heads/doc-keeper/${branch}:refs/remotes/origin/doc-keeper/${branch}`], {
    cwd: root,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: cleanEnv({ DOC_KEEPER_BACKGROUND: "1" }),
  });
  child.on("error", () => {});
  child.unref();
  return true;
}

/** Is a merge, rebase, cherry-pick or revert in progress in this git directory? */
export const inProgress = (dir) => ["MERGE_HEAD", "rebase-merge", "rebase-apply", "CHERRY_PICK_HEAD", "REVERT_HEAD"].some((f) => fs.existsSync(path.join(dir, f)));

/** Are all these paths setup's files? */
export function onlySetupFiles(root, paths) {
  const setup = setupFiles(root);
  return paths.length > 0 && paths.every((p) => isSetupPath(setup, p));
}

/**
 * Merges origin/doc-keeper/<branch> into HEAD when safe. Returns a line for the agent or null.
 * `once(key)` limits repeated lines (true the first time).
 */
export function mergeBack(root, branch, { once = () => true } = {}) {
  if (RESERVED.has(branch)) return null;
  const cfg = loadConfig(root);
  const ref = `refs/remotes/origin/doc-keeper/${branch}`;
  const tip = revParse(root, ref);
  if (!tip) return null;
  const ahead = Number(git(root, ["rev-list", "--count", `HEAD..${ref}`]).out || 0);
  if (!ahead) return null;
  const base = trailer(root, ref, BASE_TRAILER);
  if (!base || !isAncestor(root, base, "HEAD")) return null;
  const name = `origin/doc-keeper/${branch}`;
  if (inProgress(gitDir(root))) return once(`busy:${tip}`) ? `doc-keeper: doc updates wait on ${name}; they merge after the merge or rebase in progress.` : null;
  if (git(root, ["cat-file", "-e", "HEAD:.doc-keeper/cli.mjs"]).status !== 0) {
    return once(`setup:${tip}`) ? "doc-keeper: commit the doc-keeper setup changes (node .doc-keeper/setup.mjs --check lists them); doc updates merge after that." : null;
  }
  const dirty = git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=no"]).stdout.split("\0").filter((e) => e.length > 3).map((e) => e.slice(3));
  if (dirty.length) {
    if (onlySetupFiles(root, dirty)) return once(`setup:${tip}`) ? "doc-keeper: commit the doc-keeper setup changes; doc updates merge after that." : null;
    return once(`dirty:${tip}`) ? `doc-keeper: doc updates are ready on ${name} (${ahead} commit(s)); they merge when the tracked files are committed (clean tree).` : null;
  }
  const incoming = git(root, ["diff", "--name-only", `HEAD...${ref}`]).out.split(/\r?\n/).filter(Boolean);
  const untracked = new Set(git(root, ["ls-files", "--others", "--exclude-standard", "--", `${cfg.docsDir}/`]).out.split(/\r?\n/).filter(Boolean));
  const overlap = incoming.filter((f) => untracked.has(f));
  if (overlap.length) return once(`overlap:${tip}`) ? `doc-keeper: docs not merged: untracked ${overlap[0]} would be overwritten by ${name}.` : null;
  const hooks = emptyHooksDir(stateDir(root));
  const opts = { hooksDir: hooks, env: cleanEnv({ DOC_KEEPER_BACKGROUND: "1" }) };
  const before = revParse(root, "HEAD");
  const m = git(root, ["merge", "--no-edit", ref], opts);
  if (!m.ok) {
    const conflicts = git(root, ["diff", "--name-only", "--diff-filter=U"]).out.split(/\r?\n/).filter(Boolean);
    if (conflicts.length && conflicts.every((c) => isGenerated(cfg, c))) {
      // INDEX/ARCHITECTURE are regenerated; docs/assets/ is taken from the doc-keeper branch (it already holds the docs
      // regenerated from its code; building the assets map does not fit in a hook). A file it deleted is removed.
      const overview = generatedPaths(cfg);
      const theirs = new Set(String(git(root, ["ls-files", "-u", "-z", "--", ...conflicts]).stdout).split("\0").filter((l) => /^\d+ \S+ 3\t/.test(l)).map((l) => l.slice(l.indexOf("\t") + 1)));
      const gone = conflicts.filter((c) => !overview.includes(c) && !theirs.has(c));
      const keep = conflicts.filter((c) => !gone.includes(c));
      if (keep.length) git(root, ["checkout", "--theirs", "--", ...keep], opts);
      if (gone.length) git(root, ["rm", "-q", "--", ...gone], opts);
      const regenerated = conflicts.some((c) => overview.includes(c));
      if (regenerated) writeOverview(root, cfg, before);
      if (keep.length) git(root, ["add", "--", ...keep], opts);
      const c = git(root, ["commit", "--no-edit", "--no-verify"], opts);
      const assets = conflicts.length - conflicts.filter((x) => overview.includes(x)).length;
      const how = [regenerated ? "INDEX/ARCHITECTURE regenerated" : null, assets ? `${assets} asset doc(s) taken from ${name}` : null].filter(Boolean).join(", ");
      if (c.ok) return `doc-keeper: merged doc updates from ${name} (${incoming.length} file(s); ${how}).`;
    }
    if (fs.existsSync(path.join(gitDir(root), "MERGE_HEAD"))) git(root, ["merge", "--abort"], opts);
    return once(`fail:${tip}`) ? `doc-keeper: docs not merged: ${firstLine(m.err || m.out)}` : null;
  }
  return `doc-keeper: merged doc updates from ${name} (${incoming.length} file(s)): ${incoming.slice(0, 5).join(", ")}${incoming.length > 5 ? ", …" : ""}.`;
}

/** Starts `git fetch` of origin/<docsBranch> in the background (once a minute at most). */
export function backgroundFetchDocs(root, state, docsBranch, now = Date.now()) {
  if (!docsBranch || !hasOrigin(root)) return false;
  const stamp = path.join(state, "last-fetch.json");
  const last = readJson(stamp, {});
  const key = `docs:${docsBranch}`;
  if (last[key] && now - last[key] < FETCH_EVERY_MS) return false;
  writeJsonAtomic(stamp, { ...last, [key]: now });
  const hooks = emptyHooksDir(state);
  const child = spawn("git", ["-c", `core.hooksPath=${hooks}`, "fetch", "--no-tags", "--quiet", "origin", `+refs/heads/${docsBranch}:refs/remotes/origin/${docsBranch}`], {
    cwd: root,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: cleanEnv({ DOC_KEEPER_BACKGROUND: "1" }),
  });
  child.on("error", () => {});
  child.unref();
  return true;
}

/** The notice lines for the agent. Never throws. */
export function notice(root) {
  const lines = [];
  const cfg = loadConfig(root);
  const state = stateDir(root);
  const once = (key) => reportedOnce(state, key);
  const branch = currentBranch(root);
  if (cfg.docsBranch) {
    backgroundFetchDocs(root, state, cfg.docsBranch);
    if (isDocsWorktreeAttached(root, cfg) && !isDocsDirty(root, cfg)) {
      const s = syncDocsWorktree(root, cfg, { push: false });
      if (s.pulled) lines.push(`doc-keeper: synced ${cfg.docsDir}/ from origin/${cfg.docsBranch}.`);
      else if (!s.ok && s.message && once(`docs-sync:${s.message}`)) lines.push(`doc-keeper: ${s.message}`);
    }
  } else if (branch && !/^doc-keeper\//.test(branch)) {
    backgroundFetch(root, state, branch);
    const merged = mergeBack(root, branch, { once });
    if (merged) lines.push(merged);
  }
  if (branch && !/^doc-keeper\//.test(branch)) {
    const result = readJson(stateFile(state, "results", branch));
    if (result?.id && (result.status === "failed" || result.status === "skipped") && once(`job:${result.id}`)) {
      lines.push(
        result.status === "failed"
          ? `doc-keeper: the doc job for ${branch} failed (log: ${result.log}).`
          : `doc-keeper: the doc job for ${branch} was skipped: ${result.reason ?? "no agent CLI"}.`,
      );
    }
  }
  const head = revParse(root, "HEAD");
  const cache = readJson(path.join(state, "status-cache.json"));
  if (head && cache?.head === head && cache.stale?.length && once(`stale:${head}:${cache.stale.length}`)) {
    lines.push(`doc-keeper: ${cache.stale.length} doc(s) stale: ${cache.stale.slice(0, 5).join(", ")}${cache.stale.length > 5 ? ", …" : ""} (.doc-keeper/doc-keeper.bat status; the next push updates them).`);
  }
  const qaLine = openQaRunNotice(root, cfg, once);
  if (qaLine) lines.push(qaLine);
  // Release suggestions (tag / start a docs version): each one once; errors never fail the hook
  try {
    for (const s of releaseSuggestions(root, cfg)) if (once(`release:${s.key}`)) lines.push(`doc-keeper: ${s.message}`);
  } catch {}
  return lines;
}

/** Finds the newest open QA run (`docs/qa/runs/*.md` with `status: draft` and unchecked `- [ ]` cases) and returns a notice line or null. */
export function openQaRunNotice(root, cfg = loadConfig(root), once = () => true) {
  const dir = path.join(root, cfg.docsDir, "qa", "runs");
  if (!fs.existsSync(dir)) return null;
  let files = [];
  try {
    files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".md"))
      .map((f) => ({ f, mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
  } catch {
    return null;
  }
  for (const { f } of files) {
    let text = "";
    try {
      text = fs.readFileSync(path.join(dir, f), "utf8");
    } catch {
      continue;
    }
    if (!/^status:\s*draft\s*$/m.test(text)) continue;
    const unchecked = (text.match(/^- \[ \] `/gm) ?? []).length;
    if (!unchecked) continue;
    const rel = `${cfg.docsDir}/qa/runs/${f}`;
    if (!once(`qarun:${rel}:${unchecked}`)) return null;
    const run = openQaRuns(root, cfg).find((r) => r.rel === rel);
    const hint = run ? ` When the build test is finished, conclude it: ${concludeCommand(run)}.` : "";
    return `doc-keeper: open QA run ${rel} has ${unchecked} unchecked case(s); offer to run verifiable checks (code/docs/Unity/ww-kanboard) and record passes with qa-runner.${hint}`;
  }
  return null;
}
