// What a pushed range means for the docs: the changed files, whether a job is needed (pre-push), and the work items of a
// job (stale docs, maybe-affected docs, obsolete candidates, uncovered units with new code).
import { CONFIG_FILE, KIT_DIR, loadConfig, unitExcludes } from "./config.mjs";
import { computeStatus, detectUnits, listDocs, listTracked, uncoveredUnits, unitIndex } from "./docs.mjs";
import { matcher } from "./glob.mjs";
import { git } from "./git.mjs";
import { GRAPH_DIR, loadGraph, neighbours } from "./graph.mjs";
import { isSetupPath, setupFiles } from "./wiring.mjs";

/** [{ status, path }] of from..to (renames give both paths, the old one as status "D"). */
export function changedFiles(root, from, to, opts) {
  const r = git(root, ["diff", "--name-status", "-z", "--no-renames", from, to], opts);
  const parts = String(r.stdout).split("\0").filter((x) => x !== "");
  const out = [];
  for (let i = 0; i + 1 < parts.length; i += 2) out.push({ status: parts[i][0], path: parts[i + 1] });
  return { ok: r.ok, files: out };
}

const inDocs = (cfg) => (p) => p === cfg.docsDir || p.startsWith(`${cfg.docsDir}/`);

/** Docs (not obsolete) whose code is one graph edge away from a changed file. */
export function maybeAffectedDocs(changed, docs, adj) {
  const near = new Set();
  for (const f of changed) for (const n of adj.get(f) ?? []) near.add(n);
  const list = [...near];
  return docs.filter((d) => d.declared !== "obsolete" && d.code.length && list.some(matcher(d.code)));
}

/** doc-keeper's own files, never code for a job: .doc-keeper/**, doc-keeper.json, graphify-out/**. */
const ownPath = (p) => p === CONFIG_FILE || p.startsWith(`${KIT_DIR}/`) || p.startsWith(`${GRAPH_DIR}/`);

/**
 * Should a push of from..to queue a job? { needed, reason }. Stops at the deadline and says yes ("time ran out").
 * Reads the docs of the checkout at root and the graph in graphify-out/ when present. doc-keeper's own files, and setup's
 * files that no doc covers, are not code.
 */
export function rangeNeedsJob(root, from, to, deadline) {
  const cfg = loadConfig(root);
  const { ok, files } = changedFiles(root, from, to);
  if (!ok) return { needed: true, reason: "range unreadable" };
  const changed = files.filter((f) => !inDocs(cfg)(f.path));
  if (!changed.length) return { needed: false, reason: "docs only" };
  const docs = listDocs(root, cfg).filter((d) => d.declared !== "obsolete");
  const documented = matcher(docs.flatMap((d) => d.code));
  const setup = setupFiles(root);
  const code = changed.filter((f) => !ownPath(f.path) && !(isSetupPath(setup, f.path) && !documented(f.path)));
  if (!code.length) return { needed: false, reason: "doc-keeper files only" };
  if (code.some((f) => documented(f.path))) return { needed: true, reason: "documented code" };
  if (Date.now() > deadline) return { needed: true, reason: "time ran out" };
  const added = code.filter((f) => f.status === "A").map((f) => f.path);
  if (added.length) {
    const units = detectUnits(root, cfg, [...listTracked(root).keys(), ...added]);
    const uncovered = new Set(uncoveredUnits(units, docs, cfg).map((u) => u.id));
    const index = unitIndex(units);
    if (added.some((f) => uncovered.has(index.get(f)?.id))) return { needed: true, reason: "new code in an uncovered unit" };
  }
  if (Date.now() > deadline) return { needed: true, reason: "time ran out" };
  const graph = loadGraph(root, { deadline });
  if (graph.timedOut || Date.now() > deadline) return { needed: true, reason: "time ran out" };
  if (maybeAffectedDocs(code.map((f) => f.path), docs, neighbours(graph)).length) return { needed: true, reason: "maybe-affected docs" };
  return { needed: false, reason: "nothing documented" };
}

/**
 * The work of a job in the checkout at root (graph already built): { stale, affected, noCode, uncovered, changed,
 * status, units }. mode "draft" lists every uncovered unit (or only `unit`); a job lists the uncovered units that
 * got new files in the range.
 */
export function jobItems(root, cfg, { from, to, mode = "job", unit = null, gitOpts } = {}) {
  const status = computeStatus(root, cfg);
  const units = detectUnits(root, cfg, status.files);
  const uncoveredAll = uncoveredUnits(units, status.docs, cfg);
  const changed = mode === "draft" ? [] : changedFiles(root, from, to, gitOpts).files.filter((f) => !inDocs(cfg)(f.path));
  const changedPaths = changed.map((f) => f.path);
  const stale = status.docs.filter((d) => d.state === "stale");
  const noCode = status.docs.filter((d) => d.state === "no code");
  const affected = maybeAffectedDocs(changedPaths, status.docs, neighbours(loadGraph(root))).filter((d) => d.state === "current");
  let uncovered;
  if (mode === "draft") uncovered = unit && unit !== "all" ? uncoveredAll.filter((u) => u.id === unit || u.path === unit) : uncoveredAll;
  else {
    const added = new Set(changed.filter((f) => f.status === "A").map((f) => f.path));
    uncovered = uncoveredAll.filter((u) => u.files.some((f) => added.has(f)));
  }
  return { stale, affected, noCode, uncovered, changed, status, units, uncoveredAll, excludes: unitExcludes(root, cfg) };
}
