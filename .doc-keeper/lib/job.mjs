// The background doc job (Decision 9): per-branch lock and pending queue, wait for the push to land, a sparse worktree on
// doc-keeper/<branch>, graph + Unity edges, the headless agent, revert of everything outside docs/, INDEX/ARCHITECTURE,
// commit and push of doc-keeper/<branch> only (--no-verify). Refresh mode regenerates the generated docs (graph, asset map,
// role trace, INDEX, ARCHITECTURE) on doc-keeper/refresh from origin/<default> with no agent. Draft mode (Decision 14) runs the same steps on
// doc-keeper/bootstrap from origin/<default> (or continues an unmerged doc-keeper/bootstrap, merged with origin/<default>),
// in batches of draftBatchSize units (or the first opts.limit of them): one agent run, timeout, commit and push per batch. A
// completed draft or refresh run squash-merges its PR (mergeOwnPr; auto.mergePrs). Every git and agent spawn uses cleanEnv(), an empty core.hooksPath and
// DOC_KEEPER_BACKGROUND=1. Logs: <state>/jobs/<timestamp>-<branch>.log; result: <state>/results/<branch>.json.
// 2.x (docsBranch set; the code branch ignores docs/): origin/<docsBranch> is attached at <worktree>/<docsDir>, every docs
// commit is made there and pushed straight to origin/<docsBranch> (pushDocsBranch); no doc-keeper/* branch, no PR.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chooseAgent, agentArgs, killTree, resolveCommand, spawnResolved, spawnResolvedAsync } from "./agents.mjs";
import { jobItems } from "./analysis.mjs";
import { buildAssetMap, roleNote, sceneSlugs, writeAssetDocs } from "./assets.mjs";
import { isGenerated, loadConfig } from "./config.mjs";
import { DocError, confirmDoc, lfsPaths, listDocs, listTracked, obsoleteDoc } from "./docs.mjs";
import { globError } from "./glob.mjs";
import { parse } from "./frontmatter.mjs";
import { RESERVED, STALE_SUBJECT, ZERO, bootstrapContinuable, cleanEnv, commonDir, defaultBranch, git, isAncestor, notMergedMessage, revParse, trailer } from "./git.mjs";
import { buildUnityEdges, runGraphCommand } from "./graph.mjs";
import { withoutSource, writeOverview } from "./overview.mjs";
import { releaseSuggestions } from "./release.mjs";
import { evidenceText, traceRolesSafe } from "./trace.mjs";
import {
  acquireLock,
  appendPending,
  emptyHooksDir,
  readJson,
  releaseLock,
  renewLock,
  stateDir,
  stateFile,
  takePending,
  writeJsonAtomic,
} from "./state.mjs";

export const BASE_TRAILER = "Doc-Keeper-Base";
export const CONFIRM_FILE = ".doc-keeper-confirm";
export const SPARSE_FIXED = ["*.cs", "*.meta", "*.asmdef", "*.asmref", "*.unity", "*.prefab", "*.asset", "*.controller", "*.overrideController", "*.mat", "*.anim", "*.spriteatlas"];
export const CODE_EXT = ["*.js", "*.mjs", "*.ts", "*.py", "*.go", "*.java", "*.kt", "*.swift", "*.c", "*.cpp", "*.h"];
const LFS_INCLUDE = "*.unity,*.prefab,*.asset,*.controller,*.overrideController,*.mat,*.anim,*.spriteatlas";
// The Unity files the job pulls from LFS (the assets-map containers; ASSET_EXT stays the Unity-edges set).
const LFS_EXT = /\.(unity|prefab|asset|controller|overrideController|mat|anim|spriteatlas)$/;
const BOOTSTRAP = "bootstrap";
const REFRESH = "refresh";
export const REFRESH_SUBJECT = "docs: doc-keeper refresh of generated docs";
const REGEN_SUBJECT = "docs: doc-keeper regenerated INDEX and ARCHITECTURE after a rebase";
const KIT = fileURLToPath(new URL("..", import.meta.url));
const LOCK_RENEW_MS = 60000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (sha) => String(sha ?? "").slice(0, 7);
const posix = (p) => path.resolve(p).split(path.sep).join("/");
const samePath = (a, b) => (process.platform === "win32" ? posix(a).toLowerCase() === posix(b).toLowerCase() : posix(a) === posix(b));

/** The job worktree of a branch: <tmp>/dk-wt/<first 12 hex of sha1(common dir + branch)>. */
export function worktreePathFor(common, branch) {
  const id = crypto.createHash("sha1").update(`${posix(common)}\0${branch}`).digest("hex").slice(0, 12);
  return path.join(os.tmpdir(), "dk-wt", id);
}

/** Is cwd (its top folder) a job worktree recorded in state? */
export function isJobWorktree(root) {
  const data = readJson(path.join(stateDir(root), "worktrees.json"), {});
  return Object.values(data).some((p) => samePath(p, root));
}

function recordWorktree(state, branch, wt) {
  const file = path.join(state, "worktrees.json");
  const data = readJson(file, {});
  data[branch] = wt;
  writeJsonAtomic(file, data);
}

/** Merges ranges: from = the earliest, to = the latest push (the later one wins when they are unrelated). */
export function mergeRanges(root, ranges, gitOpts) {
  let { from, to } = ranges[0];
  for (const r of ranges.slice(1)) {
    if (r.from && from && r.from !== from) {
      if (isAncestor(root, r.from, from, gitOpts)) from = r.from;
      else if (!isAncestor(root, from, r.from, gitOpts)) from = git(root, ["merge-base", from, r.from], gitOpts).out || from;
    }
    if (r.to && r.to !== to && !isAncestor(root, r.to, to, gitOpts)) to = r.to;
  }
  return { from, to };
}

export function openLog(state, branch) {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = stateFile(state, "jobs", `${stamp}-${branch}`, ".log");
  const fd = fs.openSync(file, "a");
  const log = (msg) => {
    try {
      fs.writeSync(fd, `[${new Date().toISOString()}] ${msg}\n`);
    } catch {
      /* log closed */
    }
  };
  return { file, fd, log, end: (word) => fs.writeSync(fd, `${word}\n`) };
}

/**
 * Runs the job for a pushed range (or a draft). Takes the per-branch lock; when it is held, queues the range in
 * pending/<branch>.json and returns { status: "queued" }. Loops while pending ranges arrive.
 */
export async function runJob(root, opts) {
  const cfg = loadConfig(root);
  const state = stateDir(root);
  const generated = opts.mode === "draft" || opts.mode === "refresh";
  if (!generated && RESERVED.has(opts.branch)) return { status: "skipped", reason: `${opts.branch} is a doc-keeper job branch name; no push job runs for it` };
  const branch = opts.mode === "draft" ? BOOTSTRAP : opts.mode === "refresh" ? REFRESH : opts.branch;
  const maxAge = (cfg.job.timeoutMinutes + cfg.job.waitForPushMinutes) * 60000;
  const lockFile = stateFile(state, "locks", branch, ".lock");
  let range = { from: opts.from, to: opts.to };
  let lock = acquireLock(lockFile, maxAge);
  if (!lock.ok) {
    if (generated) return { status: "busy", reason: `a ${opts.mode} job is already running` };
    appendPending(state, branch, range);
    return { status: "queued" };
  }
  let result = null;
  for (;;) {
    try {
      for (;;) {
        result = await processRange(root, cfg, state, { ...opts, branch, ...range }, lock.tookOver, lockFile);
        lock.tookOver = false;
        if (result?.aborted) break;
        const more = generated ? [] : takePending(state, branch);
        if (!more.length) break;
        range = mergeRanges(root, more, { env: cleanEnv() });
      }
    } finally {
      releaseLock(lockFile);
    }
    if (generated || result?.aborted) break;
    const more = takePending(state, branch);
    if (!more.length) break;
    lock = acquireLock(lockFile, maxAge);
    if (!lock.ok) {
      for (const r of more) appendPending(state, branch, r);
      break;
    }
    range = mergeRanges(root, more, { env: cleanEnv() });
  }
  return result;
}

