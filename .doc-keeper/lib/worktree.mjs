// Dedicated orphan `docs` branch mounted as a git worktree at `<root>/<docsDir>` (default `docs/`).
// Keeps all documentation commits, PRs and background updates completely separate from code branches (`main`, `feature/*`).
// Creating the orphan branch uses `git mktree` + `git commit-tree` + `git update-ref` so the user's code checkout is never touched.
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.mjs";
import { resolveCommand, spawnResolved } from "./agents.mjs";
import { cleanEnv, firstLine, git, isAncestor, revParse } from "./git.mjs";
import { findOpenPr, openPrIfNone, originRepo } from "./job.mjs";
import { emptyHooksDir, stateDir } from "./state.mjs";

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

const bgOpts = (root) => ({
  hooksDir: emptyHooksDir(stateDir(root)),
  env: cleanEnv({ DOC_KEEPER_BACKGROUND: "1" }),
});

/** Absolute path to the docs worktree folder (`<root>/<docsDir>`). */
export const docsWorktreePath = (root, cfg = loadConfig(root)) => path.join(root, cfg.docsDir);

/** True when `<root>/<docsDir>` is an attached git worktree (its `.git` file/dir exists). */
export function isDocsWorktreeAttached(root, cfg = loadConfig(root)) {
  const dir = docsWorktreePath(root, cfg);
  return fs.existsSync(path.join(dir, ".git"));
}

/** True when `origin` remote is configured on this repo. */
export const hasOrigin = (root) => git(root, ["remote", "get-url", "origin"], { env: cleanEnv() }).ok;

const clashes = (branch) => (n) => n !== branch && (n.startsWith(`${branch}/`) || branch.startsWith(`${n}/`));

/**
 * Git cannot hold both `refs/heads/<branch>` and `refs/heads/<branch>/...`. Lists the existing names that conflict with
 * `branch` (one is a path prefix of the other): `local` heads, `tracking` refs (refs/remotes/origin/*) and, when `remote` is
 * true and origin exists, `remote` heads from `git ls-remote --heads origin` (15 s; `remoteChecked` is false when that fails).
 * `remoteHasBranch` is true when origin lists exactly `refs/heads/<branch>`. Never throws.
 * Returns { local, tracking, remote, remoteChecked, remoteHasBranch }.
 */
export function docsBranchConflicts(root, branch, { remote = true } = {}) {
  const opts = bgOpts(root);
  const clash = clashes(branch);
  const local = new Set();
  const tracking = new Set();
  const refs = git(root, ["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes/origin"], opts);
  for (const ref of refs.ok ? refs.out.split(/\r?\n/) : []) {
    if (ref.startsWith("refs/heads/")) {
      const n = ref.slice("refs/heads/".length);
      if (clash(n)) local.add(n);
    } else if (ref.startsWith("refs/remotes/origin/")) {
      const n = ref.slice("refs/remotes/origin/".length);
      if (n !== "HEAD" && clash(n)) tracking.add(n);
    }
  }
  const found = new Set();
  let remoteChecked = false;
  let remoteHasBranch = false;
  if (remote && hasOrigin(root)) {
    const r = git(root, ["ls-remote", "--heads", "origin"], { ...opts, timeout: 15000 });
    if (r.ok) {
      remoteChecked = true;
      for (const line of r.out.split(/\r?\n/)) {
        const ref = line.split(/\s+/)[1];
        if (!ref?.startsWith("refs/heads/")) continue;
        const n = ref.slice("refs/heads/".length);
        if (n === branch) remoteHasBranch = true;
        else if (clash(n)) found.add(n);
      }
    }
  }
  return { local: [...local], tracking: [...tracking], remote: [...found], remoteChecked, remoteHasBranch };
}

/**
 * The refusal text for conflicting branch names: names them and gives one fix per name (rename on the remote, prune a stale
 * tracking ref, or rename a local branch). `fetchHint`: origin already has `<branch>`, so fetching it first avoids a new branch.
 */
export function formatConflictMessage(branch, conflicts, { fetchHint = false } = {}) {
  const lines = [`cannot create branch "${branch}": these branches use "${branch}/" as a folder (or are a folder of it):`];
  const names = [...new Set([...conflicts.local, ...conflicts.tracking, ...conflicts.remote])];
  for (const n of names) {
    lines.push(`  ${n}`);
    if (conflicts.remote.includes(n)) {
      const fetch = conflicts.tracking.includes(n) ? "" : `git fetch origin ${n} && `;
      lines.push(`    on origin: ${fetch}git push origin origin/${n}:refs/heads/<new-name> && git push origin --delete ${n} && git fetch --prune origin`);
    } else if (conflicts.tracking.includes(n)) {
      lines.push("    remote-tracking ref: git fetch --prune origin");
    }
    if (conflicts.local.includes(n)) lines.push(`    local branch: git branch -m ${n} <new-name>`);
  }
  if (fetchHint) lines.push(`origin already has "${branch}": run git fetch origin ${branch} first, then its history is used instead of a new branch (local branches above must still be renamed)`);
  lines.push('or set "docsBranch" in doc-keeper.json to another name');
  return lines.join("\n");
}

