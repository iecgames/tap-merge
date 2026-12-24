// The checks before a draft, summaries or refresh run, shared by the menu and upkeep: the gate (origin has doc-keeper at
// this checkout's kit version) and the cheap count of the work left, read from origin's default branch (never the
// person's working tree), with the docs of an open doc-keeper/bootstrap counted as covering.
import { codeHash, detectUnits, docState, fileDigests, listDocsAt, uncoveredUnits } from "./docs.mjs";
import { matcher } from "./glob.mjs";
import { bootstrapContinuable, cleanEnv, defaultBranch, git, kitVersionMismatch, notMergedMessage, revParse } from "./git.mjs";
import { missingSummaries, readVersion } from "./job.mjs";

export const BOOTSTRAP_BRANCH = "doc-keeper/bootstrap";

/**
 * Fetches origin, then checks that origin's default branch has doc-keeper at this checkout's kit version (the runs start
 * there). { def } when ready (def: "main"), else { refusal } (the text to print). A failed fetch is passed to warn and the
 * local origin/ refs are used.
 */
export function draftGate(root, { warn = () => {} } = {}) {
  const env = cleanEnv();
  const f = git(root, ["fetch", "-q", "origin"], { env, timeout: 120000 });
  if (!f.ok) warn(`doc-keeper: warning: git fetch origin failed (${f.err.split(/\r?\n/)[0] || "no reason given"}); using the local origin/ refs`);
  const ref = defaultBranch(root, { env });
  if (!ref) return { refusal: "doc-keeper: no origin default branch found (does this repo have an origin remote?)" };
  const def = ref.replace(/^origin\//, "");
  if (!git(root, ["cat-file", "-e", `origin/${def}:.doc-keeper/cli.mjs`], { env }).ok) return { refusal: notMergedMessage(def) };
  const mismatch = kitVersionMismatch(root, def, readVersion(), { env });
  if (mismatch) return { refusal: `doc-keeper: ${mismatch}` };
  return { def };
}

/**
 * The draft work left on origin/<def> (after draftGate's fetch): { units: [{ id, glob, files }] (uncovered; files is a
 * count), missing (docs without summary or terms), continuing }. The docs of origin/doc-keeper/bootstrap count too when it
 * is an open drafts branch (continuing), and so do those of `extraRef` (e.g. a just merged drafts commit); a later
 * source's version of a doc wins.
 */
export function pendingDraftWork(root, cfg, def, { extraRef = null } = {}) {
  const gitOpts = { env: cleanEnv() };
  const { docs, continuing } = originDocs(root, cfg, def, extraRef, gitOpts);
  const files = git(root, ["-c", "core.quotePath=false", "ls-tree", "-r", "--name-only", `origin/${def}`], gitOpts).out.split(/\r?\n/).filter(Boolean);
  const units = uncoveredUnits(detectUnits(root, cfg, files), docs, cfg).map((u) => ({ id: u.id, glob: u.glob, files: u.files.length }));
  return { units, missing: missingSummaries(docs).length, continuing };
}

/**
 * The docs of origin/<def>, with those of origin/doc-keeper/bootstrap when it is an open drafts branch (continuing) and
 * those of extraRef; a later source's version of a doc wins. { docs, continuing }.
 */
function originDocs(root, cfg, def, extraRef, gitOpts) {
  const docsTip = cfg.docsBranch ? `origin/${cfg.docsBranch}` : null;
  if (docsTip && revParse(root, docsTip, gitOpts)) {
    // 2.x: the docs live on origin/<docsBranch> (extraRef: a docs branch commit); jobs write there directly.
    const sources = [docsTip, ...(extraRef ? [extraRef] : [])];
    const docs = [...new Map(sources.flatMap((rev) => listDocsAt(root, cfg, rev, { rooted: true })).map((d) => [d.path, d])).values()];
    return { docs, continuing: false };
  }
  const base = `origin/${def}`;
  const remote = git(root, ["ls-remote", "origin", `refs/heads/${BOOTSTRAP_BRANCH}`], gitOpts);
  const tip = remote.ok ? (remote.out ? revParse(root, `origin/${BOOTSTRAP_BRANCH}`, gitOpts) : null) : revParse(root, `origin/${BOOTSTRAP_BRANCH}`, gitOpts);
  const to = revParse(root, base, gitOpts);
  const continuing = !!tip && !!to && bootstrapContinuable(root, tip, to, cfg.docsDir, gitOpts);
  const sources = [base, ...(continuing ? [`origin/${BOOTSTRAP_BRANCH}`] : []), ...(extraRef ? [extraRef] : [])];
  const docs = [...new Map(sources.flatMap((rev) => listDocsAt(root, cfg, rev)).map((d) => [d.path, d])).values()];
  return { docs, continuing };
}

/**
 * The stale-docs work left on origin/<def> (after draftGate's fetch), read without a checkout: the docs as pendingDraftWork
 * reads them, their code globs matched against `git ls-tree -r origin/<def>` and hashed from those blobs. Returns
 * { stale, noCode (doc records with their state), count, continuing }; docs declared obsolete never count.
 */
export function pendingStaleWork(root, cfg, def, { extraRef = null } = {}) {
  const gitOpts = { env: cleanEnv() };
  const { docs, continuing } = originDocs(root, cfg, def, extraRef, gitOpts);
  const tracked = new Map();
  for (const entry of String(git(root, ["ls-tree", "-r", "-z", `origin/${def}`], gitOpts).stdout).split("\0")) {
    const tab = entry.indexOf("\t");
    if (tab < 0) continue;
    const [, type, sha] = entry.slice(0, tab).split(" ");
    if (type === "blob") tracked.set(entry.slice(tab + 1), sha);
  }
  const files = [...tracked.keys()];
  const need = new Set();
  for (const doc of docs) {
    doc.matched = doc.declared === "obsolete" ? [] : files.filter(matcher(doc.code));
    for (const p of doc.matched) need.add(p);
  }
  const digests = fileDigests(root, [...need], tracked, { blobsOnly: true });
  for (const doc of docs) {
    doc.hash = codeHash(doc.matched, digests);
    doc.state = docState(doc);
  }
  const stale = docs.filter((d) => d.state === "stale");
  const noCode = docs.filter((d) => d.state === "no code");
  return { stale, noCode, count: stale.length + noCode.length, continuing };
}