/** Steps 2-8 for one range; always returns a result and writes it to results/<branch>.json. */
async function processRange(root, rootCfg, state, opts, tookOver, lockFile) {
  const { branch, mode = "job" } = opts;
  const generated = mode === "draft" || mode === "refresh";
  const dk = `doc-keeper/${branch}`;
  const logger = openLog(state, branch);
  const { log } = logger;
  const started = Date.now();
  // Draft mode moves the deadline to now + timeoutMinutes at the start of each batch (the timeout counts per batch).
  let deadline = started + rootCfg.job.timeoutMinutes * 60000;
  const remaining = () => Math.max(1000, deadline - Date.now());
  const env = cleanEnv({ DOC_KEEPER_BACKGROUND: "1", GIT_LFS_SKIP_SMUDGE: "1" });
  const hooksDir = emptyHooksDir(state);
  const identity = git(root, ["config", "user.email"]).out ? [] : ["-c", "user.name=doc-keeper", "-c", "user.email=doc-keeper@localhost"];
  const g = (cwd, args, o = {}) => git(cwd, args, { env, hooksDir, longPaths: true, pre: identity, timeout: remaining(), ...o });
  const gitOpts = { env, hooksDir, longPaths: true };
  const wt = worktreePathFor(commonDir(root), branch);
  // 2.x (docsBranch set): the code branch ignores docs/, so the docs branch is a second worktree at <wt>/<docsDir>; every
  // docs commit of the job goes there and is pushed to origin/<docsBranch> (docsRepoOf, pushDocsBranch).
  const docsBranch = rootCfg.docsBranch || null;
  const docs = docsRepoOf(wt, rootCfg);
  const result = { id: `${started}-${process.pid}`, branch, mode, from: opts.from, to: opts.to, log: logger.file, at: new Date(started).toISOString() };
  if (docsBranch) result.docsBranch = docsBranch;
  let timer = null;
  const cleanup = () => {
    if (docsBranch) cleanupWorktree(root, docs.dir, g, log);
    cleanupWorktree(root, wt, g, log);
  };
  const finish = (status, reason) => Object.assign(result, { status, reason: reason ?? null });
  // Last: the reason and the status word end the log, then the result file is written.
  const finalize = () => {
    result.status ??= "failed";
    result.finishedAt = new Date().toISOString();
    if (result.reason) log(result.reason);
    try {
      logger.end(result.status);
      fs.closeSync(logger.fd);
    } catch {
      /* closed */
    }
    writeJsonAtomic(stateFile(state, "results", branch), result);
  };
  if (tookOver) log("took over a stale lock");
  // Lock renewal: at the start of the range and around every long step (and every minute while the agent runs).
  const renew = () => {
    try {
      if (lockFile) renewLock(lockFile);
    } catch {
      /* the next renewal tries again */
    }
  };
  renew();
  // Timeout or abort: while the agent runs, kill its process tree and let runAgent (after its exit) throw, so the normal
  // finally cleans up and runJob releases the lock. Otherwise (waiting between polls) clean up here and exit; in draft mode
  // never exit: the batch loop sees ctx.aborted, stops and returns the partial result.
  const ctx = { agent: null, aborted: null };
  const abort = (reason) => {
    if (ctx.aborted) return;
    ctx.aborted = reason;
    if (ctx.agent) {
      log(`${reason}: stopping the agent (pid ${ctx.agent.child.pid})`);
      killTree(ctx.agent.child);
      return;
    }
    if (mode === "draft") {
      log(`${reason}: stopping the drafts`);
      return;
    }
    try {
      cleanup();
      finish("failed", reason);
      result.aborted = true;
      finalize();
      if (lockFile) releaseLock(lockFile);
    } finally {
      process.exit(1);
    }
  };
  const armTimer = () => {
    clearTimeout(timer);
    timer = setTimeout(() => abort(`timed out after ${rootCfg.job.timeoutMinutes} minutes`), deadline - Date.now());
  };
  armTimer();
  const onSignal = () => abort("aborted by a signal");
  process.once("SIGTERM", onSignal);
  process.once("SIGINT", onSignal);
  try {
    log(`${mode} for ${branch}: ${short(opts.from)}..${short(opts.to)} (doc-keeper ${readVersion()})`);
    if (mode === "job") {
      try {
        for (const s of releaseSuggestions(root, rootCfg)) log(`release suggestion: ${s.message}`);
      } catch {}
    }
    // Step 2: wait for the push to land (job), or take origin/<default> (draft, refresh).
    let from = opts.from;
    let to = opts.to;
    let defaultRef = null;
    if (generated) {
      defaultRef = defaultBranch(root, gitOpts);
      const name = defaultRef?.replace(/^origin\//, "");
      if (!name) return finish("failed", "no origin default branch (origin/HEAD, origin/main or origin/master)");
      g(root, ["fetch", "--no-tags", "origin", `+refs/heads/${name}:refs/remotes/origin/${name}`]);
      if (mode === "refresh" && !g(root, ["cat-file", "-e", `origin/${name}:.doc-keeper/cli.mjs`]).ok) return finish("failed", notMergedMessage(name));
      to = revParse(root, `origin/${name}`, gitOpts);
      from = to;
      result.to = to;
      result.from = from;
    } else {
      renew();
      const landed = await waitForPush(root, branch, to, rootCfg, g, log, true);
      renew();
      if (!landed) {
        return finish("failed", `the push of ${short(to)} did not reach origin/${branch} within ${rootCfg.job.waitForPushMinutes} minutes`);
      }
      const more = takePending(state, branch);
      if (more.length) {
        ({ from, to } = mergeRanges(root, [{ from, to }, ...more], gitOpts));
        log(`merged ${more.length} queued push(es): ${short(from)}..${short(to)}`);
        Object.assign(result, { from, to });
        const landed2 = await waitForPush(root, branch, to, rootCfg, g, log, false);
        renew();
        if (!landed2) {
          return finish("failed", `the push of ${short(to)} did not reach origin/${branch} within ${rootCfg.job.waitForPushMinutes} minutes`);
        }
      }
    }
    // Step 3: fetch, clean leftovers, sparse worktree, LFS, earlier doc-keeper commits.
    if (!generated) g(root, ["fetch", "--no-tags", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`]);
    const remoteDk = g(root, ["ls-remote", "origin", `refs/heads/${dk}`]).out.split(/\s+/)[0] || null;
    if (remoteDk) g(root, ["fetch", "--no-tags", "origin", `+refs/heads/${dk}:refs/remotes/origin/${dk}`]);
    else g(root, ["update-ref", "-d", `refs/remotes/origin/${dk}`]);
    if (docsBranch) {
      const f = g(root, ["fetch", "--no-tags", "origin", `+refs/heads/${docsBranch}:refs/remotes/origin/${docsBranch}`]);
      if (!f.ok) {
        // A failed fetch is not a missing branch: ask origin which one it is.
        const ls = g(root, ["ls-remote", "--heads", "origin", `refs/heads/${docsBranch}`]);
        if (!ls.ok || ls.out) return finish("failed", `git fetch of origin/${docsBranch} failed: ${(f.err || f.out).split(/\r?\n/).filter(Boolean).pop() ?? "no reason given"}`);
        g(root, ["update-ref", "-d", `refs/remotes/origin/${docsBranch}`]);
      }
      if (!f.ok || !revParse(root, `refs/remotes/origin/${docsBranch}`, gitOpts)) {
        // Nowhere to write: a 1.x repo (docs/ still in the code tree) is migrated first, a 2.x one pushes its docs branch.
        const legacy = !!g(root, ["ls-tree", "--name-only", to, "--", rootCfg.docsDir]).out;
        const fix = legacy ? "migrate --push" : "sync --push";
        return finish("failed", `origin has no ${docsBranch} branch (docsBranch in doc-keeper.json): run .doc-keeper/doc-keeper.bat ${fix} (or doc-keeper.command ${fix}) first`);
      }
    }
    // Draft (1.x): continue origin/doc-keeper/bootstrap when it has doc files the default branch lacks (not merged yet).
    // 2.x drafts go straight to the docs branch: there is nothing to continue.
    const continuing = mode === "draft" && !docsBranch && !!remoteDk && bootstrapContinuable(root, remoteDk, to, rootCfg.docsDir, gitOpts);
    if (mode === "draft" && remoteDk && !docsBranch) log(continuing ? `continuing origin/${dk} (${short(remoteDk)})` : `origin/${dk} (${short(remoteDk)}) is merged: starting again from ${defaultRef}`);
    recordWorktree(state, branch, wt);
    cleanup();
    const patterns = sparsePatterns(root, rootCfg, to, g, docsBranch ? `refs/remotes/origin/${docsBranch}` : null);
    const add = g(root, ["worktree", "add", "--force", "--no-checkout", "-B", dk, wt, continuing ? `origin/${dk}` : to]);
    if (!add.ok) return finish("failed", `git worktree add failed: ${add.err.split(/\r?\n/).pop()}`);
    const sparse = g(wt, ["sparse-checkout", "set", "--no-cone", "--stdin"], { input: patterns.join("\n") + "\n" });
    if (!sparse.ok) return finish("failed", `sparse-checkout failed: ${sparse.err.split(/\r?\n/).pop()}`);
    g(wt, ["checkout"]);
    pullLfs(wt, g, log);
    if (docsBranch) {
      const d = g(root, ["worktree", "add", "--force", "--detach", docs.dir, `refs/remotes/origin/${docsBranch}`]);
      if (!d.ok) return finish("failed", `git worktree add of origin/${docsBranch} at ${rootCfg.docsDir}/ failed: ${d.err.split(/\r?\n/).pop()}`);
      log(`${rootCfg.docsDir}/: origin/${docsBranch} (${short(revParse(docs.dir, "HEAD", gitOpts))}); docs are committed and pushed there`);
    }
    renew();
    if (continuing) {
      const m = g(wt, ["merge", "--no-edit", "--no-verify", defaultRef]);
      if (!m.ok) {
        if (fs.existsSync(path.join(gitDirOf(wt, g), "MERGE_HEAD"))) g(wt, ["merge", "--abort"]);
        log(`merging ${defaultRef} into origin/${dk} failed: ${(m.err || m.out).split(/\r?\n/)[0]}`);
        return finish("failed", `merge or close the drafts PR (${dk}), then run draft ${opts.scenes ? "scene" : opts.summaries ? "summaries" : opts.stale ? "stale" : "all"} again`);
      }
      log(`merged ${defaultRef} (${short(to)})`);
    }
    let rebased = false;
    let conflicts = [];
    let resolvedMerge = false;
    if (remoteDk && !generated && !docsBranch) {
      const results = readJson(stateFile(state, "results", branch), {});
      const base = trailer(root, remoteDk, BASE_TRAILER, gitOpts) ?? results.base ?? null;
      if (base && isAncestor(root, base, to, gitOpts)) {
        const m = g(wt, ["merge", "--no-edit", "--no-verify", remoteDk]);
        if (m.ok) log(`merged origin/${dk} (${short(remoteDk)})`);
        else if (fs.existsSync(path.join(gitDirOf(wt, g), "MERGE_HEAD"))) {
          // The person edited the same docs: their side (<to>) wins, the agent reviews those paths.
          conflicts = resolveMergeForTo(wt, to, g, log);
          const c = g(wt, ["commit", "--no-verify", "-q", "-m", `docs: doc-keeper merge of origin/${dk} (kept ${branch}'s side)`, "-m", `${BASE_TRAILER}: ${to}`]);
          if (!c.ok) {
            g(wt, ["merge", "--abort"]);
            return finish("failed", `merging origin/${dk} conflicted and could not be resolved: ${c.err.split(/\r?\n/)[0]}`);
          }
          resolvedMerge = true;
          log(`merged origin/${dk} (${short(remoteDk)}); ${conflicts.length} conflicted path(s) kept from ${short(to)}: ${conflicts.join(", ")}`);
        } else return finish("failed", `merging origin/${dk} failed: ${m.err.split(/\r?\n/)[0]}`);
      } else rebased = true;
      if (rebased) {
        log(`origin/${dk} was built on ${short(base) || "an unknown base"}, not an ancestor of ${short(to)}: applying only its docs diff`);
        const from3 = base && revParse(root, base, gitOpts) ? base : g(root, ["merge-base", remoteDk, to]).out;
        const diff = g(root, ["diff", "--binary", from3, remoteDk, "--", `${rootCfg.docsDir}/`], { buffer: true });
        if (diff.ok && diff.stdout.length) {
          const a = g(wt, ["apply", "--3way", "--whitespace=nowarn"], { input: diff.stdout });
          if (!a.ok) {
            log(`docs diff not applied: ${a.err.split(/\r?\n/)[0]}`);
            g(wt, ["reset", "-q", "--hard", to]);
            g(wt, ["clean", "-fdq", "--", `${rootCfg.docsDir}/`]);
          }
        }
      }
    }
    // Step 4: graph, Unity edges, work items.
    const cfg = loadConfig(wt);
    renew();
    const graph = runGraphCommand(wt, { ...cfg, graph: rootCfg.graph?.command ? rootCfg.graph : cfg.graph }, {
      env: cleanEnv({ DOC_KEEPER_BACKGROUND: "1" }),
      timeout: remaining(),
    });
    log(graph.message);
    const tracked = [...listTracked(wt).keys()];
    const unity = buildUnityEdges(wt, tracked);
    log(`unity edges: ${unity.edges.length}${unity.lfsIncomplete ? " (incomplete (LFS))" : ""}`);
    // The assets map, built once per job (docs/assets/ is written below, and per draft batch).
    let assetMap = null;
    if (cfg.assets) {
      try {
        assetMap = buildAssetMap(wt, cfg, tracked);
        const s = assetMap.stats;
        log(`assets map: ${s.scenes} scenes, ${s.parsed}/${s.containers} containers, ${s.references} references (${s.guidStrings} by GUID string), ${s.unresolved} unresolved, ${s.unreadable} unreadable (${(s.ms / 1000).toFixed(1)} s)`);
      } catch (e) {
        log(`assets map failed: ${e?.message ?? e}`);
      }
    }
    // Asset roles right after the map, within min(120 s, the job time left - 60 s); partial results past that.
    let roles = null;
    if (assetMap && cfg.trace?.enabled !== false) {
      renew();
      const left = Math.min(120000, deadline - Date.now() - 60000);
      roles = traceRolesSafe(wt, cfg, assetMap, { deadline: Date.now() + Math.max(0, left), log });
    }
    renew();
    if (mode === "refresh") return refreshPush({ root, rootCfg, cfg, wt, docs, dk, to, defaultRef, remoteDk, assetMap, roles, g, gitOpts, ctx, renew, result, finish, log, onProgress: opts.onProgress });
    const items = jobItems(wt, cfg, { from, to, mode, unit: opts.unit, gitOpts });
    const conflictItems = conflicts.filter((p) => !isGenerated(cfg, p));
    const work = mode === "draft" ? { stale: [], affected: [], noCode: [], uncovered: items.uncovered, conflicts: [] } : { ...items, conflicts: conflictItems };
    const count = work.stale.length + work.affected.length + work.noCode.length + work.uncovered.length + work.conflicts.length;
    log(`items: ${work.stale.length} stale, ${work.affected.length} maybe affected, ${work.noCode.length} without code, ${work.uncovered.length} uncovered units, ${work.conflicts.length} merge conflicts`);
    result.base = to;
    if (mode === "draft") {
      // Each batch gets its own timeout: a fresh deadline (remaining() follows it) and a re-armed timer.
      const nextBatch = () => {
        deadline = Date.now() + rootCfg.job.timeoutMinutes * 60000;
        armTimer();
      };
      const staleTip = continuing ? null : remoteDk;
      const scenes = opts.scenes ? sceneItems(cfg, opts.scenes, assetMap, roles) : null;
      // `draft summaries`: the docs of the worktree (after the checkout and the merge) still lacking summary or terms.
      const allSummaries = opts.summaries ? missingSummaries(listDocs(wt, cfg)) : null;
      if (allSummaries) log(`docs without summary or terms: ${allSummaries.length}`);
      // `limit` (upkeep): only the first `limit` units or docs; the run completes when every batch of those is pushed.
      const limited = (list, noun) => {
        if (!list || !Number.isInteger(opts.limit) || opts.limit < 0 || list.length <= opts.limit) return list;
        log(`limited to the first ${opts.limit} of ${list.length} ${noun}`);
        return list.slice(0, opts.limit);
      };
      const summaries = limited(allSummaries, "docs");
      // `draft stale` (upkeep's stale step): the stale and no-code docs of the worktree, minus those waiting in the push job's PR.
      let staleDocs = null;
      if (opts.stale && !scenes && !summaries) {
        const all = [...items.stale, ...items.noCode];
        // 2.x: push jobs write to the docs branch directly, no PR holds docs back.
        const waiting = docsBranch ? { branch: null, docs: new Set() } : pushJobDocs(root, defaultRef.replace(/^origin\//, ""), cfg.docsDir, g, gitOpts);
        const left = all.filter((d) => !waiting.docs.has(d.path));
        log(`stale docs: ${items.stale.length} stale, ${items.noCode.length} without code`);
        if (left.length < all.length) log(`skipped ${all.length - left.length} doc(s) waiting in the ${waiting.branch} PR`);
        staleDocs = limited(left, "docs");
      }
      const uncovered = scenes || summaries || staleDocs ? items.uncovered : limited(items.uncovered, "units");
      return await draftBatches({ root, rootCfg, cfg, state, branch, dk, wt, docs, from, to, defaultRef, items, uncovered, scenes, summaries, staleDocs, env, logger, g, gitOpts, ctx, renew, result, finish, nextBatch, staleTip, continuing, assetMap, roles, onProgress: opts.onProgress });
    }
    // The rebase path and a resolved merge always reach the push (the branch tip must be replaced or pushed).
    const mustPush = rebased || resolvedMerge;
    // Generated docs/assets/ that really changed are committed and pushed even without doc work items (no agent run).
    const assetDocs = safeAssetDocs(wt, cfg, to, assetMap, log, roles);
    const assetsChanged = !!assetDocs && assetDocs.changed.length + assetDocs.removed.length > 0;
    if (assetDocs) log(`asset docs: ${assetDocs.changed.length} written, ${assetDocs.removed.length} removed`);
    if (!count && !mustPush && !assetsChanged) return finish("nothing to do");
    // Step 5: the agent.
    let agentSkipped = null;
    if (count) {
      const choice = chooseAgent(root, rootCfg, env);
      if (!choice) agentSkipped = `no agent CLI on PATH (tried ${(rootCfg.agent ?? []).join(", ") || "none"})`;
      else {
        renew();
        await runAgent(choice, { wt, docs, cfg, state, branch, from, to, work, items, env, logger, g, ctx, renew });
        renew();
      }
      if (agentSkipped && !mustPush && !assetsChanged) return finish("skipped", agentSkipped);
    }
    // Step 6: keep only docs/ changes, then apply docs/.doc-keeper-confirm (hashes match the code that is pushed),
    // regenerate INDEX and ARCHITECTURE.
    revertOutsideDocs(wt, cfg, g, log);
    applyConfirmFile(wt, cfg, log);
    // docs/assets/ before INDEX.md, which links docs/assets/INDEX.md when it exists.
    safeAssetDocs(wt, cfg, to, assetMap, log, roles);
    const overview = writeOverview(wt, cfg, to, gitOpts);
    // Step 7: commit and push doc-keeper/<branch> (2.x: the docs branch).
    const changed = docsChanged(wt, cfg, g, docs);
    if (changed) {
      const subject = mode === "draft" ? `docs: doc-keeper drafts for uncovered units (${short(to)})` : `docs: doc-keeper update for ${branch} (${short(from)}..${short(to)})`;
      const c = commitDocs(docs, g, subject, to);
      if (!c.ok) return finish("failed", `commit failed: ${c.err.split(/\r?\n/)[0]}`);
      result.commit = revParse(docs.dir, "HEAD", gitOpts);
      log(`committed ${short(result.commit)}: ${subject}`);
    }
    if (docsBranch) {
      result.pushed = changed;
      if (changed) {
        renew();
        const p = pushDocsBranch(root, docs, g, gitOpts, log, pushOpts({ wt, cfg, docs, to, g, gitOpts, log, assetMap, roles }));
        if (!p.ok) return finish("failed", p.message);
        result.commit = p.sha;
      }
      result.stale = overview.status.docs.filter((d) => d.state === "stale").length;
      if (agentSkipped) return finish("skipped", agentSkipped);
      return finish(changed ? "ok" : "nothing to do");
    }
    if (!changed && rebased) {
      g(wt, ["reset", "-q", "--hard", to]);
      log(`nothing to keep: doc-keeper/${branch} reset to ${short(to)}`);
    }
    const headNow = revParse(wt, "HEAD", gitOpts);
    const pushing = changed || mustPush;
    if (pushing) {
      renew();
      const ref = `refs/heads/${dk}`;
      if (!ref.startsWith("refs/heads/doc-keeper/")) return finish("failed", "refused to push outside doc-keeper/*");
      const args = ["push", "--no-verify", "origin", `HEAD:${ref}`];
      if (rebased) args.splice(2, 0, `--force-with-lease=${ref}:${remoteDk ?? ""}`);
      const p = g(wt, args);
      if (!p.ok) return finish("failed", `push of ${dk} failed: ${p.err.split(/\r?\n/).filter(Boolean).pop()}`);
      log(`pushed ${dk} (${short(headNow)})${rebased ? " with --force-with-lease" : ""}`);
    }
    result.pushed = !!pushing;
    result.stale = overview.status.docs.filter((d) => d.state === "stale").length;
    if (agentSkipped) return finish("skipped", agentSkipped);
    return finish(pushing ? "ok" : "nothing to do");
  } catch (e) {
    if (ctx.aborted) {
      result.aborted = true;
      return finish("failed", ctx.aborted);
    }
    return finish("failed", `error: ${e?.stack ?? e}`);
  } finally {
    clearTimeout(timer);
    process.removeListener("SIGTERM", onSignal);
    process.removeListener("SIGINT", onSignal);
    try {
      cleanup();
    } catch (e) {
      log(`cleanup failed: ${e.message}`);
    }
    finalize();
  }
}

/** A log function that also passes each line to onProgress (best effort). */
function progressOf(log, onProgress) {
  return (line) => {
    log(line);
    try {
      onProgress?.(line);
    } catch {
      /* progress is best effort */
    }
  };
}

/** The result fields of a mergeOwnPr outcome: merged, and why not (mergeNote). */
const mergeResult = (m) => ({ merged: m.merged, mergeNote: m.merged ? null : m.reason, ...(m.url ? { pr: m.url } : {}) });

/**
 * Refresh steps 5-7: no agent. Writes the generated docs (docs/assets/, INDEX, ARCHITECTURE) into the worktree (at `to`) and
 * pushes one commit on top of `to` to doc-keeper/refresh, replacing an unmerged branch with a lease; then opens the PR when
 * none is open. When nothing changed against `to`, a merged or missing branch is left alone and an unmerged one is reset to
 * `to` (its open PR then has no diff; it is left open). A run that pushed a commit squash-merges its PR (mergeOwnPr).
 */
function refreshPush(c) {
  const { root, cfg, wt, docs, dk, to, defaultRef, remoteDk, g, gitOpts, ctx, renew, result, finish, log } = c;
  const progress = progressOf(log, c.onProgress);
  const ref = `refs/heads/${dk}`;
  if (!ref.startsWith("refs/heads/doc-keeper/")) return finish("failed", "refused to push outside doc-keeper/*");
  result.base = to;
  result.pushed = false;
  const assetDocs = safeAssetDocs(wt, cfg, to, c.assetMap, log, c.roles);
  if (assetDocs) log(`asset docs: ${assetDocs.changed.length} written, ${assetDocs.removed.length} removed`);
  const overview = writeOverview(wt, cfg, to, gitOpts);
  result.stale = overview.status.docs.filter((d) => d.state === "stale").length;
  const changed = docsChanged(wt, cfg, g, docs);
  if (docs.branch) {
    // 2.x: one commit on the docs branch, pushed there (no doc-keeper/refresh branch, no PR).
    if (ctx.aborted) return finish("failed", ctx.aborted);
    if (!changed) return finish("nothing to do", "generated docs are up to date");
    const subject = `${REFRESH_SUBJECT} (${short(to)})`;
    const cm = commitDocs(docs, g, subject, to);
    if (!cm.ok) return finish("failed", `commit failed: ${cm.err.split(/\r?\n/)[0]}`);
    log(`committed ${short(revParse(docs.dir, "HEAD", gitOpts))}: ${subject}`);
    renew();
    const p = pushDocsBranch(root, docs, g, gitOpts, log, pushOpts({ wt, cfg, docs, to, g, gitOpts, log, assetMap: c.assetMap, roles: c.roles }));
    if (!p.ok) return finish("failed", p.message);
    Object.assign(result, { commit: p.sha, pushed: true, merged: true });
    return finish("ok");
  }
  const unmerged = !!remoteDk && !isAncestor(root, remoteDk, to, gitOpts);
  if (unmerged) {
    const subject = g(root, ["log", "-1", "--format=%s", remoteDk]).out;
    if (!subject.startsWith(REFRESH_SUBJECT)) return finish("failed", `origin/${dk} was not made by refresh; merge or delete it first`);
  }
  if (ctx.aborted) return finish("failed", ctx.aborted);
  const lease = remoteDk ? [`--force-with-lease=${ref}:${remoteDk}`] : [];
  if (!changed) {
    if (!unmerged) return finish("nothing to do", "generated docs are up to date");
    renew();
    const p = g(wt, ["push", "--no-verify", ...lease, "origin", `HEAD:${ref}`]);
    if (!p.ok) return finish("failed", `push of ${dk} failed: ${p.err.split(/\r?\n/).filter(Boolean).pop()}`);
    log(`pushed ${dk} (${short(to)}) with --force-with-lease: nothing left to refresh`);
    result.pushed = true;
    result.pr = findOpenPr(root, dk, log)?.url ?? null;
    if (result.pr) progress(`the open refresh PR ${result.pr} has no changes now; it is left open (close it, or a later refresh fills it)`);
    return finish("nothing to do", result.pr ? "generated docs are up to date; the open refresh PR now has no changes" : `generated docs are up to date; ${dk} reset to ${short(to)}`);
  }
  g(wt, ["add", "-A", "--", `${cfg.docsDir}/`]);
  const subject = `${REFRESH_SUBJECT} (${short(to)})`;
  const cm = g(wt, ["commit", "--no-verify", "-q", "-m", subject, "-m", `${BASE_TRAILER}: ${to}`]);
  if (!cm.ok) return finish("failed", `commit failed: ${cm.err.split(/\r?\n/)[0]}`);
  result.commit = revParse(wt, "HEAD", gitOpts);
  log(`committed ${short(result.commit)}: ${subject}`);
  renew();
  const p = g(wt, ["push", "--no-verify", ...lease, "origin", `HEAD:${ref}`]);
  if (!p.ok) return finish("failed", `push of ${dk} failed: ${p.err.split(/\r?\n/).filter(Boolean).pop()}`);
  log(`pushed ${dk} (${short(result.commit)})${lease.length ? " with --force-with-lease" : ""}`);
  result.pushed = true;
  const autoMerge = c.rootCfg.auto?.mergePrs !== false;
  const pr = openPrIfNone(root, prBase(defaultRef), dk, {
    title: "docs: doc-keeper refresh of generated docs",
    body: `The generated docs (INDEX.md, ARCHITECTURE.md, docs/assets/) rebuilt by doc-keeper (cli.mjs refresh); no agent ran. The branch is rebuilt on top of the default branch on every run.${autoMerge ? ` ${AUTO_MERGE_NOTE}` : ""}`,
    fresh: !unmerged,
    log,
  });
  result.pr = pr.url;
  result.prExisted = pr.existed;
  if (autoMerge) Object.assign(result, mergeResult(mergeOwnPr(root, dk, progress)));
  return finish("ok");
}

/**
 * The docs waiting in the push job's PR of the default branch: { branch: "doc-keeper/<def>", docs: Set<path> }. The docs
 * changed on origin/doc-keeper/<def> since its merge base with origin/<def>, only when that branch exists and its tip is
 * not an ancestor of origin/<def> (not merged yet).
 */
function pushJobDocs(root, def, docsDir, g, gitOpts) {
  const branch = `doc-keeper/${def}`;
  const none = { branch, docs: new Set() };
  const tip = g(root, ["ls-remote", "origin", `refs/heads/${branch}`]).out.split(/\s+/)[0];
  if (!tip || ZERO.test(tip)) return none;
  g(root, ["fetch", "--no-tags", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`]);
  if (!revParse(root, tip, gitOpts) || isAncestor(root, tip, `origin/${def}`, gitOpts)) return none;
  const names = g(root, ["-c", "core.quotePath=false", "diff", "--name-only", `origin/${def}...${tip}`, "--", `${docsDir}/`]).out.split(/\r?\n/).filter(Boolean);
  return { branch, docs: new Set(names) };
}

/** Splits list into consecutive chunks of size. */
export const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/**
 * Draft steps 5-7 in batches of draftBatchSize uncovered units: per batch the agent (own timeout), revert outside docs/,
 * confirms, INDEX/ARCHITECTURE, commit and a fast-forward push of doc-keeper/bootstrap (the first push of a branch that
 * replaces a stale, merged one uses --force-with-lease). The PR is opened after the first push unless the job continued an
 * existing branch. The first failed batch (agent error, timeout, abort, no docs change, commit or push failure) is
 * discarded and stops the loop. result.batches = { done, total, units } (units: units drafted so far). With c.scenes
 * (`draft scene`) the work items are scenes instead of units (scene-prompt.md, docs under <docsDir>/scenes/). With
 * c.summaries (`draft summaries`) they are docs lacking summary/terms (summaries-prompt.md): only those two front matter
 * keys of the batch's docs may change (enforced by rejectBeyondSummaries); a batch whose every edit was rejected is
 * skipped and the loop goes on (it counts as not done). With c.staleDocs (`draft stale`, upkeep's stale step) they are
 * stale and no-code docs, given to prompt.md as STALE / NO CODE items with no diff (commit subject STALE_SUBJECT).
 * c.uncovered is the (limited) list of units. When every batch was
 * pushed, the PR is squash-merged (mergeOwnPr, unless auto.mergePrs is false); a partial run leaves it open.
 */
async function draftBatches(c) {
  const { root, rootCfg, cfg, wt, docs, dk, to, defaultRef, items, g, gitOpts, ctx, renew, result, finish, logger } = c;
  const sceneMode = !!c.scenes;
  const summaryMode = !sceneMode && !!c.summaries;
  const staleMode = !sceneMode && !summaryMode && !!c.staleDocs;
  const variant = sceneMode ? "scene" : summaryMode ? "summaries" : staleMode ? "stale" : "all";
  const noun = sceneMode ? "scenes" : summaryMode || staleMode ? "docs" : "units";
  const { log } = logger;
  const progress = progressOf(log, c.onProgress);
  const autoMerge = rootCfg.auto?.mergePrs !== false;
  const units = sceneMode ? c.scenes : summaryMode ? c.summaries : staleMode ? c.staleDocs : c.uncovered;
  const staleDiffstat = `Stale docs on ${prBase(defaultRef)}: compare each doc to its current code (no diff is available)`;
  const batches = chunks(units, rootCfg.draftBatchSize);
  result.batches = { done: 0, total: batches.length, units: 0 };
  result.pr = docs.branch ? null : dk;
  result.pushed = false;
  if (!batches.length) return finish("nothing to do");
  const choice = chooseAgent(root, rootCfg, c.env);
  if (!choice) return finish("skipped", `no agent CLI on PATH (tried ${(rootCfg.agent ?? []).join(", ") || "none"})`);
  const ref = `refs/heads/${dk}`;
  if (!ref.startsWith("refs/heads/doc-keeper/")) return finish("failed", "refused to push outside doc-keeper/*");
  let overview = null;
  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i];
    const label = `batch ${i + 1}/${batches.length}: ${batch.length} ${noun}`;
    if (ctx.aborted) break;
    c.nextBatch();
    const before = revParse(docs.dir, "HEAD", gitOpts);
    // Undoes the batch: its docs (and in 1.x the code worktree, the same checkout).
    const discard = () => {
      g(docs.dir, ["reset", "-q", "--hard", before], { timeout: 120000 });
      g(docs.dir, ["clean", "-fdq", "--", docs.spec], { timeout: 120000 });
    };
    try {
      renew();
      const none = { stale: [], affected: [], noCode: [], uncovered: [], conflicts: [] };
      const work = sceneMode
        ? { ...none, scenes: batch }
        : summaryMode
          ? { ...none, summaries: batch }
          : staleMode
            ? { ...none, stale: batch.filter((d) => d.state === "stale"), noCode: batch.filter((d) => d.state === "no code"), diffstat: staleDiffstat }
            : { ...none, uncovered: batch };
      // Scene docs read the generated docs/assets/<slug>.md, so it is written before the agent runs.
      if (sceneMode) safeAssetDocs(wt, cfg, to, c.assetMap, log, c.roles);
      await runAgent(choice, { wt, docs, cfg, state: c.state, branch: c.branch, from: c.from, to, work, items, env: c.env, logger, g, ctx, renew });
      renew();
      if (ctx.aborted) throw new Error(ctx.aborted);
      revertOutsideDocs(wt, cfg, g, log);
      const rejected = summaryMode ? rejectBeyondSummaries(wt, cfg, batch, g, log, docs) : 0;
      if (!summaryMode) applyConfirmFile(wt, cfg, log);
      // A batch counts only when the agent wrote docs (INDEX/ARCHITECTURE alone are not drafts).
      const wrote = docsStatus(docs, g).some((e) => !isGenerated(cfg, e.path));
      if (!wrote && rejected) {
        progress(`batch ${i + 1}: every edit rejected`);
        discard();
        continue;
      }
      if (!wrote) throw new Error("the agent changed no docs");
      safeAssetDocs(wt, cfg, to, c.assetMap, log, c.roles);
      overview = writeOverview(wt, cfg, to, gitOpts);
      const subject = `${staleMode ? STALE_SUBJECT : `docs: doc-keeper ${sceneMode ? "scene docs" : summaryMode ? "summaries and terms" : "drafts for uncovered units"}`} (${short(to)}, batch ${i + 1}/${batches.length})`;
      const cm = commitDocs(docs, g, subject, to);
      if (!cm.ok) throw new Error(`commit failed: ${cm.err.split(/\r?\n/)[0]}`);
      result.commit = revParse(docs.dir, "HEAD", gitOpts);
      log(`committed ${short(result.commit)}: ${subject}`);
      renew();
      if (docs.branch) {
        // 2.x: straight onto the docs branch (no PR); a batch counts once it is on origin/<docsBranch>.
        const p = pushDocsBranch(root, docs, g, gitOpts, log, pushOpts({ wt, cfg, docs, to, g, gitOpts, log, assetMap: c.assetMap, roles: c.roles }));
        if (!p.ok) throw new Error(p.message);
        result.commit = p.sha;
        result.pushed = true;
        result.batches.done++;
        result.batches.units += batch.length;
        progress(`${label} … pushed`);
        continue;
      }
      // Only the first push may replace a stale (merged) branch; every other push is a fast-forward.
      const lease = !result.pushed && c.staleTip;
      const args = ["push", "--no-verify", "origin", `HEAD:${ref}`];
      if (lease) args.splice(2, 0, `--force-with-lease=${ref}:${c.staleTip}`);
      const p = g(wt, args);
      if (!p.ok) throw new Error(`push of ${dk} failed: ${p.err.split(/\r?\n/).filter(Boolean).pop()}`);
      log(`pushed ${dk} (${short(result.commit)})${lease ? " with --force-with-lease" : ""}`);
      const first = !result.pushed;
      result.pushed = true;
      result.batches.done++;
      result.batches.units += batch.length;
      progress(`${label} … pushed`);
      if (first && !c.continuing) {
        log(`opening PR for ${dk}`);
        result.pr = openDraftPr(root, defaultRef, dk, log, variant, autoMerge);
      }
    } catch (e) {
      const why = ctx.aborted ?? e?.message ?? String(e);
      progress(`${label} … failed (${why})`);
      discard();
      break;
    }
  }
  if (ctx.aborted) result.aborted = true;
  if (overview) result.stale = overview.status.docs.filter((d) => d.state === "stale").length;
  const { done, total } = result.batches;
  if (done === total) {
    // Every batch of the (limited) list is pushed: the PR merges itself (2.x: already on the docs branch).
    if (docs.branch) result.merged = result.pushed;
    else if (autoMerge) Object.assign(result, mergeResult(mergeOwnPr(root, dk, progress)));
    return finish("ok");
  }
  const cause = typeof ctx.aborted === "string" ? `${ctx.aborted}; ` : "";
  return finish("failed", `${cause}drafted ${result.batches.units} of ${units.length} ${noun} in ${done} batches; run draft ${variant} again to continue`);
}

/** The docs (listDocs records) lacking `summary` or `terms`. */
export function missingSummaries(docs) {
  return docs.filter((d) => !d.summary || !d.terms.length);
}

const withoutSummaryKeys = ({ summary, terms, ...rest }) => JSON.stringify(Object.entries(rest).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));

/**
 * `draft summaries`, after a batch: first every changed or untracked path under docsDir outside the batch (generated
 * files excepted) is reverted or deleted ("rejected: outside the batch"); then every doc of the batch whose change goes
 * beyond its `summary` and `terms` front matter keys (body or any other key, compared after parsing) is checked out again
 * ("rejected: changed more than summary/terms"). Returns the number of rejected paths.
 */
export function rejectBeyondSummaries(wt, cfg, batch, g, log, docs = docsRepoOf(wt, cfg)) {
  const inBatch = new Set(batch.map((d) => d.path));
  g(docs.dir, ["reset", "-q", "HEAD", "--", docs.spec]);
  const restore = (p) => {
    if (g(docs.dir, ["cat-file", "-e", `HEAD:${docs.git(p)}`]).ok) g(docs.dir, ["checkout", "HEAD", "--", docs.git(p)]);
    else fs.rmSync(path.join(wt, p), { recursive: true, force: true });
  };
  let rejected = 0;
  const entries = docsStatus(docs, g);
  for (const e of entries) {
    if (inBatch.has(e.path) || isGenerated(cfg, e.path)) continue;
    if (e.xy === "??") fs.rmSync(path.join(wt, e.path), { recursive: true, force: true });
    else restore(e.path);
    log(`${e.path}: rejected: outside the batch`);
    rejected++;
  }
  for (const p of [...inBatch].sort()) {
    const head = g(docs.dir, ["show", `HEAD:${docs.git(p)}`]);
    let now = null;
    try {
      now = fs.readFileSync(path.join(wt, p), "utf8");
    } catch {
      now = null;
    }
    if (head.ok && now === head.stdout) continue;
    const a = parse(head.ok ? head.stdout : "");
    const b = now === null ? null : parse(now);
    if (head.ok && b?.hasFrontMatter && a.body === b.body && withoutSummaryKeys(a.data) === withoutSummaryKeys(b.data)) continue;
    restore(p);
    log(`${p}: rejected: changed more than summary/terms`);
    rejected++;
  }
  return rejected;
}

/** The kit version (kit/VERSION), "?" when it cannot be read. */
export function readVersion() {
  try {
    return fs.readFileSync(path.join(KIT, "VERSION"), "utf8").trim();
  } catch {
    return "?";
  }
}

const gitDirOf = (wt, g) => path.resolve(wt, g(wt, ["rev-parse", "--git-dir"]).out || ".git");

/** Step 2: waits until origin/<branch> is `to` or contains it; polls every job.pollSeconds. */
async function waitForPush(root, branch, to, cfg, g, log, delayFirst) {
  const end = Date.now() + cfg.job.waitForPushMinutes * 60000;
  const poll = Math.max(0.2, Number(cfg.job.pollSeconds) || 5) * 1000;
  if (delayFirst) await sleep(poll);
  for (;;) {
    const head = g(root, ["ls-remote", "origin", `refs/heads/${branch}`]).out.split(/\s+/)[0];
    if (head === to) return true;
    if (head && !ZERO.test(head)) {
      g(root, ["fetch", "--no-tags", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`]);
      if (isAncestor(root, to, head, { env: cleanEnv() })) {
        log(`origin/${branch} is at ${short(head)}, which contains ${short(to)}`);
        return true;
      }
    }
    if (Date.now() + poll > end) return false;
    await sleep(poll);
  }
}

/** Removes a leftover worktree at wt (registered or only on disk). */
export function cleanupWorktree(root, wt, g, log = () => {}) {
  const list = g(root, ["worktree", "list", "--porcelain"]).out.split(/\r?\n/);
  const registered = list.some((l) => l.startsWith("worktree ") && samePath(l.slice(9), wt));
  if (!registered && !fs.existsSync(wt)) return;
  if (registered) g(root, ["worktree", "remove", "--force", "--force", wt]);
  fs.rmSync(wt, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  g(root, ["worktree", "prune"]);
  log(`removed worktree ${wt}`);
}

/**
 * The sparse-checkout patterns: fixed Unity/code patterns, doc-keeper files, unit folders, every doc's code globs. The docs
 * are read from `to`, or with docsRef (2.x) from that docs branch ref, whose tree is rooted at docsDir; docs/ itself is then
 * not checked out of the code branch (the docs branch worktree goes there).
 */
export function sparsePatterns(root, cfg, to, g, docsRef = null) {
  const out = new Set([...SPARSE_FIXED, ...CODE_EXT, ...(docsRef ? [] : [`/${cfg.docsDir}/`]), "/.doc-keeper/", "/doc-keeper.json", "/.graphifyignore", "/.gitignore", ".gitattributes"]);
  for (const u of Array.isArray(cfg.units) ? cfg.units : []) if (!globError(u)) out.add(`/${u.replace(/\/+$/, "")}/`);
  out.add("/src/");
  out.add("/scripts/");
  const listed = docsRef
    ? g(root, ["-c", "core.quotePath=false", "ls-tree", "-r", "--name-only", docsRef]).out.split(/\r?\n/).filter(Boolean).map((p) => ({ rel: `${cfg.docsDir}/${p}`, spec: `${docsRef}:${p}` }))
    : g(root, ["ls-tree", "-r", "--name-only", to, "--", `${cfg.docsDir}/`]).out.split(/\r?\n/).map((p) => ({ rel: p, spec: `${to}:${p}` }));
  const docs = listed.filter((d) => d.rel.endsWith(".md") && !isGenerated(cfg, d.rel));
  for (const doc of docs) {
    const text = g(root, ["show", doc.spec]).stdout;
    const code = parse(text).data.code;
    for (const glob of Array.isArray(code) ? code : code ? [code] : []) if (!globError(String(glob))) out.add(`/${glob}`);
  }
  return [...out];
}

/** git lfs pull of the Unity assets when any of them is in LFS; otherwise nothing. */
function pullLfs(wt, g, log) {
  const assets = g(wt, ["ls-files"]).out.split(/\r?\n/).filter((f) => LFS_EXT.test(f));
  if (!lfsPaths(wt, assets).size) return;
  if (!g(wt, ["lfs", "version"]).ok) {
    log("git lfs is not installed: the Unity section of ARCHITECTURE.md is incomplete (LFS)");
    return;
  }
  const r = g(wt, ["lfs", "pull", "--include", LFS_INCLUDE]);
  log(r.ok ? "git lfs pull done" : `git lfs pull failed: ${r.err.split(/\r?\n/).pop()}`);
}

/** writeAssetDocs that never fails the job: null (no change) without a map or on an error, which is logged. */
function safeAssetDocs(wt, cfg, to, map, log, roles = null) {
  if (!map) return null;
  try {
    return writeAssetDocs(wt, cfg, to, { map, roles });
  } catch (e) {
    log(`asset docs failed: ${e?.message ?? e}`);
    return null;
  }
}

function itemLines(work) {
  const lines = [];
  for (const d of work.stale) lines.push(`- STALE ${d.path}: its code (${d.code.join(", ")}) changed since it was checked.`);
  for (const d of work.affected) lines.push(`- MAYBE AFFECTED ${d.path}: code it covers (${d.code.join(", ")}) uses or is used by changed code. Update it if the change matters; confirm only if you edited it.`);
  for (const d of work.noCode) lines.push(`- NO CODE ${d.path}: its globs (${d.code.join(", ")}) match no files.`);
  for (const u of work.uncovered) lines.push(`- UNCOVERED UNIT ${u.glob} (${u.files.length} files): no doc covers it.`);
  for (const s of work.scenes ?? []) lines.push(`- SCENE ${s.scene}: write ${s.doc} (generated assets file: ${s.assetsDoc}).`);
  for (const d of work.summaries ?? []) lines.push(`- FILL ${d.path}: ${[!d.summary && "summary", !d.terms.length && "terms"].filter(Boolean).join(" and ")} missing; code: ${d.code.length ? d.code.join(", ") : "none"}.`);
  for (const p of work.conflicts ?? []) lines.push(`- MERGE CONFLICT ${p}: the developer edited this doc while doc-keeper also updated it; the developer's version was kept. Check it against the code; update and confirm it only if the code needs it.`);
  return lines.join("\n") || "- none";
}

/**
 * Step 3, a conflicted merge whose base is an ancestor of <to>: every conflicted path takes <to>'s side (checked out from
 * <to>, or removed when <to> has no such path). Returns the conflicted paths.
 */
export function resolveMergeForTo(wt, to, g, log = () => {}) {
  const paths = g(wt, ["diff", "--name-only", "--diff-filter=U"]).out.split(/\r?\n/).filter(Boolean);
  for (const p of paths) {
    if (g(wt, ["cat-file", "-e", `${to}:${p}`]).ok) g(wt, ["checkout", to, "--", p]);
    else {
      g(wt, ["rm", "-q", "--cached", "--ignore-unmatch", "--", p]);
      fs.rmSync(path.join(wt, p), { force: true });
    }
  }
  if (paths.length) log(`conflicts resolved to ${short(to)}: ${paths.join(", ")}`);
  return paths;
}

/**
 * Step 5: writes the prompt and runs the agent in the worktree (output to the job log), asynchronously, renewing the
 * branch lock every minute. ctx.agent holds the running child so a timeout can kill its tree; after an abort it throws.
 */
async function runAgent(choice, { wt, docs = null, cfg, state, branch, from, to, work, items, env, logger, g, ctx, renew }) {
  const template = fs.readFileSync(path.join(KIT, "templates", work.scenes?.length ? "scene-prompt.md" : work.summaries?.length ? "summaries-prompt.md" : "prompt.md"), "utf8");
  const stat = g(wt, ["diff", "--stat=120", from, to]).out.split(/\r?\n/);
  const changedList = items.changed.slice(0, 300).map((f) => `- ${f.status} ${f.path}`);
  if (items.changed.length > 300) changedList.push(`- … and ${items.changed.length - 300} more`);
  const confirmHow = choice.tpl.cli === false
    ? `- You cannot run commands. To confirm a doc, add a line \`confirm <doc>\` to \`${cfg.docsDir}/${CONFIRM_FILE}\`; to mark one obsolete, add \`obsolete <doc> <superseding doc>\`. One line per doc; doc-keeper applies them after you finish.`
    : `- Confirm a doc with \`node .doc-keeper/cli.mjs confirm <doc>\`; mark one obsolete with \`node .doc-keeper/cli.mjs obsolete <doc> --by <doc>\`; \`node .doc-keeper/cli.mjs status\` lists the state of every doc.`;
  const values = {
    branch,
    range: `${short(from)}..${short(to)}`,
    docsDir: cfg.docsDir,
    diffstat: work.diffstat ?? (stat.length > 60 ? [...stat.slice(0, 59), stat.at(-1)].join("\n") : stat.join("\n") || "(no code diff)"),
    changed: changedList.join("\n") || "- none",
    items: itemLines(work),
    scenes: sceneBlocks(work.scenes ?? []),
    confirmHow,
  };
  const prompt = template.replace(/\{\{(\w+)\}\}/g, (m, k) => values[k] ?? m);
  const base = logger.file.replace(/\.log$/, "");
  const promptFile = `${base}.prompt.md`;
  const settingsFile = path.join(state, "jobs", "claude-settings.json");
  fs.writeFileSync(promptFile, prompt);
  fs.writeFileSync(settingsFile, JSON.stringify({ disableAllHooks: true }) + "\n");
  const { args, input } = agentArgs(choice.tpl, { prompt, promptFile, settingsFile });
  logger.log(`agent ${choice.name}: ${choice.resolved.file} (${args.length} args)`);
  const headBefore = g(wt, ["rev-parse", "HEAD"]).out;
  const docsGit = docs && docs.dir !== wt ? docs.dir : null;
  const docsBefore = docsGit ? g(docsGit, ["rev-parse", "HEAD"]).out : null;
  let r;
  let interval = null;
  try {
    const child = spawnResolvedAsync(choice.resolved, args, {
      cwd: wt,
      env,
      stdio: [input === undefined ? "ignore" : "pipe", logger.fd, logger.fd],
    });
    const exited = new Promise((resolve) => {
      child.once("error", (error) => resolve({ status: null, error }));
      child.once("exit", (status, signal) => resolve({ status, signal }));
    });
    if (input !== undefined) {
      child.stdin.on("error", () => {});
      child.stdin.end(input);
    }
    ctx.agent = { child, exited };
    interval = setInterval(renew, LOCK_RENEW_MS);
    r = await exited;
  } catch (e) {
    r = { status: null, error: e };
  } finally {
    clearInterval(interval);
    ctx.agent = null;
  }
  logger.log(`agent exited: ${r.error ? r.error.message : r.signal ? `signal ${r.signal}` : `code ${r.status}`}`);
  if (ctx.aborted) throw new Error(ctx.aborted);
  const headAfter = g(wt, ["rev-parse", "HEAD"]).out;
  if (headAfter !== headBefore) {
    g(wt, ["reset", "-q", "--soft", headBefore]);
    logger.log("the agent committed: its commits were folded back into the working tree");
  }
  if (docsGit && g(docsGit, ["rev-parse", "HEAD"]).out !== docsBefore) {
    g(docsGit, ["reset", "-q", "--soft", docsBefore]);
    logger.log(`the agent committed on the docs branch: its commits were folded back into ${cfg.docsDir}/`);
  }
}

/** Applies docs/.doc-keeper-confirm (agents without cli.mjs access), then deletes it. */
export function applyConfirmFile(wt, cfg, log) {
  const file = path.join(wt, cfg.docsDir, CONFIRM_FILE);
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/).filter(Boolean);
    if (!parts.length || parts[0].startsWith("#")) continue;
    try {
      if (parts[0] === "confirm" && parts[1]) log(`confirmed ${confirmDoc(wt, cfg, parts[1]).path}`);
      else if (parts[0] === "obsolete" && parts[1] && parts[2]) log(`marked ${obsoleteDoc(wt, cfg, parts[1], parts[2]).path} obsolete`);
      else log(`${CONFIRM_FILE}: ignored line "${line.trim()}"`);
    } catch (e) {
      log(`${CONFIRM_FILE}: ${e instanceof DocError ? e.message : e}`);
    }
  }
  fs.rmSync(file, { force: true });
}

