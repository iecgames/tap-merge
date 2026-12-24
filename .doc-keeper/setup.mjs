#!/usr/bin/env node
// Sets up doc-keeper in the repo around this folder: `node .doc-keeper/setup.mjs` wires hooks, agent configs and MCP
// (idempotent; it never commits), `--check` reports what is missing (exit 1) or uncommitted (exit 2), `--uninstall`
// removes everything setup added. Setup ends by starting the graph build in the background (`--graph-wait` or
// DOC_KEEPER_GRAPH_WAIT=1: in the foreground), printing the files to commit and the table of this machine's requirements
// (`--no-table`: not; `--no-game-note`: no game-info note, for setup-repo, which fills or asks for the game info after). `--requirements` (the .doc-keeper/setup.bat / setup.command launchers) first installs every missing
// requirement (lib/requirements.mjs) and exits 0 only when all of them pass.
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolveCommand } from "./lib/agents.mjs";
import { configWarnings, loadConfig, readRawConfig } from "./lib/config.mjs";
import { readGameInfo } from "./lib/game-info.mjs";
import { cleanEnv, commonDir, git, revParse, topLevel } from "./lib/git.mjs";
import { checkRequirements, ensureGraphify, formatTable, installRequirements } from "./lib/requirements.mjs";
import { checkWiring, installWiring, setupFiles, uninstallWiring } from "./lib/wiring.mjs";
import { attachDocsWorktree } from "./lib/worktree.mjs";

const KIT = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(KIT);
const say = (s) => process.stdout.write(`${s}\n`);
const samePath = (a, b) => (process.platform === "win32" ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b));

const graphCommandSet = (root) => {
  const c = loadConfig(root).graph?.command;
  return Array.isArray(c) ? c.length > 0 : !!c;
};

/** The setup files that are not committed yet (untracked, changed, or missing from HEAD). */
export function uncommittedSetupFiles(root) {
  const files = setupFiles(root);
  const st = git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", ...files]).stdout;
  const dirty = String(st).split("\0").filter((e) => e.length > 3).map((e) => e.slice(3));
  return files.filter((f) => {
    if (dirty.some((d) => (f.endsWith("/") ? d.startsWith(f) : d === f))) return true;
    const probe = f.endsWith("/") ? `${f}cli.mjs` : f;
    return !git(root, ["cat-file", "-e", `HEAD:${probe}`]).ok;
  });
}

function graphNeeded(root) {
  const out = path.join(root, "graphify-out");
  let sha = "";
  try {
    sha = fs.readFileSync(path.join(out, ".doc-keeper-sha"), "utf8").trim();
  } catch {
    sha = "";
  }
  return !fs.existsSync(path.join(out, "graph.json")) || sha !== (revParse(root, "HEAD") ?? "");
}

/**
 * Starts `cli.mjs graph` detached, its output in <git-common-dir>/doc-keeper/jobs/graph-<timestamp>.log. Returns the log path.
 * Not spawnDetachedCli (git.mjs): that one ignores the output, and this build writes it to the log file the person is shown.
 */
function startGraphBuild(root) {
  const jobs = path.join(commonDir(root), "doc-keeper", "jobs");
  fs.mkdirSync(jobs, { recursive: true });
  const log = path.join(jobs, `graph-${new Date().toISOString().replace(/[:.]/g, "-")}.log`);
  const fd = fs.openSync(log, "a");
  try {
    const child = spawn(process.execPath, [path.join(KIT, "cli.mjs"), "graph"], { cwd: root, detached: true, stdio: ["ignore", fd, fd], windowsHide: true, env: cleanEnv() });
    child.on("error", () => {});
    child.unref();
  } finally {
    fs.closeSync(fd);
  }
  return log;
}

/** The launchers that must stay executable (100755) in git, so a double-click works on macOS. */
export const EXEC_FILES = [".doc-keeper/doc-keeper.command"];

/** The index mode of a file ("" when it is not tracked). */
const fileMode = (root, file) => git(root, ["ls-files", "-s", "--", file]).out.split(/\s+/)[0];

/** What to append to the "Commit:" line when a launcher would be committed without its executable bit. */
const chmodHint = (root, toCommit) => {
  if (!toCommit.includes(".doc-keeper/")) return "";
  const need = EXEC_FILES.filter((f) => fs.existsSync(path.join(root, f)) && fileMode(root, f) !== "100755");
  return need.length ? ` (and run: git add --chmod=+x ${need.join(" ")})` : "";
};

/** The line printed when doc-keeper.json has no game info (null when it has). An invalid one is a config warning instead. */
export function gameInfoNote(root) {
  const { game, problems } = readGameInfo(root);
  if (!game) return "doc-keeper: no game info yet (full name, short name, code, bundle id): run node .doc-keeper/cli.mjs game-info (menu option 10) and commit doc-keeper.json";
  if (!problems.length && !game.bundleId) return "doc-keeper: no bundle id in the game info yet: run node .doc-keeper/cli.mjs game-info --bundle-id auto (or --bundle-id <id>) and commit doc-keeper.json";
  return null;
}

