// Git helpers: run git synchronously, a clean environment for background spawns, and the common lookups.
// Every call returns { ok, status, stdout, out, err } and never throws.
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "./frontmatter.mjs";

const CLI = fileURLToPath(new URL("../cli.mjs", import.meta.url));

export const ZERO = /^0+$/;

/** process.env without any inherited GIT_* variable (hooks export GIT_DIR etc.), never prompting for credentials. */
export function cleanEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^GIT_/i.test(k)) env[k] = v;
  env.GIT_TERMINAL_PROMPT = "0";
  env.GCM_INTERACTIVE = "never";
  return { ...env, ...extra };
}

/**
 * Starts `node cli.mjs <args>` in root, detached with no output (stdio ignored), in cleanEnv({ DOC_KEEPER_BACKGROUND: "1",
 * ...extraEnv }); never throws. (setup's graph build spawns on its own: it passes a log file as stdout/stderr.)
 */
export function spawnDetachedCli(root, args, extraEnv = {}) {
  try {
    const child = spawn(process.execPath, [CLI, ...args], { cwd: root, detached: true, stdio: "ignore", windowsHide: true, env: cleanEnv({ DOC_KEEPER_BACKGROUND: "1", ...extraEnv }) });
    child.on("error", () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/**
 * Runs git in cwd. opts: env, input (string or Buffer), buffer (raw stdout), hooksDir (-c core.hooksPath=…),
 * longPaths (-c core.longpaths=true), timeout (ms), pre (extra args before the command).
 */
export function git(cwd, args, opts = {}) {
  const pre = [...(opts.pre ?? [])];
  if (opts.hooksDir) pre.push("-c", `core.hooksPath=${opts.hooksDir}`);
  if (opts.longPaths) pre.push("-c", "core.longpaths=true");
  const r = spawnSync("git", [...pre, ...args], {
    cwd,
    env: opts.env ?? process.env,
    input: opts.input,
    encoding: opts.buffer ? undefined : "utf8",
    maxBuffer: 1 << 30,
    windowsHide: true,
    timeout: opts.timeout,
  });
  const stdout = r.stdout ?? (opts.buffer ? Buffer.alloc(0) : "");
  return {
    ok: r.status === 0,
    status: r.status ?? 1,
    stdout,
    out: opts.buffer ? stdout : String(stdout).trim(),
    err: String(r.stderr || r.error?.message || "").trim(),
  };
}

export const firstLine = (s) => String(s ?? "").trim().split(/\r?\n/)[0] ?? "";

/** The top folder of the checkout around cwd, or null. */
export function topLevel(cwd) {
  const r = git(cwd, ["rev-parse", "--show-toplevel"]);
  return r.ok && r.out ? path.resolve(r.out) : null;
}

/** The absolute shared git directory (same for every worktree of a clone). */
export function commonDir(cwd) {
  const r = git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  return path.resolve(cwd, r.ok && r.out ? r.out : ".git");
}

/** The absolute git directory of this worktree. */
export function gitDir(cwd) {
  const r = git(cwd, ["rev-parse", "--path-format=absolute", "--git-dir"]);
  return path.resolve(cwd, r.ok && r.out ? r.out : ".git");
}

export const revParse = (cwd, ref, opts) => {
  const r = git(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], opts);
  return r.ok ? r.out : null;
};

export const isAncestor = (cwd, a, b, opts) => git(cwd, ["merge-base", "--is-ancestor", a, b], opts).ok;

export function currentBranch(cwd) {
  const r = git(cwd, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  return r.ok ? r.out : null;
}

/** The root commit reachable from ref. */
export const rootCommit = (cwd, ref, opts) => git(cwd, ["rev-list", "--max-parents=0", ref], opts).out.split(/\s+/).pop() || null;

/** origin's default branch as a ref ("origin/main"), or null. */
export function defaultBranch(cwd, opts) {
  const head = git(cwd, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"], opts);
  if (head.ok && head.out) return head.out;
  for (const b of ["origin/main", "origin/master"]) if (revParse(cwd, b, opts)) return b;
  return null;
}

/** The value of a trailer in a commit message, or null. */
export function trailer(cwd, ref, key, opts) {
  const r = git(cwd, ["log", "-1", `--format=%(trailers:key=${key},valueonly)`, ref], opts);
  return r.ok && r.out ? r.out.split(/\r?\n/)[0].trim() : null;
}

/** Compares dot-separated versions part by part as integers: < 0 when a is older, 0 when equal, > 0 when newer. */
export function compareVersions(a, b) {
  const pa = String(a).trim().split(".").map((x) => parseInt(x, 10) || 0);
  const pb = String(b).trim().split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/**
 * Drafts start from origin/<def>, so they need its kit version to be `local` (this checkout's .doc-keeper/VERSION).
 * Returns null when they match, else what to do (a missing origin VERSION counts as older).
 */
export function kitVersionMismatch(root, def, local, opts = {}) {
  const r = git(root, ["show", `origin/${def}:.doc-keeper/VERSION`], opts);
  const remote = r.ok ? r.out.trim() || null : null;
  const cmp = remote ? compareVersions(local, remote) : 1;
  if (cmp === 0) return null;
  const has = `origin/${def} has doc-keeper ${remote ?? "(no VERSION)"}, this checkout ${local}`;
  return cmp > 0 ? `${has}; merge the doc-keeper update first` : `${has}; pull ${def} first`;
}

/** Branch names the doc-keeper/<name> branches of the draft and refresh jobs use; a push job never runs for them. */
export const RESERVED = new Set(["refresh", "bootstrap"]);

/** What a job or the menu says when origin's default branch has no doc-keeper yet. */
export const notMergedMessage = (def) => `doc-keeper is not merged on ${def} yet; merge the setup PR first`;

/** Does a doc's text have a non-empty front matter value for key? */
const hasKey = (text, key) => {
  const v = parse(text).data[key];
  return Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined && String(v).trim() !== "";
};

/** The subject of the stale-docs commits on doc-keeper/bootstrap (upkeep's stale step, `draft stale`). */
export const STALE_SUBJECT = "docs: doc-keeper update of stale docs";

/**
 * Can origin/doc-keeper/bootstrap (at tip) be continued? Yes when it is not an ancestor of the default branch (to) and
 * either has doc files the default branch lacks, or some doc on tip has a `summary` or `terms` its copy on `to` lacks (a
 * missing copy counts as lacking), or a doc touched by a stale-docs update (STALE_SUBJECT) in `to..tip` is not on `to` in
 * the version tip has (its blob never was on `to`). A squash-merged branch has none of these, even after its docs were
 * edited on default.
 */
export function bootstrapContinuable(root, tip, to, docsDir, opts) {
  if (isAncestor(root, tip, to, opts)) return false;
  const commits = git(root, ["log", "--format=%H %s", `${to}..${tip}`], opts).out.split(/\r?\n/).filter(Boolean);
  const stale = commits.filter((l) => l.slice(l.indexOf(" ") + 1).startsWith(STALE_SUBJECT)).map((l) => l.slice(0, l.indexOf(" ")));
  const docs = new Set();
  for (const c of stale) {
    for (const d of git(root, ["-c", "core.quotePath=false", "diff-tree", "--no-commit-id", "--name-only", "--diff-filter=d", "-r", c, "--", `${docsDir}/`], opts).out.split(/\r?\n/).filter(Boolean)) docs.add(d);
  }
  for (const doc of docs) {
    const blob = git(root, ["rev-parse", `${tip}:${doc}`], opts);
    if (!blob.ok) continue;
    if (!git(root, ["log", "-1", "--format=%H", `--find-object=${blob.out}`, to, "--", doc], opts).out) return true;
  }
  if (git(root, ["diff", "--name-only", "--diff-filter=A", to, tip, "--", `${docsDir}/`], opts).out) return true;
  const changed = git(root, ["-c", "core.quotePath=false", "diff", "--name-only", "--diff-filter=M", to, tip, "--", `${docsDir}/`], opts).out.split(/\r?\n/).filter((p) => p.endsWith(".md"));
  for (const p of changed) {
    const mine = git(root, ["show", `${tip}:${p}`], opts);
    if (!mine.ok) continue;
    const theirs = git(root, ["show", `${to}:${p}`], opts);
    const old = theirs.ok ? theirs.stdout : "";
    for (const key of ["summary", "terms"]) if (hasKey(mine.stdout, key) && !hasKey(old, key)) return true;
  }
  return false;
}