/** Parses `git status --porcelain=v1 -z` into [{ xy, path }]. */
function statusEntries(out) {
  const parts = String(out).split("\0");
  const list = [];
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (e.length < 4) continue;
    const xy = e.slice(0, 2);
    list.push({ xy, path: e.slice(3) });
    if (xy[0] === "R" || xy[0] === "C") i++;
  }
  return list;
}

/**
 * Where the docs of a job worktree live in git. 1.x (no cfg.docsBranch): the worktree itself, pathspec `<docsDir>/`.
 * 2.x: the docs branch worktree at `<wt>/<docsDir>` (the code branch ignores docs/), whose tree is rooted at docsDir,
 * pathspec `.`. Paths given and returned stay `<docsDir>/…` (relative to wt); `git(p)` is the path in the docs tree.
 * { dir, spec, branch (the docs branch or null), git(p), rel(gitPath) }.
 */
export function docsRepoOf(wt, cfg) {
  if (!cfg.docsBranch) return { dir: wt, spec: `${cfg.docsDir}/`, branch: null, git: (p) => p, rel: (p) => p };
  const prefix = `${cfg.docsDir}/`;
  return {
    dir: path.join(wt, cfg.docsDir),
    spec: ".",
    branch: cfg.docsBranch,
    git: (p) => (p.startsWith(prefix) ? p.slice(prefix.length) : p),
    rel: (p) => prefix + p,
  };
}