function install(root, args = []) {
  const { changed, messages } = installWiring(root);
  for (const m of messages) say(m);
  const cfg = loadConfig(root);
  if (cfg.docsBranch) {
    const att = attachDocsWorktree(root, cfg, { fetch: false });
    if (att.ok && att.created) say(`doc-keeper: attached ${cfg.docsDir}/ worktree (${cfg.docsBranch} branch)`);
    else if (!att.ok && att.error) say(`doc-keeper: ${att.error}`);
  }
  // A copy on Windows loses the executable bit; a tracked launcher must stay 100755 so a double-click works on macOS.
  for (const f of EXEC_FILES) {
    const mode = fileMode(root, f);
    if (mode && mode !== "100755" && git(root, ["update-index", "--chmod=+x", "--", f]).ok) say(`doc-keeper: marked ${f} executable in the index; commit it`);
  }
  if (!graphCommandSet(root)) {
    const g = ensureGraphify();
    if (g.message) say(g.message);
    if (!g.ok) return 1;
  }
  const wait = args.includes("--graph-wait") || process.env.DOC_KEEPER_GRAPH_WAIT === "1";
  if (graphNeeded(root) && !wait) say(`doc-keeper: building the code graph in the background (log: ${startGraphBuild(root)})`);
  else if (graphNeeded(root)) {
    const r = spawnSync(process.execPath, [path.join(KIT, "cli.mjs"), "graph"], { cwd: root, stdio: ["ignore", "inherit", "inherit"], windowsHide: true });
    if (r.status !== 0) say("doc-keeper: the graph build failed; it is retried at the next agent session (node .doc-keeper/cli.mjs graph).");
  }
  const gameNote = args.includes("--no-game-note") ? null : gameInfoNote(root);
  if (gameNote) say(gameNote);
  const toCommit = uncommittedSetupFiles(root);
  if (toCommit.length) say(`doc-keeper: set up${changed.length ? "" : " (nothing changed)"}. Commit: ${toCommit.join(" ")}${chmodHint(root, toCommit)}`);
  else say(`doc-keeper: set up${changed.length ? "" : " (nothing changed)"}; nothing to commit.`);
  return 0;
}

function check(root) {
  const { missing, warnings } = checkWiring(root);
  if (!graphCommandSet(root) && !resolveCommand("graphify")) missing.push("graphify on PATH");
  for (const w of [...warnings, ...configWarnings(readRawConfig(root))]) say(w);
  const gameNote = gameInfoNote(root);
  if (gameNote) say(gameNote);
  if (missing.length) {
    say(`doc-keeper: setup is incomplete: ${missing.join("; ")}. Run: node .doc-keeper/setup.mjs`);
    return 1;
  }
  const toCommit = uncommittedSetupFiles(root);
  if (toCommit.length) {
    say(`doc-keeper: set up, but these setup files are not committed: ${toCommit.join(" ")}. Commit them${chmodHint(root, toCommit)}.`);
    return 2;
  }
  say("doc-keeper: set up and committed.");
  return 0;
}

function uninstall(root) {
  const { changed } = uninstallWiring(root);
  fs.rmSync(path.join(root, "graphify-out"), { recursive: true, force: true });
  fs.rmSync(path.join(commonDir(root), "doc-keeper"), { recursive: true, force: true });
  fs.rmSync(KIT, { recursive: true, force: true });
  say(`doc-keeper: removed .doc-keeper/${changed.length ? `, ${changed.join(", ")}` : ""}. docs/ is kept. Commit the removal.`);
  return 0;
}

function printTable(results) {
  say("doc-keeper: this machine:");
  say(formatTable(results));
  const bad = results.filter((r) => r.ok === false);
  if (!bad.length) return;
  say(`doc-keeper: missing: ${bad.map((r) => r.label).join(", ")}. Fix the lines above, or run node .doc-keeper/setup.mjs --requirements.`);
  if (results.some((r) => r.ok === true && /outside PATH/.test(r.detail ?? ""))) say("doc-keeper: some tools are not on PATH yet: open a new terminal / restart the agent.");
}

async function main(args) {
  const root = topLevel(ROOT);
  if (!root || !samePath(root, ROOT)) {
    say(`doc-keeper: ${ROOT} is not the top folder of a git repository (.doc-keeper/ must sit at the repo root)`);
    return 1;
  }
  if (args.includes("--check")) return check(root);
  if (args.includes("--uninstall")) return uninstall(root);
  if (args.includes("--requirements")) {
    // Everything this machine needs first (graphify before the graph build), then the wiring of this clone.
    say("doc-keeper: installing what this machine needs...");
    const req = await installRequirements(root, { log: (s) => say(`doc-keeper: ${s}`), interactive: !!(process.stdin.isTTY && process.stdout.isTTY) });
    const code = install(root, args);
    printTable(req.results);
    return code === 0 && req.ok ? 0 : 1;
  }
  const code = install(root, args);
  if (!args.includes("--no-table")) printTable(checkRequirements(root).results);
  return code;
}

/** Is `a` the same file as `b`? Real paths on both sides, case-insensitive on win32. */
function sameRealPath(a, b) {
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

// Runs only when started directly, so other scripts can import the helpers above.
if (process.argv[1] && sameRealPath(process.argv[1], fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (e) {
    say(`doc-keeper: setup failed: ${e?.message ?? e}`);
    process.exitCode = 1;
  }
}
