// Agent hooks: `node .doc-keeper/hooks/agent.mjs session-start|prompt --agent claude|codex|pi`.
// session-start re-installs a missing git hook line, starts a graph rebuild and a status refresh in the background when
// HEAD moved, then both events print the notice (merged docs, failed or skipped job, stale docs) as
// hookSpecificOutput.additionalContext, led by a reminder line while this machine misses a requirement (requirements.mjs,
// quick check; it starts `cli.mjs requirements --refresh` in the background when its cache is old). Prints nothing inside
// a doc-keeper job (DOC_KEEPER_BACKGROUND=1); never fails.
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "../lib/config.mjs";
import { revParse, spawnDetachedCli, topLevel } from "../lib/git.mjs";
import { notice } from "../lib/notice.mjs";
import { checkRequirements, reminderLine } from "../lib/requirements.mjs";
import { readJson, stateDir, stateFile, lockStale } from "../lib/state.mjs";
import { gitHookState, installGitHook, installPostCheckoutHook } from "../lib/wiring.mjs";
import { attachDocsWorktree, isDocsWorktreeAttached } from "../lib/worktree.mjs";

/** The command that attaches docs/ again, for the person or agent. */
const FIX_COMMAND = ".doc-keeper/doc-keeper.bat sync (Windows) or .doc-keeper/doc-keeper.command sync (macOS)";

const EVENTS = { "session-start": "SessionStart", prompt: "UserPromptSubmit" };

/** Background graph rebuild when graph.json is missing or built for another HEAD (one at a time). */
function refreshGraph(root, state, head) {
  const out = path.join(root, "graphify-out");
  let sha = "";
  try {
    sha = fs.readFileSync(path.join(out, ".doc-keeper-sha"), "utf8").trim();
  } catch {
    sha = "";
  }
  if (fs.existsSync(path.join(out, "graph.json")) && sha === head) return;
  const holder = readJson(stateFile(state, "graph", "build", ".lock"));
  if (holder && !lockStale(holder, 20 * 60000)) return;
  spawnDetachedCli(root, ["graph"]);
}

/**
 * Returns whether the git hook line is installed (after re-installing it when missing), or undefined when the hook has a
 * problem (then the quick check reads the hook file cached by the full check).
 */
function sessionStart(root, lines) {
  const hook = gitHookState(root);
  let installed = !!hook.installed;
  if (!hook.installed && !hook.problem && installGitHook(root).changed) {
    lines.push("doc-keeper: re-installed the git pre-push hook line.");
    installed = true;
  }
  installPostCheckoutHook(root);
  const cfg = loadConfig(root);
  if (cfg.docsBranch && !isDocsWorktreeAttached(root, cfg)) {
    const att = attachDocsWorktree(root, cfg, { fetch: true });
    if (att.ok && att.created) lines.push(`doc-keeper: attached ${cfg.docsDir}/ worktree (${cfg.docsBranch} branch).`);
    else if (!att.ok && att.error) lines.push(`doc-keeper: could not attach ${cfg.docsDir}/ (${att.branch ?? cfg.docsBranch} branch): ${att.error}`, `doc-keeper: fix it, then run ${FIX_COMMAND}`);
  }
  const state = stateDir(root);
  const head = revParse(root, "HEAD");
  if (!head) return hook.problem ? undefined : installed;
  refreshGraph(root, state, head);
  if (readJson(path.join(state, "status-cache.json"))?.head !== head) spawnDetachedCli(root, ["status", "--cache"]);
  return hook.problem ? undefined : installed;
}

/** The reminder line while a requirement is missing, or null; never throws. */
function requirementsReminder(root, hookInstalled) {
  try {
    return reminderLine(checkRequirements(root, { quick: true, hookInstalled }).results);
  } catch {
    return null;
  }
}

function main() {
  if (process.env.DOC_KEEPER_BACKGROUND === "1") return;
  const event = process.argv[2];
  if (!EVENTS[event]) return;
  const root = topLevel(process.cwd());
  if (!root || !fs.existsSync(path.join(root, ".doc-keeper", "cli.mjs"))) return;
  const lines = [];
  const hookInstalled = event === "session-start" ? sessionStart(root, lines) : undefined;
  const reminder = requirementsReminder(root, hookInstalled);
  if (reminder) lines.unshift(reminder);
  lines.push(...notice(root));
  if (lines.length) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: EVENTS[event], additionalContext: lines.join("\n") } }) + "\n");
}

try {
  main();
} catch (e) {
  process.stderr.write(`doc-keeper: hook skipped (${String(e?.message ?? e).split(/\r?\n/)[0]})\n`);
}
process.exitCode = 0;