/** The changed and untracked docs as [{ xy, path }] (paths `<docsDir>/…`). */
function docsStatus(docs, g) {
  const out = g(docs.dir, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", docs.spec]).stdout;
  return statusEntries(out).map((e) => ({ ...e, path: docs.rel(e.path) }));
}

/** The pushDocsBranch options of a job: generated paths, and their regeneration for `to` after a rebase. */
function pushOpts({ wt, cfg, docs, to, g, gitOpts, log, assetMap, roles }) {
  return {
    to,
    isGenerated: (p) => isGenerated(cfg, p),
    regenerate: () => {
      safeAssetDocs(wt, cfg, to, assetMap, log, roles);
      writeOverview(wt, cfg, to, gitOpts);
      return docsChanged(wt, cfg, g, docs);
    },
  };
}

/** Stages every docs change and commits it (subject + base trailer, no hooks). Returns the git result. */
function commitDocs(docs, g, subject, to) {
  g(docs.dir, ["add", "-A", "--", docs.spec]);
  return g(docs.dir, ["commit", "--no-verify", "-q", "-m", subject, "-m", `${BASE_TRAILER}: ${to}`]);
}

/**
 * 2.x: pushes the docs worktree HEAD to origin/<docsBranch> (a fast-forward, like `sync --push`). When origin moved on: fetch,
 * rebase the job's commits onto it, push again (at most 3 attempts; never a force). Conflicts in generated files (INDEX.md,
 * ARCHITECTURE.md, assets/**: `o.isGenerated`, paths `<docsDir>/…`) take origin's side; after such a rebase
 * `o.regenerate()` rewrites them for this job and returns whether docs changed, which is committed as one more commit
 * (`o.subject`, `o.to`). A conflict in any other doc aborts the rebase. Returns { ok, sha, message }.
 */
export function pushDocsBranch(root, docs, g, gitOpts, log = () => {}, o = {}) {
  const ref = `refs/heads/${docs.branch}`;
  const tracking = `refs/remotes/origin/${docs.branch}`;
  const isGen = o.isGenerated ?? (() => false);
  const why = (r) => (r.err || r.out).split(/\r?\n/).filter(Boolean).pop() ?? "no reason given";
  const push = () => g(docs.dir, ["push", "--no-verify", "origin", `HEAD:${ref}`]);
  const fail = (message) => ({ ok: false, sha: null, message });
  for (let attempt = 1; ; attempt++) {
    const p = push();
    if (p.ok) break;
    if (attempt >= 3) return fail(`push of ${docs.branch} failed: ${why(p)}`);
    log(`push of ${docs.branch} rejected (${why(p)}): rebasing onto origin/${docs.branch}`);
    const f = g(root, ["fetch", "--no-tags", "origin", `+${ref}:${tracking}`]);
    if (!f.ok) return fail(`push of ${docs.branch} failed: ${why(p)}; fetch of origin/${docs.branch} failed: ${why(f)}`);
    let rb = g(docs.dir, ["rebase", "-q", tracking]);
    let tookUpstream = false;
    // Each replayed commit that conflicts only in generated files: take origin's version and go on.
    for (let step = 0; !rb.ok && step < 1000; step++) {
      const conflicted = g(docs.dir, ["-c", "core.quotePath=false", "diff", "--name-only", "--diff-filter=U"]).out.split(/\r?\n/).filter(Boolean);
      const gd = gitDirOf(docs.dir, g);
      const rebasing = fs.existsSync(path.join(gd, "rebase-merge")) || fs.existsSync(path.join(gd, "rebase-apply"));
      // A replayed commit left empty by taking origin's generated files: drop it.
      if (!conflicted.length && rebasing && g(docs.dir, ["diff", "--cached", "--quiet"]).ok) {
        rb = g(docs.dir, ["rebase", "--skip"]);
        continue;
      }
      if (!conflicted.length || !conflicted.every((p) => isGen(docs.rel(p)))) {
        g(docs.dir, ["rebase", "--abort"]);
        const named = conflicted.length ? `conflict in ${conflicted.map(docs.rel).join(", ")}` : why(rb);
        return fail(`push of ${docs.branch} failed and rebasing onto origin/${docs.branch} failed: ${named}`);
      }
      for (const p of conflicted) {
        // during a rebase "ours" (stage 2) is the upstream side
        if (g(docs.dir, ["cat-file", "-e", `:2:${p}`]).ok) {
          g(docs.dir, ["checkout", "--ours", "--", p]);
          g(docs.dir, ["add", "--", p]);
        } else g(docs.dir, ["rm", "-q", "--", p]);
      }
      tookUpstream = true;
      log(`rebase: took origin/${docs.branch}'s ${conflicted.map(docs.rel).join(", ")}`);
      rb = g(docs.dir, ["-c", "core.editor=true", "rebase", "--continue"]);
    }
    if (!rb.ok) {
      g(docs.dir, ["rebase", "--abort"]);
      return fail(`push of ${docs.branch} failed and rebasing onto origin/${docs.branch} failed: ${why(rb)}`);
    }
    if (tookUpstream && o.regenerate && o.regenerate()) {
      const c = commitDocs(docs, g, o.subject ?? REGEN_SUBJECT, o.to ?? "");
      if (!c.ok) return fail(`commit of the regenerated docs failed: ${why(c)}`);
      log("regenerated the generated docs after the rebase");
    }
  }
  const sha = revParse(docs.dir, "HEAD", gitOpts);
  log(`pushed ${docs.branch} (${short(sha)})`);
  return { ok: true, sha, message: null };
}

/** Step 6: undoes every change outside docs/ (graphify-out/ stays: it is never committed). */
export function revertOutsideDocs(wt, cfg, g, log) {
  const keep = (p) => p.startsWith(`${cfg.docsDir}/`) || p.startsWith("graphify-out/");
  const outside = statusEntries(g(wt, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]).stdout).filter((e) => !keep(e.path));
  if (!outside.length) return;
  const tracked = outside.filter((e) => e.xy !== "??").map((e) => e.path);
  if (tracked.length) g(wt, ["reset", "-q", "HEAD", "--pathspec-from-file=-", "--pathspec-file-nul"], { input: tracked.join("\0") });
  const after = statusEntries(g(wt, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]).stdout).filter((e) => !keep(e.path));
  const restore = after.filter((e) => e.xy !== "??").map((e) => e.path);
  if (restore.length) g(wt, ["checkout", "HEAD", "--pathspec-from-file=-", "--pathspec-file-nul"], { input: restore.join("\0") });
  for (const e of after.filter((x) => x.xy === "??")) fs.rmSync(path.join(wt, e.path), { recursive: true, force: true });
  log(`reverted ${outside.length} change(s) outside ${cfg.docsDir}/: ${outside.slice(0, 5).map((e) => e.path).join(", ")}${outside.length > 5 ? ", …" : ""}`);
}

