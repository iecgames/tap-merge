#!/usr/bin/env node
// The docs menu for people: double-click .doc-keeper/doc-keeper.bat (Windows) or doc-keeper.command (macOS), or run
// `node .doc-keeper/menu.mjs [1-10] [--yes] [--unit <id>]` to do one action without the menu. It only calls cli.mjs / setup.mjs as
// a child process. The repo is the folder above .doc-keeper/, whatever the current folder is.
import path from "node:path";
import readline from "node:readline";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chooseAgent } from "./lib/agents.mjs";
import { loadConfig } from "./lib/config.mjs";
import { cleanEnv, currentBranch, git, topLevel } from "./lib/git.mjs";
import { BOOTSTRAP_BRANCH, draftGate, pendingDraftWork, pendingStaleWork } from "./lib/preflight.mjs";
import { sameRealPath } from "./hooks/pre-push.mjs";

const KIT = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(KIT);
const CLI = path.join(KIT, "cli.mjs");
const say = (s = "") => process.stdout.write(`${s}\n`);

const USAGE = `usage: node .doc-keeper/menu.mjs [1-10] [--yes] [--unit <id>]    (or double-click doc-keeper.bat / doc-keeper.command)

  (no action)   the menu (needs a terminal)
  1             status: which docs are out of date or missing
  2             draft docs for all code that has none, in batches (pushes doc-keeper/bootstrap, opens a PR if none exists)
  3             draft a doc for one unit (--unit <id>; without it, pick from a list in a terminal)
  4             refresh the code graph, docs index and asset map (pushes doc-keeper/refresh, opens a PR if none exists)
  5             fill missing doc summaries and terms, in batches (pushes doc-keeper/bootstrap, opens a PR if none exists)
  6             run everything now: update stale docs, draft all missing docs, fill summaries, refresh (opens PRs; runs
                \`cli.mjs upkeep --full\`: everything now, without the auto.max* limits)
  7             sync docs/ worktree with origin/<docsBranch>
  8             lint docs: validate front matter, links and version-control tables
  9             setup this machine: check/install requirements, wire hooks and attach docs/ worktree
  10            game info: the game's full name, short name and code in doc-keeper.json (asks in a terminal; prints it otherwise)
  --yes         answer the confirmation of 2, 3, 4, 5 and 6 with yes (without a terminal every question is answered no)

The PRs of 2-6 are squash-merged by doc-keeper when the run completes (auto.mergePrs in doc-keeper.json; false turns it off).
Upkeep runs 2, 5 and 4 on its own after push jobs (see the README, "What runs automatically").

Exit codes: 0 done, 1 error or refused.`;

const MENU = [
  "  1. Status: which docs are out of date or missing",
  "  2. Draft docs for all code that has none (in batches; opens a PR)",
  "  3. Draft a doc for one unit (pick from a list)",
  "  4. Refresh the code graph, docs index and asset map (opens a PR)",
  "  5. Fill missing doc summaries and terms (opens a PR)",
  "  6. Run everything now: update stale docs, draft all missing docs, fill summaries, refresh (opens PRs)",
  "  7. Sync docs/ worktree with origin/docs",
  "  8. Lint docs (front matter, links, version-control tables)",
  "  9. Setup this machine & wire hooks",
  "  10. Game info: full name, short name and code (doc-keeper.json)",
  "  Q. Quit",
];

const interactive = !!process.stdin.isTTY;
let rl = null;
let closed = false;
let yes = false;

/** Asks a question; the default (when there is no terminal, on Enter, or when input ends) is `def`. */
function ask(question, def = "") {
  if (!interactive) return Promise.resolve(def);
  if (closed) return Promise.resolve(null);
  if (!rl) {
    rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.on("SIGINT", () => rl.close());
    rl.on("close", () => (closed = true));
  }
  return new Promise((resolve) => {
    const onClose = () => resolve(null);
    rl.once("close", onClose);
    rl.question(question, (a) => {
      rl.off("close", onClose);
      resolve(a.trim() || def);
    });
  });
}

async function confirm(question) {
  if (yes) return true;
  const a = await ask(`${question} [y/N] `, "n");
  if (a !== null && /^y(es)?$/i.test(a)) return true;
  say(interactive ? "not confirmed" : `${question}\nnot confirmed; pass --yes`);
  return false;
}

const ignore = () => {};

/** Runs `node cli.mjs <args>` in the repo. Output is inherited, or with capture stdout is captured (and echoed by the caller). */
function runCli(args, { capture = false } = {}) {
  const live = rl && !closed;
  if (live) {
    rl.pause();
    // readline put the terminal in raw mode; give the child a normal one so Ctrl+C reaches it.
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
  }
  process.on("SIGINT", ignore);
  try {
    const r = spawnSync(process.execPath, [CLI, ...args], {
      cwd: ROOT,
      env: cleanEnv(),
      encoding: "utf8",
      stdio: capture ? ["inherit", "pipe", "inherit"] : "inherit",
      maxBuffer: 1 << 28,
    });
    return { status: r.status ?? 1, stdout: r.stdout ?? "" };
  } finally {
    process.off("SIGINT", ignore);
    if (live && !closed) {
      if (process.stdin.isTTY) process.stdin.setRawMode(true);
      rl.resume();
    }
  }
}

