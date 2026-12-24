// Called by the marked block in the git pre-push hook: `node .doc-keeper/hooks/pre-push.mjs <remote> <url>` with git's
// pre-push lines on stdin. For each pushed branch that may need doc work it starts `cli.mjs job run` detached and prints
// one line. While this machine misses a requirement (requirements.mjs, quick check) it prints the reminder instead and
// starts no job. It never fails the push and finishes in well under 2 s (the relevance check stops after about 1 s).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rangeNeedsJob } from "../lib/analysis.mjs";
import { loadConfig } from "../lib/config.mjs";
import { RESERVED, ZERO, defaultBranch, git, isAncestor, rootCommit, spawnDetachedCli } from "../lib/git.mjs";
import { checkRequirements, reminderLine } from "../lib/requirements.mjs";

const CHECK_MS = 1000;

/** The `from` of a pushed range: the old remote sha, else merge-base with origin's default branch, else the root commit. */
export function rangeStart(root, localSha, remoteSha) {
  if (remoteSha && !ZERO.test(remoteSha) && git(root, ["cat-file", "-e", `${remoteSha}^{commit}`]).ok) {
    if (isAncestor(root, remoteSha, localSha)) return remoteSha;
    const mb = git(root, ["merge-base", remoteSha, localSha]).out;
    if (mb) return mb;
  }
  const def = defaultBranch(root);
  const mb = def ? git(root, ["merge-base", def, localSha]).out : "";
  return mb || rootCommit(root, localSha);
}

function main() {
  if (process.env.DOC_KEEPER_BACKGROUND === "1") return;
  const deadline = Date.now() + CHECK_MS;
  const [remote] = process.argv.slice(2);
  if (remote !== "origin") return;
  const root = process.cwd();
  let reminder = null;
  try {
    // The hook is running, so it is installed.
    reminder = reminderLine(checkRequirements(root, { quick: true, hookInstalled: true }).results, { agent: false });
  } catch {
    reminder = null;
  }
  if (reminder) {
    process.stdout.write(reminder + "\n");
    return;
  }
  let input = "";
  try {
    input = fs.readFileSync(0, "utf8");
  } catch {
    return;
  }
  const cfg = loadConfig(root);
  for (const line of input.split(/\r?\n/)) {
    const [localRef, localSha, remoteRef, remoteSha] = line.trim().split(/\s+/);
    if (!localRef || !localSha || ZERO.test(localSha)) continue;
    if (!remoteRef?.startsWith("refs/heads/")) continue;
    const branch = remoteRef.slice("refs/heads/".length);
    // docs branch and lite/* (generated playable projects) hold no code to document
    if (branch === "main" || branch === "master" || (cfg.docsBranch && branch === cfg.docsBranch) || branch.startsWith("lite/") || branch.startsWith("doc-keeper/") || RESERVED.has(branch)) continue;
    if (!git(root, ["cat-file", "-e", `${localSha}:.doc-keeper/cli.mjs`]).ok || !git(root, ["cat-file", "-e", `${localSha}:doc-keeper.json`]).ok) {
      process.stdout.write("doc-keeper: commit .doc-keeper/ and doc-keeper.json first\n");
      continue;
    }
    const from = rangeStart(root, localSha, remoteSha);
    if (!from || from === localSha) continue;
    const need = rangeNeedsJob(root, from, localSha, deadline);
    if (!need.needed) continue;
    const n = git(root, ["rev-list", "--count", `${from}..${localSha}`]).out || "?";
    spawnDetachedCli(root, ["job", "run", "--branch", branch, "--from", from, "--to", localSha]);
    process.stdout.write(`doc-keeper: docs check queued for ${branch} (${n} commits)\n`);
  }
}

/** Is `a` the same file as `b`? Real paths on both sides (git may pass a non-canonical one), case-insensitive on win32. */
export function sameRealPath(a, b) {
  const real = (p) => {
    let r;
    try {
      r = fs.realpathSync.native(p);
    } catch {
      r = path.resolve(p);
    }
    return process.platform === "win32" ? r.toLowerCase() : r;
  };
  return real(a) === real(b);
}

if (process.argv[1] && sameRealPath(process.argv[1], fileURLToPath(import.meta.url))) {
  try {
    main();
  } catch (e) {
    process.stdout.write(`doc-keeper: pre-push check skipped (${String(e?.message ?? e).split(/\r?\n/)[0]})\n`);
  }
  process.exitCode = 0;
}