/** Step 7: did docs/ change beyond the source sha lines of the generated files? */
export function docsChanged(wt, cfg, g, docs = docsRepoOf(wt, cfg)) {
  const entries = docsStatus(docs, g);
  for (const e of entries) {
    if (!isGenerated(cfg, e.path)) return true;
    const head = g(docs.dir, ["show", `HEAD:${docs.git(e.path)}`]);
    let now = "";
    try {
      now = fs.readFileSync(path.join(wt, e.path), "utf8");
    } catch {
      return true;
    }
    if (!head.ok || withoutSource(head.stdout) !== withoutSource(now)) return true;
  }
  return false;
}

/** The GitHub "owner/repo" of a remote URL (https:// or git@), or null. */
export function githubRepo(url) {
  const m = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(String(url).trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

/**
 * The GitHub "owner/repo" of origin: DOC_KEEPER_GITHUB_REPO when set (tests point it at a fixture with a local bare
 * remote), else githubRepo(<origin url>); null when origin is not on GitHub.
 */
export function originRepo(root) {
  const forced = String(process.env.DOC_KEEPER_GITHUB_REPO ?? "").trim();
  if (/^[^/\s]+\/[^/\s]+$/.test(forced)) return forced;
  return githubRepo(git(root, ["remote", "get-url", "origin"]).out);
}

const lastLine = (s) => String(s ?? "").trim().split(/\r?\n/).filter(Boolean).pop() ?? "";

/**
 * Opens a PR for head into base with gh (GitHub origin): { title, body } or, with fill, the commit messages. Returns the PR
 * URL, else the compare URL (gh missing or failed; the failure goes to log), else the branch name (no GitHub origin).
 */
export function openPr(root, base, head, { title, body, fill = false, log = () => {} } = {}) {
  const repo = originRepo(root);
  if (!repo) return head;
  const gh = resolveCommand("gh");
  if (gh) {
    const args = ["pr", "create", "--head", head, "--base", base, ...(fill ? ["--fill"] : ["--title", title, "--body", body])];
    const r = spawnResolved(gh, args, { cwd: root, encoding: "utf8", env: cleanEnv() });
    const url = String(r.stdout ?? "").trim().split(/\r?\n/).pop();
    if (r.status === 0 && url) return url;
    log(`gh pr create failed: ${lastLine(r.stderr)}`);
  }
  return `https://github.com/${repo}/compare/${base}...${head}?expand=1`;
}

/** The branch name of a default ref ("origin/main" -> "main"). */
const prBase = (defaultRef) => String(defaultRef ?? "origin/main").replace(/^origin\//, "");

/** The open PR of head as { url, number } (GitHub origin and gh only), or null (none, no gh, gh failed, no GitHub origin). */
export function findOpenPr(root, head, log = () => {}) {
  if (!originRepo(root)) return null;
  const gh = resolveCommand("gh");
  if (!gh) return null;
  const r = spawnResolved(gh, ["pr", "list", "--head", head, "--state", "open", "--json", "url,number"], { cwd: root, encoding: "utf8", env: cleanEnv(), timeout: 120000 });
  if (r.status !== 0) {
    log(`gh pr list failed: ${lastLine(r.stderr)}`);
    return null;
  }
  try {
    const pr = JSON.parse(String(r.stdout ?? "").trim() || "[]")[0];
    return pr?.url ? { url: String(pr.url), number: Number(pr.number) || null } : null;
  } catch {
    log(`gh pr list: unreadable answer`);
    return null;
  }
}

/**
 * Opens a PR for head unless one is open: { url, existed: true } for an open PR, else { url: openPr(...), existed: false }.
 * Without a GitHub origin the open PR cannot be asked: `fresh` (the branch was missing or merged) opens, else it reports an
 * open PR with no url. A GitHub origin where gh is missing or failed always calls openPr (the compare URL).
 */
export function openPrIfNone(root, base, head, { title, body, fresh = true, log = () => {} } = {}) {
  if (!originRepo(root) && !fresh) return { url: null, existed: true };
  const open = findOpenPr(root, head, log);
  if (open) return { url: open.url, existed: true };
  return { url: openPr(root, base, head, { title, body, log }), existed: false };
}

/** The branches mergeOwnPr may merge and delete. */
const OWN_BRANCHES = new Set([`doc-keeper/${BOOTSTRAP}`, `doc-keeper/${REFRESH}`]);

/**
 * Squash-merges the open PR of head (doc-keeper/bootstrap or doc-keeper/refresh) through the GitHub REST API, then deletes
 * the remote branch (git push --delete; never `gh pr merge --delete-branch`, which switches the person's checkout). A failed
 * delete is fine when the branch is gone anyway (GitHub deleted it). Every message goes to log. Returns { merged, url,
 * reason }: merged false with skipped true when there is no GitHub origin, no gh or no open PR; merged false with the
 * reason when GitHub refused (the PR stays open).
 */
export function mergeOwnPr(root, head, log = () => {}) {
  const skip = (reason) => {
    log(`auto-merge skipped: ${reason}`);
    return { merged: false, skipped: true, url: null, reason };
  };
  if (!OWN_BRANCHES.has(head)) return skip(`${head} is not a doc-keeper branch`);
  const repo = originRepo(root);
  if (!repo) return skip("origin is not on GitHub");
  const gh = resolveCommand("gh");
  if (!gh) return skip("gh (GitHub CLI) not found");
  const pr = findOpenPr(root, head, log);
  if (!pr?.number) return skip(`no open PR for ${head}`);
  const r = spawnResolved(gh, ["api", "-X", "PUT", `repos/${repo}/pulls/${pr.number}/merge`, "-f", "merge_method=squash"], { cwd: root, encoding: "utf8", env: cleanEnv(), timeout: 120000 });
  if (r.status !== 0) {
    const reason = r.error || r.status === null ? "gh timed out" : lastLine(r.stderr) || lastLine(r.stdout) || `gh exited with ${r.status}`;
    log(`PR ${pr.url} left open: ${reason}`);
    return { merged: false, url: pr.url, reason };
  }
  log(`squash-merged PR ${pr.url}`);
  const env = cleanEnv({ DOC_KEEPER_BACKGROUND: "1" });
  const del = git(root, ["push", "--no-verify", "origin", "--delete", head], { env, timeout: 120000 });
  if (del.ok) log(`deleted origin/${head}`);
  else {
    const left = git(root, ["ls-remote", "origin", `refs/heads/${head}`], { env, timeout: 120000 });
    if (left.ok && !left.out) {
      git(root, ["update-ref", "-d", `refs/remotes/origin/${head}`], { env });
      log(`origin/${head} is already deleted`);
    } else log(`branch delete failed: ${lastLine(del.err) || "no reason given"}`);
  }
  return { merged: true, url: pr.url, reason: null };
}

/** What the PR bodies and the menu say when the PRs merge themselves. */
export const AUTO_MERGE_NOTE = "doc-keeper squash-merges this PR when its run completes (set auto.mergePrs to false in doc-keeper.json to turn this off).";

/** Draft: opens the PR of the drafts branch (see openPr); variant "all", "scene", "summaries" or "stale". */
function openDraftPr(root, defaultRef, dk, log, variant = "all", autoMerge = false) {
  const base = prBase(defaultRef);
  const review = autoMerge ? AUTO_MERGE_NOTE : "Review and edit before merging.";
  if (variant === "stale") {
    return openPr(root, base, dk, {
      title: STALE_SUBJECT,
      body: `Docs whose code changed since they were confirmed (stale), and docs whose code globs match no files, updated by doc-keeper against the current code of ${base} (cli.mjs draft stale). ${review}`,
      log,
    });
  }
  if (variant === "summaries") {
    return openPr(root, base, dk, {
      title: "docs: doc-keeper summaries and terms",
      body: `The \`summary\` and \`terms\` front matter of docs that lacked them, written by doc-keeper (cli.mjs draft summaries); nothing else in the docs changed. They feed docs/INDEX.md. ${review}`,
      log,
    });
  }
  const title = variant === "scene" ? "docs: doc-keeper scene docs" : "docs: doc-keeper drafts for uncovered units";
  return openPr(root, base, dk, { title, body: `Drafts written by doc-keeper (cli.mjs draft${variant === "scene" ? " scene" : ""}). ${review}`, log });
}

const SCENE_ROLE_LINES = 150;

/**
 * `draft scene` work items: { scene, slug, doc, assetsDoc, roles } per requested scene; slug as in docs/assets/<slug>.md
 * and roles the code-traced and lost role lines of the assets the scene uses (from asset-roles), lost first.
 */
export function sceneItems(cfg, scenes, map, roles) {
  const all = map ? [...new Set([...Object.keys(map.scenes), ...scenes])] : scenes;
  const slugs = sceneSlugs(map ? Object.keys(map.scenes) : all);
  const fallback = sceneSlugs(all);
  return [...scenes].sort().map((scene) => {
    const slug = slugs.get(scene) ?? fallback.get(scene);
    const lines = [];
    if (roles?.available && map?.scenes[scene]) {
      const froms = new Set([scene, ...map.scenes[scene].reaches, ...(map.internal?.sceneDetails?.[scene]?.scripts ?? [])]);
      const lost = [];
      const traced = [];
      for (const [asset, list] of Object.entries(roles.assets)) {
        for (const e of list) {
          if (e.status === "placed" || !(froms.has(e.from) || froms.has(String(e.from).replace(/:\d+$/, "")))) continue;
          const where = `${e.from}${e.objectPath ? ` › ${e.objectPath}` : ""} ${e.field}`;
          if (e.status.startsWith("lost at")) lost.push(`- \`${asset}\` (${where}): ${e.status}`);
          else if (e.status.startsWith("traced")) traced.push(`- \`${asset}\` (${where}): ${e.status}, ${e.role}; evidence ${evidenceText(e.chain)}`);
          else traced.push(`- \`${asset}\` (${where}): ${e.status}`);
        }
      }
      const both = [...lost, ...traced];
      lines.push(...both.slice(0, SCENE_ROLE_LINES));
      if (both.length > SCENE_ROLE_LINES) lines.push(`- … ${both.length - SCENE_ROLE_LINES} more in graphify-out/asset-roles.json`);
      if (roles.timedOut || roles.failed) lines.unshift(`- ${roleNote(roles)}`);
    } else if (roles && !roles.available) lines.push(`- ${roles.reason}`);
    return { scene, slug, doc: `${cfg.docsDir}/scenes/${slug}.md`, assetsDoc: `${cfg.docsDir}/assets/${slug}.md`, roles: lines };
  });
}

/** The {{scenes}} text of scene-prompt.md: per scene its files and role lines. */
function sceneBlocks(scenes) {
  return scenes
    .map((s) => [`### ${s.scene}`, "", `Write: \`${s.doc}\`. Generated assets file: \`${s.assetsDoc}\`.`, "", "Roles from the code (lost entries first):", "", ...(s.roles.length ? s.roles : ["- none traced"])].join("\n"))
    .join("\n\n");
}