/**
 * Drafts need doc-keeper on origin's default branch, at this checkout's kit version (the draft job starts there). { def }
 * when ready, else { refusal }.
 */
const draftReady = () => draftGate(ROOT, { warn: say });

/**
 * Preflight of the draft actions: origin has doc-keeper; the work still to do on origin's default branch (when
 * origin/doc-keeper/bootstrap is an open drafts branch, counted with its docs): the uncovered units, or with `summaries`
 * the number of docs without summary or terms; an agent CLI exists. { def, agent, units, missing, continuing } or { code }
 * (already printed, or 0 when there is nothing to do; no agent is needed then).
 */
function draftPreflight({ summaries = false } = {}) {
  const ready = draftReady();
  if (ready.refusal) {
    say(ready.refusal);
    return { code: 1 };
  }
  const { def } = ready;
  const dk = BOOTSTRAP_BRANCH;
  const cfg = loadConfig(ROOT);
  const { units, missing, continuing } = pendingDraftWork(ROOT, cfg, def);
  if (continuing) say(`doc-keeper: origin/${dk} is an open drafts branch; drafts continue on it.`);
  if (summaries && !missing) {
    say(continuing ? `every doc has a summary and terms (with the open drafts PR ${dk}; merge it)` : "every doc has a summary and terms");
    return { code: 0 };
  }
  if (!summaries && !units.length) {
    say(continuing ? `the open drafts PR (${dk}) already covers every unit; merge it` : "doc-keeper: every unit has a doc");
    return { code: 0 };
  }
  const agent = chooseAgent(ROOT, cfg);
  if (!agent) {
    const override = git(ROOT, ["config", "--get", "doc-keeper.agent"]).out;
    say(`doc-keeper: no agent CLI found (tried: ${override || (cfg.agent ?? []).join(", ")})`);
    return { code: 1 };
  }
  return { def, agent: agent.name, units, missing, continuing };
}

/** The confirmation's sentence on the self-merging PR (config auto.mergePrs), with a leading space; "" when it is off. */
const mergeNote = () => (loadConfig(ROOT).auto.mergePrs ? ` doc-keeper squash-merges the PR when the run completes (auto.mergePrs: false in doc-keeper.json turns this off).` : "");

const showUnits = (units) => units.forEach((u, i) => say(`  ${i + 1}. ${u.glob} (${u.files} files)`));
const exit01 = (r) => (r.status === 0 ? 0 : 1);

function status() {
  return exit01(runCli(["status"]));
}

async function draftAll() {
  const pre = draftPreflight();
  if (pre.code !== undefined) return pre.code;
  const { units } = pre;
  for (const u of units) say(`  ${u.glob} (${u.files} files)`);
  const size = loadConfig(ROOT).draftBatchSize;
  const count = pre.continuing ? `${units.length} more docs (continuing the open drafts PR)` : `${units.length} docs`;
  const question = `Draft ${count} with ${pre.agent} in batches of ${size}? It starts from origin/${pre.def}, can take a long time, and pushes doc-keeper/bootstrap (opening a PR if none exists).${mergeNote()}`;
  if (!(await confirm(question))) return 0;
  return exit01(runCli(["draft", "all"]));
}

async function draftOne(unitId) {
  const pre = draftPreflight();
  if (pre.code !== undefined) return pre.code;
  const { units } = pre;
  let unit;
  if (unitId) {
    unit = units.find((u) => u.id === unitId);
    if (!unit) {
      say(`doc-keeper: ${unitId} is not an uncovered unit. Uncovered: ${units.map((u) => u.id).join(", ")}`);
      return 1;
    }
  } else {
    showUnits(units);
    const a = await ask(`Pick a unit [1-${units.length}, Enter to go back]: `, "");
    if (!a) return 0;
    unit = /^\d+$/.test(a) ? units[Number(a) - 1] : undefined;
    if (!unit) {
      say("not a number from the list");
      return 0;
    }
  }
  if (!(await confirm(`Draft a doc for ${unit.glob} with ${pre.agent}? It starts from origin/${pre.def}, takes minutes, and pushes doc-keeper/bootstrap (opening a PR if none exists).${mergeNote()}`))) return 0;
  return exit01(runCli(["draft", unit.id]));
}

/** Option 4: the generated docs on doc-keeper/refresh (a PR). Needs doc-keeper on origin's default branch, no agent. */
async function refreshAction() {
  const ready = draftReady();
  if (ready.refusal) {
    say(ready.refusal);
    return 1;
  }
  if (!(await confirm(`Refresh the code graph, docs index and asset map? It starts from origin/${ready.def}, builds the graph (a few minutes), and pushes doc-keeper/refresh (opening a PR if none exists).${mergeNote()}`))) return 0;
  return exit01(runCli(["refresh"]));
}

