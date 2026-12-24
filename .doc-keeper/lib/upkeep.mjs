// Upkeep (`cli.mjs upkeep [--force|--full]`, started detached after a push job): update stale docs (`draft stale`, at most
// auto.maxStale), then the menu's options 2 (draft uncovered units, at most auto.maxNewDocs), 5 (fill summaries/terms, at
// most auto.maxSummaries) and 4 (refresh the generated docs), in that order, each on its shared branch
// (doc-keeper/bootstrap, doc-keeper/refresh) from the fresh origin/<default>; each
// PR merges itself when its run completes (auto.mergePrs). One run at a time (<state>/upkeep.lock), at most once per
// auto.everyHours (<state>/upkeep.json, which also records each step's result). Never throws for a step.
// --full (menu option 6) drops the caps (every stale doc, uncovered unit and doc without summary/terms), the auto.<step>
// toggles, the throttle and the blocks between bootstrap steps (an open PR, a partial or failed step); auto.mergePrs still
// applies. Only plain upkeep (with or without --force) always exits 0; --full exits 1 unless every step is ok or has nothing to do.
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.mjs";
import { openLog, readVersion, runJob } from "./job.mjs";
import { draftGate, pendingDraftWork, pendingStaleWork } from "./preflight.mjs";
import { acquireLock, readJson, releaseLock, renewLock, stateDir, writeJsonAtomic } from "./state.mjs";

export const UPKEEP_STEPS = ["stale", "draft", "summaries", "refresh"];
// The steps on doc-keeper/bootstrap: a later one waits while an earlier one's commits are not merged.
const BOOTSTRAP_STEPS = new Set(["stale", "draft", "summaries"]);
const PR_NAMES = { stale: "stale docs", draft: "drafts", summaries: "summaries" };
const HOUR = 3600000;

export const upkeepFile = (root) => path.join(stateDir(root), "upkeep.json");

/**
 * The lock's max age: every stale, draft and summaries batch within the limits, plus the refresh, each job.timeoutMinutes; at
 * least two timeouts (a --full run renews the lock as it goes).
 */
export function upkeepMaxAge(cfg) {
  const { maxStale, maxNewDocs, maxSummaries } = cfg.auto;
  const runs = Math.ceil(maxStale / cfg.draftBatchSize) + Math.ceil(maxNewDocs / cfg.draftBatchSize) + Math.ceil(maxSummaries / cfg.draftBatchSize) + 1;
  return Math.max(runs, 2) * cfg.job.timeoutMinutes * 60000;
}

/** A runJob result as an upkeep step outcome: ok, nothing to do, skipped, failed, partial (some batches pushed) or busy. */
function outcomeOf(r) {
  const status = r?.status ?? "failed";
  if (status === "ok" || status === "nothing to do" || status === "skipped" || status === "busy") return status;
  return r?.batches?.done ? "partial" : "failed";
}

/** One line for `status`: "last upkeep: <time> (draft: ok, summaries: nothing to do, refresh: ok)", or null. */
export function upkeepSummary(root) {
  const last = readJson(upkeepFile(root))?.last;
  if (!last?.startedAt) return null;
  const steps = (last.steps ?? []).map((s) => `${s.step}: ${s.result}${s.reason ? ` (${s.reason})` : ""}`).join(", ");
  return `last upkeep: ${last.startedAt}${last.finishedAt ? "" : " (running or stopped)"}${steps ? `: ${steps}` : ""}`;
}

/**
 * Runs upkeep. say: what the command prints. full: --full (implies force; no caps, toggles or blocks; see the header). Returns { status: "running" | "throttled" | "done", steps }. Steps that do
 * not run are recorded as skipped with the reason; `busy` or a crash stops the later steps.
 */