/**
 * Ensures the docs branch (`cfg.docsBranch`, default `docs`) exists locally.
 * - If local `refs/heads/<branch>` exists, keeps it.
 * - Else if `origin/<branch>` exists (after optional fetch), creates local branch from it.
 * - Else creates an orphan branch with a single empty root commit without touching HEAD or the index.
 * - Before creating anything it refuses (ok false) when a branch name conflicts with it (see docsBranchConflicts): local heads
 *   always, tracking/remote ones only when a new orphan branch would be created.
 * Returns { ok, branch, created, fromRemote, error? }.
 */
export function ensureDocsBranch(root, cfg = loadConfig(root), { fetch = true } = {}) {
  const branch = cfg.docsBranch;
  if (!branch) return { ok: false, branch: null, created: false, fromRemote: false, error: "docsBranch is disabled" };
  const opts = bgOpts(root);
  if (revParse(root, `refs/heads/${branch}`, opts)) {
    return { ok: true, branch, created: false, fromRemote: false };
  }
  if (fetch && hasOrigin(root)) {
    git(root, ["fetch", "--no-tags", "--quiet", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`], opts);
  }
  const remoteSha = revParse(root, `refs/remotes/origin/${branch}`, opts);
  const conflicts = docsBranchConflicts(root, branch, { remote: fetch && !remoteSha });
  if (conflicts.local.length || (!remoteSha && (conflicts.tracking.length || conflicts.remote.length))) {
    return { ok: false, branch, created: false, fromRemote: false, conflicts, error: formatConflictMessage(branch, conflicts) };
  }
  if (remoteSha) {
    const r = git(root, ["branch", "--track", branch, `refs/remotes/origin/${branch}`], opts);
    if (!r.ok) return { ok: false, branch, created: false, fromRemote: true, error: firstLine(r.err || r.out) };
    return { ok: true, branch, created: true, fromRemote: true };
  }
  // Create orphan commit directly on the empty tree without modifying the working tree or HEAD.
  const c = git(root, ["commit-tree", EMPTY_TREE, "-m", "chore: initialize docs branch"], opts);
  if (!c.ok || !c.out) return { ok: false, branch, created: false, fromRemote: false, error: firstLine(c.err || "commit-tree failed") };
  const u = git(root, ["update-ref", `refs/heads/${branch}`, c.out], opts);
  if (!u.ok) return { ok: false, branch, created: false, fromRemote: false, error: firstLine(u.err || "update-ref failed") };
  return { ok: true, branch, created: true, fromRemote: false };
}

/** Prefix of the local docs branches of parallel game worktrees (`docs-wt/<name>`). */
export const DOCS_WT_PREFIX = "docs-wt/";

/** A worktree folder name cleaned like a slug (lowercase, `[a-z0-9._-]`, no leading/trailing dots or dashes). */
export function worktreeSlug(dir) {
  const s = path
    .basename(String(dir ?? ""))
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/\.lock$/, "")
    .replace(/^[-.]+|[-.]+$/g, "");
  return s || "worktree";
}

const samePath = (a, b) => {
  const n = (p) => path.resolve(p).replace(/[\\/]+$/, "");
  return process.platform === "win32" || process.platform === "darwin" ? n(a).toLowerCase() === n(b).toLowerCase() : n(a) === n(b);
};

/**
 * Git's own id of a linked worktree (the basename of its git dir `.git/worktrees/<id>`, unique per repo; git appends a
 * number on clashes), cleaned like a slug; null in the main checkout or outside git.
 */
export function linkedWorktreeId(root) {
  const r = git(root, ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"], { env: cleanEnv() });
  if (!r.ok) return null;
  const [dir, common] = r.out.split(/\r?\n/).map((s) => s.trim());
  if (!dir || !common || samePath(path.resolve(root, dir), path.resolve(root, common))) return null;
  return worktreeSlug(dir);
}

/** True when root is a linked (non-main) worktree of its repo: its git dir differs from the common git dir. */
export const isLinkedWorktree = (root) => linkedWorktreeId(root) !== null;

/** The branch checked out in a docs worktree folder, or null. */
const checkedOutBranch = (dir) => {
  if (!fs.existsSync(path.join(dir, ".git"))) return null;
  const r = git(dir, ["symbolic-ref", "--quiet", "--short", "HEAD"], { env: cleanEnv() });
  return r.ok && r.out ? r.out : null;
};

/**
 * The local branch of `<root>/<docsDir>`: `<docsBranch>` in the main checkout; in a linked worktree the branch its attached
 * docs worktree is on, else `docs-wt/<worktree id>`, with `-2`, `-3`, … appended while that branch is checked out in another
 * worktree (stale data).
 */
export function docsLocalBranch(root, cfg = loadConfig(root)) {
  if (!cfg.docsBranch) return null;
  const id = linkedWorktreeId(root);
  if (!id) return cfg.docsBranch;
  const dir = docsWorktreePath(root, cfg);
  const current = checkedOutBranch(dir);
  if (current) return current;
  const taken = new Set(listWorktrees(root, bgOpts(root)).filter((w) => w.branch && !samePath(w.path, dir)).map((w) => w.branch));
  let name = `${DOCS_WT_PREFIX}${id}`;
  for (let n = 2; taken.has(name); n++) name = `${DOCS_WT_PREFIX}${id}-${n}`;
  return name;
}

/**
 * Attaches `<root>/<docsDir>` as a git worktree: on `cfg.docsBranch` in the main checkout, on `docs-wt/<name>` in a linked
 * game worktree (`<name>`: git's worktree id, see docsLocalBranch; created from `origin/<docsBranch>`, else the local
 * `<docsBranch>`; reused when it exists and is not checked out elsewhere).
 * Safe and idempotent: never overwrites a non-empty non-worktree directory.
 * Returns { ok, attached, created, branch, path, error? } (branch: the local branch of the docs worktree).
 */
export function attachDocsWorktree(root, cfg = loadConfig(root), { fetch = true } = {}) {
  const shared = cfg.docsBranch;
  const dir = docsWorktreePath(root, cfg);
  if (!shared) return { ok: true, attached: false, created: false, branch: null, path: dir };
  const branch = docsLocalBranch(root, cfg);
  if (isDocsWorktreeAttached(root, cfg)) return { ok: true, attached: true, created: false, branch, path: dir };

  if (fs.existsSync(dir)) {
    const entries = fs.readdirSync(dir);
    if (entries.length > 0) {
      return {
        ok: false,
        attached: false,
        created: false,
        branch,
        path: dir,
        error: `${cfg.docsDir}/ already exists and is not a git worktree (${entries.length} entries); move or migrate it first`,
      };
    }
    fs.rmdirSync(dir);
  }

  const ensured = ensureDocsBranch(root, cfg, { fetch });
  if (!ensured.ok) return { ok: false, attached: false, created: false, branch, path: dir, error: ensured.error };

  const opts = bgOpts(root);
  if (branch !== shared && !revParse(root, `refs/heads/${branch}`, opts)) {
    if (fetch && hasOrigin(root) && !ensured.fromRemote) {
      git(root, ["fetch", "--no-tags", "--quiet", "origin", `+refs/heads/${shared}:refs/remotes/origin/${shared}`], opts);
    }
    const base = revParse(root, `refs/remotes/origin/${shared}`, opts) ? `refs/remotes/origin/${shared}` : `refs/heads/${shared}`;
    const b = git(root, ["branch", "--no-track", branch, base], opts);
    if (!b.ok) return { ok: false, attached: false, created: false, branch, path: dir, error: firstLine(b.err || b.out) };
  }
  git(root, ["worktree", "prune"], opts);
  const add = git(root, ["worktree", "add", dir, branch], opts);
  if (!add.ok) return { ok: false, attached: false, created: false, branch, path: dir, error: firstLine(add.err || add.out) };
  return { ok: true, attached: true, created: true, branch, path: dir };
}

/** True when the docs worktree has uncommitted changes (staged, unstaged, or untracked). */
export function isDocsDirty(root, cfg = loadConfig(root)) {
  const dir = docsWorktreePath(root, cfg);
  if (!isDocsWorktreeAttached(root, cfg)) return false;
  return git(dir, ["status", "--porcelain=v1"], { env: cleanEnv() }).out.length > 0;
}

/** Number of commits reachable from `ref` but from none of `not` (null when git fails). */
const countOnly = (cwd, ref, not, opts) => {
  const r = git(cwd, ["rev-list", "--count", ref, ...not.map((n) => `^${n}`)], opts);
  return r.ok ? Number(r.out) || 0 : null;
};

/** Fetches `origin/<b>` into its tracking ref; drops a stale tracking ref when origin has no such branch. Returns its sha or null. */
function fetchTracking(root, b, opts) {
  const f = git(root, ["fetch", "--no-tags", "--quiet", "origin", `+refs/heads/${b}:refs/remotes/origin/${b}`], opts);
  if (!f.ok) {
    const ls = git(root, ["ls-remote", "--heads", "origin", `refs/heads/${b}`], { ...opts, timeout: 15000 });
    if (ls.ok && !ls.out) git(root, ["update-ref", "-d", `refs/remotes/origin/${b}`], opts);
  }
  return revParse(root, `refs/remotes/origin/${b}`, opts);
}

/** True when what `tip` changes since its merge base with `into` is already in `into` (e.g. its PR was squash-merged). */
function netChangeIn(dir, tip, into, opts) {
  const mb = git(dir, ["merge-base", tip, into], opts);
  if (!mb.ok || !mb.out) return false;
  const files = git(dir, ["diff", "--name-only", mb.out, tip], opts).out.split(/\r?\n/).filter(Boolean);
  if (!files.length) return true;
  return git(dir, ["diff", "--quiet", into, tip, "--", ...files], opts).ok;
}

/**
 * Pushes a `docs-wt/*` docs branch to origin under its own name (plain push; `--force-with-lease` against the last fetched
 * origin/<local> only when a rebase rewrote it) and opens a PR into `<docsBranch>` with gh unless one is open (gh missing or
 * failing: the compare URL). Never pushes `<docsBranch>`. Returns { ok, pushed, pr, message }.
 */
function pushDocsWtBranch(root, cfg, dir, local, opts) {
  const shared = cfg.docsBranch;
  const base = revParse(root, `refs/remotes/origin/${shared}`, opts) ? [`refs/remotes/origin/${shared}`] : [];
  if (base.length && !countOnly(dir, "HEAD", base, opts)) return { ok: true, pushed: false, pr: null, message: `nothing new for ${shared}` };
  const remoteSha = fetchTracking(root, local, opts);
  const head = revParse(dir, "HEAD", opts);
  // already on origin: no push, but still make sure a PR exists when it adds commits to the docs branch
  if (!remoteSha || remoteSha !== head) {
    const lease = remoteSha && !isAncestor(dir, remoteSha, "HEAD", opts) ? [`--force-with-lease=refs/heads/${local}:${remoteSha}`] : [];
    const p = git(dir, ["push", ...lease, "origin", `HEAD:refs/heads/${local}`], { ...opts, timeout: 120000 });
    if (!p.ok) return { ok: false, pushed: false, pr: null, message: `push of ${local} to origin failed: ${firstLine(p.err || p.out)}` };
    git(root, ["update-ref", `refs/remotes/origin/${local}`, head], opts);
  }
  const subjects = git(dir, ["log", "--format=%s", "HEAD", ...base.map((b) => `^${b}`)], opts).out.split(/\r?\n/).filter(Boolean);
  // one line without " % ^: gh may be a .cmd shim on Windows, whose arguments cannot hold them
  const flat = (s) => s.replace(/["%^\r\n]+/g, " ").trim();
  const title = flat(subjects.length === 1 ? subjects[0] : `docs: updates from worktree ${local.slice(DOCS_WT_PREFIX.length)}`);
  const body = flat(`Doc edits from the parallel worktree branch ${local} (doc-keeper): ${subjects.join("; ")}`);
  let pr = null;
  try {
    pr = openPrIfNone(root, shared, local, { title, body });
  } catch {
    const repo = originRepo(root);
    pr = repo ? { url: `https://github.com/${repo}/compare/${shared}...${local}?expand=1`, existed: false } : null;
  }
  const url = pr?.url && pr.url !== local ? pr.url : null;
  const what = !url ? `open a PR from ${local} into ${shared} on your git host` : pr.existed ? `PR into ${shared}: ${url}` : /\/compare\//.test(url) ? `open the PR into ${shared}: ${url}` : `opened PR into ${shared}: ${url}`;
  return { ok: true, pushed: true, pr: url, message: `pushed ${local} to origin; ${what}` };
}

/**
 * Syncs the docs worktree with `origin/<docsBranch>`:
 * - attaches the worktree if missing
 * - fetches `origin/<docsBranch>`
 * - main checkout: fast-forwards when the worktree is clean; with `push: true` rebases diverged commits and pushes `<docsBranch>`
 * - parallel worktree (`docs-wt/<name>`): rebases local commits onto it when the tree is clean (a conflict aborts the rebase
 *   and fails naming the files); with `push: true` pushes `docs-wt/<name>` and opens or reuses its PR into `<docsBranch>`
 */
export function syncDocsWorktree(root, cfg = loadConfig(root), { push = false } = {}) {
  const branch = cfg.docsBranch;
  if (!branch) return { ok: true, pulled: false, pushed: false, dirty: false, message: "docsBranch is disabled" };
  const att = attachDocsWorktree(root, cfg, { fetch: true });
  if (!att.ok) return { ok: false, pulled: false, pushed: false, dirty: false, message: att.error };

  const dir = att.path;
  const local = att.branch;
  const parallel = local !== branch;
  const opts = bgOpts(root);
  const dirty = isDocsDirty(root, cfg);
  let pulled = false;
  let pushed = false;
  let pr = null;
  let pushNote = null;

  if (hasOrigin(root)) {
    const f = git(root, ["fetch", "--no-tags", "--quiet", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`], opts);
    const remoteSha = f.ok ? revParse(root, `refs/remotes/origin/${branch}`, opts) : null;
    const localSha = revParse(dir, "HEAD", opts);
    if (parallel) {
      if (remoteSha && localSha && remoteSha !== localSha && !isAncestor(dir, remoteSha, localSha, opts)) {
        if (dirty) {
          return { ok: true, pulled: false, pushed: false, dirty: true, message: `${cfg.docsDir}/ has uncommitted changes; skipped rebase onto origin/${branch} (commit them with sync --commit "<msg>" --push)` };
        }
        const up = `refs/remotes/origin/${branch}`;
        const pushedRef = `refs/remotes/origin/${local}`;
        const rebaseOpts = { ...opts, env: cleanEnv({ DOC_KEEPER_BACKGROUND: "1", GIT_EDITOR: "true" }) };
        let rebasing = false;
        let m;
        if (isAncestor(dir, localSha, remoteSha, opts)) m = git(dir, ["merge", "--ff-only", up], opts);
        // a squash-merged PR: everything this branch changes is already in origin/<docsBranch>, so take it as is
        else if (netChangeIn(dir, "HEAD", up, opts)) m = git(dir, ["reset", "--keep", up], opts);
        else {
          rebasing = true;
          // the pushed part was squash-merged: replay only the commits made after the last push
          const squashed = revParse(root, pushedRef, opts) && isAncestor(dir, pushedRef, "HEAD", opts) && !isAncestor(dir, pushedRef, up, opts) && netChangeIn(dir, pushedRef, up, opts);
          m = git(dir, squashed ? ["rebase", "--onto", up, pushedRef] : ["rebase", up], rebaseOpts);
        }
        if (!m.ok) {
          const files = git(dir, ["diff", "--name-only", "--diff-filter=U"], opts).out.split(/\r?\n/).filter(Boolean);
          if (rebasing) git(dir, ["rebase", "--abort"], opts);
          const named = files.length ? `conflict in ${files.join(", ")}` : firstLine(m.err || m.out) || "rebase failed";
          return {
            ok: false,
            pulled: false,
            pushed: false,
            dirty: false,
            message:
              `${cfg.docsDir}/ (${local}) could not be rebased onto origin/${branch}: ${named}. The rebase was aborted; your commits are kept on ${local}. ` +
              `Resolve in ${cfg.docsDir}/: git rebase origin/${branch}, fix the files, git add them, git rebase --continue, then run sync --push ` +
              `(for features/0-overview/version-control.md take the origin/${branch} version and re-run your vc-set / vc-add / vc-feature commands)`,
          };
        }
        pulled = true;
      }
      if (push) {
        const p = pushDocsWtBranch(root, cfg, dir, local, opts);
        if (!p.ok) return { ok: false, pulled, pushed: false, dirty, message: p.message };
        pushed = p.pushed;
        pr = p.pr;
        pushNote = p.message;
      }
    } else {
      if (remoteSha && localSha && remoteSha !== localSha) {
        if (dirty) {
          return { ok: true, pulled: false, pushed: false, dirty: true, message: `docs/ has uncommitted changes; skipped pull from origin/${branch}` };
        }
        const m = git(dir, ["merge", "--ff-only", `refs/remotes/origin/${branch}`], opts);
        if (m.ok) pulled = true;
        else if (push) {
          // Attempt rebase on top of remote when pushing
          const rb = git(dir, ["rebase", `refs/remotes/origin/${branch}`], opts);
          if (!rb.ok) {
            git(dir, ["rebase", "--abort"], opts);
            return { ok: false, pulled: false, pushed: false, dirty: false, message: `docs/ diverged from origin/${branch}; resolve manually in ${cfg.docsDir}/` };
          }
          pulled = true;
        } else {
          return { ok: true, pulled: false, pushed: false, dirty: false, message: `docs/ diverged from origin/${branch}; run doc-keeper sync --push or merge in ${cfg.docsDir}/` };
        }
      }
      if (push) {
        const p = git(dir, ["push", "-u", "origin", branch], opts);
        if (!p.ok) return { ok: false, pulled, pushed: false, dirty, message: `push to origin/${branch} failed: ${firstLine(p.err || p.out)}` };
        pushed = true;
      }
    }
  }

  const parts = [];
  if (att.created) parts.push(`attached ${cfg.docsDir}/ worktree (${local})`);
  if (pulled) parts.push(parallel ? `rebased ${local} onto origin/${branch}` : `pulled origin/${branch}`);
  if (pushNote) parts.push(pushNote);
  else if (pushed) parts.push(`pushed ${branch}`);
  return { ok: true, pulled, pushed, dirty, pr, created: att.created, message: parts.length ? parts.join("; ") : `${cfg.docsDir}/ is up to date (${local})` };
}

/**
 * Stages all changes in `<root>/<docsDir>`, commits them on the docs worktree's branch (`<docsBranch>`, or `docs-wt/<name>`
 * in a parallel worktree), and optionally pushes (see syncDocsWorktree).
 * Returns { ok, committed, pushed, sha, pr, message }.
 */
export function commitDocsChanges(root, cfg = loadConfig(root), message, { push = false } = {}) {
  const branch = cfg.docsBranch;
  if (!branch) return { ok: false, committed: false, pushed: false, sha: null, message: "docsBranch is disabled" };
  const att = attachDocsWorktree(root, cfg, { fetch: false });
  if (!att.ok) return { ok: false, committed: false, pushed: false, sha: null, message: att.error };
  const dir = att.path;
  const opts = bgOpts(root);

  git(dir, ["add", "-A"], opts);
  if (git(dir, ["diff", "--cached", "--quiet"], opts).ok) {
    if (push && hasOrigin(root) && att.branch !== branch) {
      const s = syncDocsWorktree(root, cfg, { push: true });
      return { ok: s.ok, committed: false, pushed: s.pushed, sha: revParse(dir, "HEAD", opts), pr: s.pr ?? null, message: `no doc changes to commit; ${s.message}` };
    }
    return { ok: true, committed: false, pushed: false, sha: revParse(dir, "HEAD", opts), message: "no doc changes to commit" };
  }
  const c = git(dir, ["commit", "-q", "-m", message], opts);
  if (!c.ok) return { ok: false, committed: false, pushed: false, sha: null, message: firstLine(c.err || c.out) };
  let sha = revParse(dir, "HEAD", opts);
  let pushed = false;
  let pr = null;
  let note = "";
  if (push && hasOrigin(root)) {
    const s = syncDocsWorktree(root, cfg, { push: true });
    if (!s.ok) return { ok: false, committed: true, pushed: false, sha, message: `committed ${sha?.slice(0, 7) ?? ""} on ${att.branch}; ${s.message}` };
    pushed = s.pushed;
    pr = s.pr ?? null;
    sha = revParse(dir, "HEAD", opts);
    if (att.branch !== branch) note = `; ${s.message}`;
  }
  const tail = att.branch !== branch ? note : pushed ? ` and pushed to origin/${branch}` : "";
  return { ok: true, committed: true, pushed, sha, pr, message: `committed ${sha?.slice(0, 7) ?? ""} on ${att.branch}${tail}` };
}

/** `git worktree list --porcelain` as [{ path, branch (short name or null), prunable }]. */
function listWorktrees(root, opts) {
  const r = git(root, ["worktree", "list", "--porcelain"], opts);
  const out = [];
  let cur = null;
  for (const line of r.ok ? r.stdout.split(/\r?\n/) : []) {
    if (line.startsWith("worktree ")) {
      cur = { path: path.resolve(line.slice(9)), branch: null, prunable: false };
      out.push(cur);
    } else if (cur && line.startsWith("branch refs/heads/")) cur.branch = line.slice("branch refs/heads/".length);
    else if (cur && line.startsWith("prunable")) cur.prunable = true;
  }
  return out;
}

const isDocsBranch = (cfg, b) => !!b && (b === cfg.docsBranch || b.startsWith(DOCS_WT_PREFIX));

/** The live game worktrees (not docs worktrees) as [{ path, docs (its docs folder), branch (its docs branch, docsLocalBranch) }]. */
function gameWorktrees(wts, cfg) {
  return wts
    .filter((w) => !w.prunable && !isDocsBranch(cfg, w.branch) && fs.existsSync(w.path))
    .map((w) => ({ path: w.path, docs: path.join(w.path, cfg.docsDir), branch: docsLocalBranch(w.path, cfg) }));
}

const docsWtBranches = (root, opts) => {
  const r = git(root, ["for-each-ref", "--format=%(refname:short)", `refs/heads/${DOCS_WT_PREFIX}`], opts);
  return r.ok ? r.out.split(/\r?\n/).filter(Boolean) : [];
};

/** The PR of head in a state ("open" | "merged") as { url, number, headRefOid? }, or null (none, no gh, no GitHub origin). */
function findPr(root, head, state) {
  if (state === "open") return findOpenPr(root, head);
  if (!originRepo(root)) return null;
  const gh = resolveCommand("gh");
  if (!gh) return null;
  const r = spawnResolved(gh, ["pr", "list", "--head", head, "--state", state, "--json", "url,number,headRefOid"], { cwd: root, encoding: "utf8", env: cleanEnv(), timeout: 120000 });
  if (r.status !== 0) return null;
  try {
    const pr = JSON.parse(String(r.stdout ?? "").trim() || "[]")[0];
    return pr?.url ? { url: String(pr.url), number: Number(pr.number) || null, headRefOid: pr.headRefOid ? String(pr.headRefOid) : null } : null;
  } catch {
    return null;
  }
}

/**
 * Lists the docs worktrees and `docs-wt/*` branches: [{ path (null: no worktree), game (the game worktree it belongs to, or
 * null), branch, ahead, behind (vs origin/<docsBranch>, else the local <docsBranch>; null when there is no base), dirty, pr
 * (open PR URL or null) }].
 * `prs: false` skips the gh lookups.
 */
export function listDocsWorktrees(root, cfg = loadConfig(root), { prs = true } = {}) {
  const shared = cfg.docsBranch;
  if (!shared) return { base: null, rows: [] };
  const opts = bgOpts(root);
  const base = revParse(root, `refs/remotes/origin/${shared}`, opts) ? `origin/${shared}` : revParse(root, `refs/heads/${shared}`, opts) ? shared : null;
  const rows = [];
  const seen = new Set();
  const wts = listWorktrees(root, opts);
  const games = gameWorktrees(wts, cfg);
  const gameOf = (p, b) => games.find((g) => (p && samePath(g.docs, p)) || g.branch === b)?.path ?? null;
  const row = (p, b, prunable = false) => {
    let ahead = null;
    let behind = null;
    if (base) {
      const c = git(root, ["rev-list", "--left-right", "--count", `${base}...refs/heads/${b}`], opts);
      if (c.ok) [behind, ahead] = c.out.split(/\s+/).map(Number);
    }
    const dirty = p && !prunable && fs.existsSync(p) ? git(p, ["status", "--porcelain=v1"], { env: cleanEnv() }).out.length > 0 : false;
    const pr = prs && b.startsWith(DOCS_WT_PREFIX) ? findPr(root, b, "open")?.url ?? null : null;
    rows.push({ path: p, game: gameOf(p, b), branch: b, ahead, behind, dirty, prunable, pr });
    seen.add(b);
  };
  for (const wt of wts) if (wt.branch && (wt.branch === shared || wt.branch.startsWith(DOCS_WT_PREFIX))) row(wt.path, wt.branch, wt.prunable);
  for (const b of docsWtBranches(root, opts)) if (!seen.has(b)) row(null, b);
  return { base, rows };
}

/**
 * Removes `docs-wt/*` branches whose game worktree is gone: a branch is deleted (local, and on origin when its PR is merged
 * or origin/<docsBranch> holds it) when it has no open PR and no unpushed commits (commits in neither origin/<docsBranch>
 * nor origin/<branch>), or its PR is merged and nothing is unpushed. Every other one is kept with the reason.
 * Returns { removed: [branch], kept: [{ branch, reason }] }.
 */
export function pruneDocsWorktrees(root, cfg = loadConfig(root)) {
  const shared = cfg.docsBranch;
  const removed = [];
  const kept = [];
  if (!shared) return { removed, kept };
  const opts = bgOpts(root);
  const origin = hasOrigin(root);
  if (origin) git(root, ["fetch", "--no-tags", "--quiet", "origin", `+refs/heads/${shared}:refs/remotes/origin/${shared}`], { ...opts, timeout: 120000 });
  git(root, ["worktree", "prune"], opts);
  const wts = listWorktrees(root, opts);
  const inUse = new Set(wts.map((w) => w.branch).filter(Boolean));
  const games = new Set(gameWorktrees(wts, cfg).map((g) => g.branch));
  for (const b of docsWtBranches(root, opts)) {
    if (inUse.has(b)) {
      kept.push({ branch: b, reason: "checked out in a docs worktree" });
      continue;
    }
    if (games.has(b)) {
      kept.push({ branch: b, reason: "its game worktree still exists" });
      continue;
    }
    const remoteSha = origin ? fetchTracking(root, b, opts) : null;
    // a merged PR whose head is this branch's tip: everything was pushed (a squash merge leaves no ancestry, and GitHub
    // may have deleted the remote branch), so it goes
    const tip = revParse(root, `refs/heads/${b}`, opts);
    const mergedPr = origin ? findPr(root, b, "merged") : null;
    if (mergedPr?.headRefOid && mergedPr.headRefOid === tip) {
      if (findPr(root, b, "open")) {
        kept.push({ branch: b, reason: "has an open PR" });
        continue;
      }
      const d = git(root, ["branch", "-D", b], opts);
      if (!d.ok) {
        kept.push({ branch: b, reason: firstLine(d.err || d.out) });
        continue;
      }
      if (remoteSha && git(root, ["push", "origin", "--delete", b], { ...opts, timeout: 120000 }).ok) git(root, ["update-ref", "-d", `refs/remotes/origin/${b}`], opts);
      removed.push(b);
      continue;
    }
    const bases = [revParse(root, `refs/remotes/origin/${shared}`, opts) ? `refs/remotes/origin/${shared}` : `refs/heads/${shared}`];
    if (remoteSha) bases.push(`refs/remotes/origin/${b}`);
    const unpushed = countOnly(root, `refs/heads/${b}`, bases.filter((r) => revParse(root, r, opts)), opts);
    if (unpushed === null || unpushed > 0) {
      kept.push({ branch: b, reason: `${unpushed ?? "?"} unpushed commit(s); push them with sync --push from a worktree on ${b}, or delete it by hand` });
      continue;
    }
    if (findPr(root, b, "open")) {
      kept.push({ branch: b, reason: "has an open PR" });
      continue;
    }
    // the remote branch is gone-safe only when its current tip is what a merged PR merged, or already in the docs branch
    // (an older merged PR does not cover newer commits pushed after it)
    const merged = remoteSha ? mergedPr?.headRefOid === remoteSha || isAncestor(root, remoteSha, `refs/remotes/origin/${shared}`, opts) : false;
    // pushed but neither merged nor in the docs branch (e.g. no gh): only the local copy goes, origin keeps the branch
    const d = git(root, ["branch", "-D", b], opts);
    if (!d.ok) {
      kept.push({ branch: b, reason: firstLine(d.err || d.out) });
      continue;
    }
    if (remoteSha && merged) {
      if (git(root, ["push", "origin", "--delete", b], { ...opts, timeout: 120000 }).ok) git(root, ["update-ref", "-d", `refs/remotes/origin/${b}`], opts);
    }
    removed.push(b);
  }
  return { removed, kept };
}

/**
 * The path of a docs file inside the docs git tree: the docs branch is an orphan branch mounted at `<root>/<docsDir>`, so
 * its tree is rooted at `docsDir` (`docs/features/x.md` -> `features/x.md`; `docs` -> `.`). Without a docs branch the
 * docs live in the code tree and the path is kept.
 */
export function docsGitPath(cfg, rel) {
  const p = String(rel ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  if (!cfg.docsBranch) return p;
  if (p === cfg.docsDir) return ".";
  return p.startsWith(`${cfg.docsDir}/`) ? p.slice(cfg.docsDir.length + 1) : p;
}

/** The ref holding the docs: `refs/heads/<docsBranch>`, else `origin/<docsBranch>`, else `HEAD` when docsBranch is disabled. */
export function docsRef(root, cfg = loadConfig(root)) {
  if (!cfg.docsBranch) return "HEAD";
  const env = { env: cleanEnv() };
  if (git(root, ["rev-parse", "--verify", "--quiet", `refs/heads/${cfg.docsBranch}`], env).ok) return `refs/heads/${cfg.docsBranch}`;
  if (git(root, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${cfg.docsBranch}`], env).ok) return `origin/${cfg.docsBranch}`;
  return `refs/heads/${cfg.docsBranch}`;
}

/**
 * The commit to tag for the docs: in a parallel game worktree `origin/<docsBranch>` (fetched first; else `docsRef`), else
 * the docs worktree HEAD when attached, else `docsRef` (null when there is none).
 */
export function docsTipSha(root, cfg = loadConfig(root)) {
  if (cfg.docsBranch && isLinkedWorktree(root)) {
    // a parallel worktree tags the shared branch: its docs-wt/* commits reach docs only through the docs PR
    const opts = bgOpts(root);
    if (hasOrigin(root)) git(root, ["fetch", "--no-tags", "--quiet", "origin", `+refs/heads/${cfg.docsBranch}:refs/remotes/origin/${cfg.docsBranch}`], { ...opts, timeout: 120000 });
    return revParse(root, `refs/remotes/origin/${cfg.docsBranch}`, opts) ?? revParse(root, docsRef(root, cfg), opts);
  }
  const attached = cfg.docsBranch && isDocsWorktreeAttached(root, cfg);
  return attached ? revParse(docsWorktreePath(root, cfg), "HEAD", { env: cleanEnv() }) : revParse(root, docsRef(root, cfg), { env: cleanEnv() });
}

/**
 * Tags a docs commit as `docs/<version>` (e.g. `docs/1.0.0-v10`), optionally pushing the tag. `sha`: the commit to tag
 * (default: the docs worktree HEAD when attached, else the docs branch `docsRef`).
 */
export function tagDocsRelease(root, cfg = loadConfig(root), version, { message = null, push = false, sha: at = null } = {}) {
  const clean = String(version ?? "").trim().replace(/^docs\//, "");
  if (!clean || !/^[A-Za-z0-9._-]+$/.test(clean)) return { ok: false, tag: null, message: `invalid release version "${version}"` };
  const tag = `docs/${clean}`;
  const target = root;
  const opts = bgOpts(root);
  const sha = at ? revParse(root, at, opts) : docsTipSha(root, cfg);
  if (!sha) return { ok: false, tag, message: at ? `unknown commit "${at}"` : "docs branch has no commits yet" };
  const t = git(target, ["tag", "-a", tag, "-m", message || `Docs snapshot for ${clean}`, sha], opts);
  if (!t.ok) return { ok: false, tag, message: firstLine(t.err || t.out) };
  let pushed = false;
  if (push && hasOrigin(root)) {
    const p = git(target, ["push", "origin", `refs/tags/${tag}`], opts);
    if (!p.ok) return { ok: false, tag, message: `created tag ${tag}, but push failed: ${firstLine(p.err || p.out)}` };
    pushed = true;
  }
  const warning = at ? null : untaggedDocsWarning(root, cfg);
  return { ok: true, tag, sha, pushed, warning, message: `tagged ${tag} at ${sha.slice(0, 7)}${pushed ? " (pushed)" : ""}${warning ? `; warning: ${warning}` : ""}` };
}

/**
 * In a parallel game worktree whose docs-wt/* branch has commits not on origin/<docsBranch>: a one-line warning that they
 * are not in a tag of the shared branch; else null.
 */
export function untaggedDocsWarning(root, cfg = loadConfig(root)) {
  if (!cfg.docsBranch || !isLinkedWorktree(root) || !isDocsWorktreeAttached(root, cfg)) return null;
  const opts = bgOpts(root);
  const up = `refs/remotes/origin/${cfg.docsBranch}`;
  if (!revParse(root, up, opts)) return null;
  const dir = docsWorktreePath(root, cfg);
  const n = countOnly(dir, "HEAD", [up], opts);
  if (!n) return null;
  return `${n} commit(s) on ${checkedOutBranch(dir) ?? "this docs branch"} are not in the tag (it tags origin/${cfg.docsBranch}); merge the docs PR first`;
}