/** Option 5: the missing summary/terms of the docs on doc-keeper/bootstrap (a PR); preflight and confirmation as option 2. */
async function fillSummaries() {
  const pre = draftPreflight({ summaries: true });
  if (pre.code !== undefined) return pre.code;
  const size = loadConfig(ROOT).draftBatchSize;
  const count = `${pre.missing} doc(s)${pre.continuing ? " (continuing the open drafts PR)" : ""}`;
  const question = `Fill the missing summary and terms of ${count} with ${pre.agent} in batches of ${size}? It starts from origin/${pre.def}, can take a long time, and pushes doc-keeper/bootstrap (opening a PR if none exists).${mergeNote()}`;
  if (!(await confirm(question))) return 0;
  return exit01(runCli(["draft", "summaries"]));
}

/**
 * Option 6: upkeep's whole sequence now (`cli.mjs upkeep --full`): stale docs, every uncovered unit, every doc without summary
 * or terms, then the refresh; no auto.max* caps. The work is counted on origin/<default> as upkeep does. An agent is needed
 * only when there is agent work; the refresh needs none.
 */
async function runAll() {
  const ready = draftReady();
  if (ready.refusal) {
    say(ready.refusal);
    return 1;
  }
  const { def } = ready;
  const cfg = loadConfig(ROOT);
  const stale = pendingStaleWork(ROOT, cfg, def).count;
  const { units, missing, continuing } = pendingDraftWork(ROOT, cfg, def);
  if (continuing) say(`doc-keeper: origin/${BOOTSTRAP_BRANCH} is an open drafts branch; the run continues on it.`);
  say(`stale or no-code docs: ${stale}; uncovered units: ${units.length}; docs without summary or terms: ${missing}`);
  let work = "nothing to update, draft or fill; only the refresh would run";
  let who = "";
  if (stale + units.length + missing > 0) {
    const agent = chooseAgent(ROOT, cfg);
    if (!agent) {
      const override = git(ROOT, ["config", "--get", "doc-keeper.agent"]).out;
      say(`doc-keeper: no agent CLI found (tried: ${override || (cfg.agent ?? []).join(", ")})`);
      return 1;
    }
    who = ` with ${agent.name}`;
    work = `${stale} stale doc(s), ${units.length} undocumented unit(s), ${missing} doc(s) without summary/terms`;
  }
  const question = `Run everything now${who}: ${work}, then refresh? It starts from origin/${def}, can take a long time, and pushes doc-keeper/bootstrap and doc-keeper/refresh (opening PRs if none exist).${mergeNote()}`;
  if (!(await confirm(question))) return 0;
  return exit01(runCli(["upkeep", "--full"]));
}

const syncDocs = () => exit01(runCli(["sync"]));
const lintAction = () => exit01(runCli(["lint"]));
const setupAction = () => {
  const r = spawnSync(process.execPath, [path.join(KIT, "setup.mjs"), "--requirements"], { cwd: ROOT, stdio: "inherit", env: cleanEnv(), windowsHide: true });
  return r.status === 0 ? 0 : 1;
};

const gameInfoAction = () => exit01(runCli(["game-info"]));

const ACTIONS = { 1: status, 2: draftAll, 3: draftOne, 4: refreshAction, 5: fillSummaries, 6: runAll, 7: syncDocs, 8: lintAction, 9: setupAction, 10: gameInfoAction };

async function menu() {
  const name = path.basename(ROOT);
  for (;;) {
    if (closed) return 0;
    say();
    say(`doc-keeper — ${name} (${currentBranch(ROOT) ?? "detached HEAD"})`);
    for (const line of MENU) say(line);
    const a = await ask("Choose: ", "");
    if (a === null || /^q(uit)?$/i.test(a)) return 0;
    if (!a) continue;
    if (!Object.hasOwn(ACTIONS, a)) {
      say("not an option; type 1-10 or Q");
      continue;
    }
    say();
    await ACTIONS[a]();
  }
}

export async function main(argv) {
  let action = null;
  let unit;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--yes" || a === "-y") yes = true;
    else if (a === "--unit") unit = argv[++i];
    else if (a === "--help" || a === "-h") {
      say(USAGE);
      return 0;
    } else if (!action && !a.startsWith("-")) action = a;
    else {
      say(USAGE);
      return 1;
    }
  }
  if ((action && !Object.hasOwn(ACTIONS, action)) || (action === "3" && !unit && !interactive) || (!action && !interactive) || (unit !== undefined && action !== "3") || (action === "3" && unit === undefined && argv.includes("--unit"))) {
    say(USAGE);
    return 1;
  }
  const top = topLevel(ROOT);
  if (!top || !sameRealPath(top, ROOT)) {
    say(`doc-keeper: ${ROOT} is not the top folder of a git repository`);
    return 1;
  }
  try {
    return action ? await ACTIONS[action](unit) : await menu();
  } finally {
    rl?.close();
  }
}

// Runs only when started directly.
if (process.argv[1] && sameRealPath(process.argv[1], fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (e) {
    say(`doc-keeper: menu failed: ${e?.message ?? e}`);
    process.exitCode = 1;
  }
}