export async function runUpkeep(root, { force = false, full = false, say = () => {} } = {}) {
  force ||= full;
  const cfg = loadConfig(root);
  const auto = cfg.auto;
  const state = stateDir(root);
  const lockFile = path.join(state, "upkeep.lock");
  const lock = acquireLock(lockFile, upkeepMaxAge(cfg));
  if (!lock.ok) {
    say("doc-keeper: upkeep already running");
    return { status: "running" };
  }
  const file = upkeepFile(root);
  const steps = [];
  // The throttle check comes before the log, so a throttled run leaves no job log behind.
  const logger = { log() {}, end() {}, file: null };
  try {
    const prev = readJson(file, {}) ?? {};
    const since = prev.startedAt ? Date.now() - Date.parse(prev.startedAt) : Infinity;
    if (!force && since >= 0 && since < auto.everyHours * HOUR) {
      say(`doc-keeper: upkeep ran ${(since / HOUR).toFixed(1)} h ago (auto.everyHours: ${auto.everyHours}); --force runs it now`);
      return { status: "throttled" };
    }
    Object.assign(logger, openLog(state, "upkeep"));
    // A --full run takes hours: renew the lock on progress lines (at most once a minute) so it never looks stale.
    let renewedAt = Date.now();
    const progress = (line) => {
      logger.log(line);
      say(line);
      if (full && Date.now() - renewedAt >= 60000) {
        renewedAt = Date.now();
        renewLock(lockFile);
      }
    };
    const startedAt = new Date().toISOString();
    const last = { startedAt, finishedAt: null, ...(full ? { full: true } : {}), steps, log: logger.file };
    const save = (throttleAt = startedAt) => writeJsonAtomic(file, { startedAt: throttleAt, last });
    save();
    if (lock.tookOver) logger.log("took over a stale upkeep lock");
    logger.log(`upkeep (doc-keeper ${readVersion()})${full ? " --full" : force ? " --force" : ""}`);
    const record = (step, result, reason = null, extra = {}) => {
      steps.push({ step, result, reason, ...extra });
      progress(`upkeep ${step}: ${result}${reason ? ` (${reason})` : ""}`);
      save();
    };
    const off = full ? [] : UPKEEP_STEPS.filter((s) => !auto[s]);
    const on = UPKEEP_STEPS.filter((s) => !off.includes(s));
    // Gate, once: origin has doc-keeper at this kit version.
    let def = null;
    if (on.length) {
      const gate = draftGate(root, { warn: progress });
      if (gate.refusal) {
        for (const s of UPKEEP_STEPS) record(s, "skipped", !off.includes(s) ? gate.refusal.replace(/^doc-keeper: /, "") : `auto.${s} is off`);
        return finish();
      }
      def = gate.def;
    }
    let stopped = null;
    // Why the later bootstrap steps are skipped (an earlier one left unmerged commits, or the draft step failed), and the
    // commit of the last bootstrap step that merged (its docs count in the next pre-check).
    let blocked = null;
    let mergedCommit = null;
    for (const step of UPKEEP_STEPS) {
      if (stopped) {
        record(step, "skipped", stopped);
        continue;
      }
      if (off.includes(step)) {
        record(step, "skipped", `auto.${step} is off`);
        continue;
      }
      if (BOOTSTRAP_STEPS.has(step) && blocked && !full) {
        record(step, "skipped", blocked);
        continue;
      }
      try {
        renewLock(lockFile);
        // Cheap pre-check on origin/<def> before any worktree or graph build.
        if (step !== "refresh") {
          const extraRef = mergedCommit;
          const work = step === "stale" ? pendingStaleWork(root, cfg, def, { extraRef }) : pendingDraftWork(root, cfg, def, { extraRef });
          const count = step === "stale" ? work.count : step === "draft" ? work.units.length : work.missing;
          const what = step === "stale" ? "stale or no-code docs" : step === "draft" ? "uncovered units" : "docs without summary or terms";
          logger.log(`${step}: ${count} ${what} on origin/${def}${work.continuing ? " with the open drafts branch" : ""}`);
          if (!count) {
            record(step, "nothing to do");
            continue;
          }
        }
        // --full passes no limit: every stale doc, uncovered unit and doc without summary or terms.
        const cap = (n) => (full ? {} : { limit: n });
        const opts =
          step === "stale"
            ? { mode: "draft", stale: true, ...cap(auto.maxStale) }
            : step === "draft"
              ? { mode: "draft", unit: "all", ...cap(auto.maxNewDocs) }
              : step === "summaries"
                ? { mode: "draft", summaries: true, ...cap(auto.maxSummaries) }
                : { mode: "refresh" };
        const r = await runJob(root, { ...opts, onProgress: progress });
        const outcome = outcomeOf(r);
        if (BOOTSTRAP_STEPS.has(step)) {
          if (r?.merged && r.commit) mergedCommit = r.commit;
          if (outcome === "partial") blocked = `the ${step} step was partial`;
          else if (r?.pushed && !r.merged) blocked = `the ${PR_NAMES[step]} PR ${r.pr ?? "doc-keeper/bootstrap"} is still open`;
          else if (step === "draft" && outcome === "failed") blocked = "the draft step failed";
        }
        const extra = { merged: !!r?.merged, ...(r?.pr ? { pr: r.pr } : {}), ...(r?.log ? { log: r.log } : {}) };
        record(step, outcome, r?.mergeNote && !r?.merged && r?.pushed ? `PR left open: ${r.mergeNote}` : (r?.reason ?? null), extra);
        if (outcome === "busy") {
          progress(`${step} busy`);
          stopped = `${step} busy`;
          // The next push retries: the throttle keeps the previous start time.
          save(prev.startedAt ?? null);
        }
      } catch (e) {
        logger.log(`${step} crashed: ${e?.stack ?? e}`);
        record(step, "crashed", String(e?.message ?? e).split(/\r?\n/)[0]);
        stopped = `${step} crashed`;
      }
    }
    return finish();

    function finish() {
      last.finishedAt = new Date().toISOString();
      const busy = steps.some((s) => s.result === "busy");
      save(busy ? (prev.startedAt ?? null) : startedAt);
      logger.log(`upkeep done: ${steps.map((s) => `${s.step} ${s.result}`).join(", ")}`);
      return { status: "done", steps };
    }
  } finally {
    try {
      logger.end("done");
    } catch {
      /* closed */
    }
    try {
      fs.closeSync(logger.fd);
    } catch {
      /* closed */
    }
    releaseLock(lockFile);
  }
}
