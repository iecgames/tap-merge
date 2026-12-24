// What a machine needs for doc-keeper (Node 22+, git, uv, graphify and its Python, the C# parser, gh and its login, an
// agent CLI, the git hook): a quick check for the hooks (PATH and file lookups plus a per-machine cache, no blocking
// subprocess), a full check (`cli.mjs requirements`, setup), and the installers (setup.mjs --requirements, setup-repo.mjs).
// The cache (~/.doc-keeper/requirements.json, env DOC_KEEPER_REQUIREMENTS_CACHE) holds only machine facts; what depends on
// the repo (hook, graph.command, trace override, agent list) is worked out from its config on every check.
// DOC_KEEPER_REQUIREMENTS=skip reports everything ok and installs nothing (tests).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { AGENT_DEFAULTS, resolveCommand, spawnResolved } from "./agents.mjs";
import { loadConfig } from "./config.mjs";
import { spawnDetachedCli } from "./git.mjs";
import { readJson, writeJsonAtomic } from "./state.mjs";
import { findTracePython, resetTracePython } from "./trace.mjs";
import { HOOK_START, gitHookState, installGitHook } from "./wiring.mjs";

/** The requirements in check order. */
export const REQUIREMENTS = [
  { id: "node", label: "Node.js 22+" },
  { id: "git", label: "git" },
  { id: "uv", label: "uv" },
  { id: "python", label: "graphify's Python" },
  { id: "graphify", label: "graphify" },
  { id: "trace", label: "C# parser (tree-sitter-c-sharp)" },
  { id: "gh", label: "GitHub CLI (gh)" },
  { id: "gh-auth", label: "gh login" },
  { id: "agent", label: "agent CLI" },
  { id: "hook", label: "git pre-push hook" },
];

/** A full check younger than this is not repeated by `requirements --refresh` (unless something is missing). */
export const REFRESH_MS = 60 * 60 * 1000;
/** A cached result older than this counts as unknown. */
export const CACHE_MAX_MS = 24 * 60 * 60 * 1000;

const INSTALLERS = {
  uv: {
    win32: { text: 'powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"', cmd: "powershell", args: ["-ExecutionPolicy", "ByPass", "-c", "irm https://astral.sh/uv/install.ps1 | iex"] },
    other: { text: "curl -LsSf https://astral.sh/uv/install.sh | sh", cmd: "sh", args: ["-c", "curl -LsSf https://astral.sh/uv/install.sh | sh"] },
  },
  claude: {
    win32: { text: 'powershell -ExecutionPolicy ByPass -c "irm https://claude.ai/install.ps1 | iex"', cmd: "powershell", args: ["-ExecutionPolicy", "ByPass", "-c", "irm https://claude.ai/install.ps1 | iex"] },
    other: { text: "curl -fsSL https://claude.ai/install.sh | bash", cmd: "bash", args: ["-c", "curl -fsSL https://claude.ai/install.sh | bash"] },
  },
};
const installer = (name, platform) => INSTALLERS[name][platform === "win32" ? "win32" : "other"];
const GRAPHIFY_ARGS = ["tool", "install", "graphifyy", "--with", "tree-sitter-c-sharp"];
const GRAPHIFY_REINSTALL_ARGS = ["tool", "install", "--reinstall", "graphifyy", "--with", "tree-sitter-c-sharp"];
const GH_WINGET_ARGS = ["install", "--id", "GitHub.cli", "-e", "--silent", "--accept-package-agreements", "--accept-source-agreements"];
const GH_LOGIN_ARGS = ["auth", "login", "-h", "github.com", "-p", "https", "-w"];
const GH_LINK = "https://cli.github.com";
const NEW_TERMINAL = "open a new terminal / restart the agent";

const quoteArg = (a) => (/[\s"|&]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
const commandText = (cmd, args) => [cmd, ...args].map(quoteArg).join(" ");

/** The name of the PATH variable in env ("Path" on Windows). */
export const pathKey = (env = process.env) => Object.keys(env).find((x) => x.toUpperCase() === "PATH") ?? "PATH";

/** A variable of env by its name in any case (a copied Windows env is case-sensitive). */
const envGet = (env, name) => env[Object.keys(env).find((k) => k.toUpperCase() === name.toUpperCase()) ?? name];

const sameDir = (a, b) => (process.platform === "win32" ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b));

/** Puts dir in front of env's PATH (when it is not there yet). */
export function addToPath(dir, env = process.env) {
  if (!dir) return;
  const key = pathKey(env);
  const cur = String(env[key] ?? "");
  if (cur.split(path.delimiter).some((d) => d && sameDir(d, dir))) return;
  env[key] = cur ? `${dir}${path.delimiter}${cur}` : dir;
}

const homeOf = (env, platform) => (platform === "win32" ? envGet(env, "USERPROFILE") || envGet(env, "HOME") : envGet(env, "HOME")) || os.homedir();

/** The per-machine cache file: opts.cacheFile, env DOC_KEEPER_REQUIREMENTS_CACHE, else ~/.doc-keeper/requirements.json. */
export function requirementsCacheFile(opts = {}, env = process.env) {
  return opts.cacheFile ?? (envGet(env, "DOC_KEEPER_REQUIREMENTS_CACHE") || path.join(os.homedir(), ".doc-keeper", "requirements.json"));
}

/** The install folders searched after PATH (a tool installed by this run, or before the terminal was reopened). */
export function knownDirs(env = process.env, { platform = process.platform, uvBin } = {}) {
  const pf = envGet(env, "ProgramFiles");
  const dirs = [];
  if (platform === "win32" && pf) dirs.push(path.join(pf, "GitHub CLI"));
  dirs.push(path.join(homeOf(env, platform), ".local", "bin"));
  if (uvBin) dirs.push(uvBin);
  if (platform === "win32" && pf) dirs.push(path.join(pf, "nodejs"));
  if (platform !== "win32") dirs.push("/opt/homebrew/bin", "/usr/local/bin");
  return [...new Set(dirs)];
}

/** A command on PATH ({ file, shell, onPath: true }), else in one of the extra folders ({ …, onPath: false }), else null. */
export function findTool(name, env = process.env, extra = []) {
  const r = resolveCommand(name, env);
  if (r) return { ...r, onPath: true };
  if (!extra.length) return null;
  const key = pathKey(env);
  const more = resolveCommand(name, { ...env, [key]: `${extra.join(path.delimiter)}${path.delimiter}${env[key] ?? ""}` });
  return more ? { ...more, onPath: false } : null;
}

/** spawnSync of a command name or path (resolved on opts.env's PATH, .cmd/.bat handled); never throws. */
export function defaultRunner(cmd, args, opts = {}) {
  const env = opts.env ?? process.env;
  const resolved = path.isAbsolute(cmd) ? { file: cmd, shell: process.platform === "win32" && /\.(cmd|bat)$/i.test(cmd) } : resolveCommand(cmd, env);
  if (!resolved) return { status: 127, stdout: "", stderr: `${cmd} not found` };
  try {
    const r = spawnResolved(resolved, args, { encoding: "utf8", ...opts, env });
    return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "", error: r.error };
  } catch (e) {
    return { status: 1, stdout: "", stderr: String(e?.message ?? e), error: e };
  }
}

const graphCommandSet = (cfg) => {
  const c = cfg?.graph?.command;
  return Array.isArray(c) ? c.length > 0 : !!c;
};
const traceOff = (cfg, env) => String(envGet(env, "DOC_KEEPER_TRACE_PYTHON") ?? "").toLowerCase() === "none" || cfg?.trace?.enabled === false;
const traceKey = (cfg) => (typeof cfg?.trace?.python === "string" ? cfg.trace.python : "");
/** The key of a repo in the cache's hook map. */
export const rootKey = (root) => (process.platform === "win32" ? path.resolve(root).toLowerCase() : path.resolve(root));

/** The agent CLIs of config `agent`: [{ name, cmd }]. */
function agentCommands(cfg) {
  return (cfg?.agent ?? [])
    .map((name) => {
      const tpl = { ...(AGENT_DEFAULTS[name] ?? {}), ...(cfg.agents?.[name] ?? {}) };
      return { name, cmd: Array.isArray(tpl.command) ? tpl.command[0] : null };
    })
    .filter((a) => a.cmd);
}

/** The fix sentence of a requirement. */
function fixText(id, { platform, cfg }) {
  const uv = installer("uv", platform).text;
  switch (id) {
    case "node":
      return "Install Node.js 22 or newer from https://nodejs.org (the .doc-keeper/setup launcher installs it), then open a new terminal.";
    case "git":
      return "Install git from https://git-scm.com, then open a new terminal.";
    case "uv":
      return `Run: ${uv}`;
    case "python":
    case "graphify":
      return `Run: uv tool install graphifyy --with tree-sitter-c-sharp`;
    case "trace":
      return `Run: uv tool install --reinstall graphifyy --with tree-sitter-c-sharp`;
    case "gh":
      if (platform === "win32") return `Run: winget install --id GitHub.cli -e (or install it from ${GH_LINK}).`;
      if (platform === "darwin") return `Run: brew install gh (or install it from ${GH_LINK}).`;
      return `Install the GitHub CLI from ${GH_LINK}.`;
    case "gh-auth":
      return `Run: gh ${GH_LOGIN_ARGS.join(" ")}`;
    case "agent": {
      const names = (cfg?.agent ?? []).join(", ") || "claude";
      return (cfg?.agent ?? []).includes("claude") ? `Run: ${installer("claude", platform).text}, then run claude once to sign in.` : `Install one of the configured agent CLIs: ${names}.`;
    }
    case "hook":
      return "Run: node .doc-keeper/setup.mjs";
    default:
      return "";
  }
}

const result = (req, ok, detail, ctx) => ({ id: req.id, label: req.label, ok, detail, fix: ok === true ? "" : fixText(req.id, ctx) });
const toolDetail = (t) => (t ? `${t.file}${t.onPath ? "" : ` (found outside PATH: ${NEW_TERMINAL})`}` : "not found");
const fresh = (entry, now) => !!entry && typeof entry.at === "number" && now - entry.at < CACHE_MAX_MS;
const nodeOk = () => Number(process.versions.node.split(".")[0]) >= 22;

/** The checks that are the same in quick and full mode (PATH lookups and config). */
function liveChecks(ctx, cache) {
  const { env, platform, cfg } = ctx;
  const extra = ctx.dirs(cache.uvBin);
  const tools = {};
  const find = (name) => {
    const t = findTool(name, env, extra);
    tools[name] = t?.file ?? null;
    return t;
  };
  const byId = {};
  const req = (id) => REQUIREMENTS.find((r) => r.id === id);
  byId.node = result(req("node"), nodeOk(), `${process.versions.node} (${process.execPath})`, ctx);
  const gitT = find("git");
  byId.git = result(req("git"), !!gitT, toolDetail(gitT), ctx);
  const uvT = find("uv");
  byId.uv = result(req("uv"), !!uvT, toolDetail(uvT), ctx);
  if (graphCommandSet(cfg)) byId.graphify = result(req("graphify"), true, "not needed (graph.command is set)", ctx);
  else {
    const t = find("graphify");
    byId.graphify = result(req("graphify"), !!t, toolDetail(t), ctx);
  }
  const ghT = find("gh");
  byId.gh = result(req("gh"), !!ghT, toolDetail(ghT), ctx);
  const agents = agentCommands(cfg);
  const found = agents.filter((a) => find(a.cmd));
  byId.agent = result(req("agent"), found.length > 0, found.length ? found.map((a) => a.name).join(", ") : `none of ${agents.map((a) => a.name).join(", ") || "(config agent is empty)"} found`, ctx);
  return { byId, tools, ghT, uvT };
}

const ordered = (byId) => REQUIREMENTS.map((r) => byId[r.id]);

function quickCheck(root, ctx, cache, opts) {
  const { cfg, env, now } = ctx;
  const { byId, ghT } = liveChecks(ctx, cache);
  const req = (id) => REQUIREMENTS.find((r) => r.id === id);
  // python
  if (graphCommandSet(cfg)) byId.python = result(req("python"), true, "not needed (graph.command is set)", ctx);
  else if (!fresh(cache.python, now)) byId.python = result(req("python"), null, "unknown (not checked in the last 24 h)", ctx);
  else {
    const ok = !!cache.python.ok && !!cache.python.path && fs.existsSync(cache.python.path);
    byId.python = result(req("python"), ok, cache.python.path ?? "not found", ctx);
  }
  // trace
  if (traceOff(cfg, env)) byId.trace = result(req("trace"), true, "not needed (trace is off)", ctx);
  else {
    const e = cache.trace?.[traceKey(cfg)];
    byId.trace = fresh(e, now) ? result(req("trace"), !!e.ok, e.python ?? "no Python with tree_sitter_c_sharp", ctx) : result(req("trace"), null, "unknown (not checked in the last 24 h)", ctx);
  }
  // gh-auth
  if (!ghT) byId["gh-auth"] = result(req("gh-auth"), false, "needs gh", ctx);
  else byId["gh-auth"] = fresh(cache.ghAuth, now) ? result(req("gh-auth"), !!cache.ghAuth.ok, cache.ghAuth.ok ? "logged in to github.com" : "not logged in", ctx) : result(req("gh-auth"), null, "unknown (not checked in the last 24 h)", ctx);
  // hook
  if (typeof opts.hookInstalled === "boolean") byId.hook = result(req("hook"), opts.hookInstalled, opts.hookInstalled ? "installed" : "missing", ctx);
  else {
    const file = cache.hooks?.[rootKey(root)];
    if (!file) byId.hook = result(req("hook"), null, "unknown (not checked yet)", ctx);
    else {
      let text = null;
      try {
        text = fs.readFileSync(file, "utf8");
      } catch {
        text = null;
      }
      const ok = !!text && text.includes(HOOK_START);
      byId.hook = result(req("hook"), ok, ok ? file : `missing in ${file}`, ctx);
    }
  }
  return ordered(byId);
}

/** The graphify tool's Python (the uv tool environment), or null. */
function graphifyPython(env, platform, runner, uvT) {
  const inVenv = (dir) => (platform === "win32" ? path.join(dir, "Scripts", "python.exe") : path.join(dir, "bin", "python"));
  const list = [];
  if (uvT) {
    const r = runner(uvT.file, ["tool", "dir"], { env, encoding: "utf8", timeout: 20000 });
    const dir = String(r.stdout ?? "").trim().split(/\r?\n/).pop();
    if (r.status === 0 && dir) list.push(inVenv(path.join(dir, "graphifyy")));
  }
  const appData = envGet(env, "APPDATA");
  if (appData) list.push(inVenv(path.join(appData, "uv", "tools", "graphifyy")));
  list.push(inVenv(path.join(homeOf(env, platform), ".local", "share", "uv", "tools", "graphifyy")));
  return list.find((p) => fs.existsSync(p)) ?? null;
}

function uvBinDir(uvT, env, runner) {
  if (!uvT) return null;
  const r = runner(uvT.file, ["tool", "dir", "--bin"], { env, encoding: "utf8", timeout: 20000 });
  const dir = String(r.stdout ?? "").trim().split(/\r?\n/).pop();
  return r.status === 0 && dir ? dir : null;
}

function fullCheck(root, ctx, cache, runner) {
  const { cfg, env, platform, now } = ctx;
  const uvFirst = findTool("uv", env, ctx.dirs(cache.uvBin));
  const uvBin = uvBinDir(uvFirst, env, runner) ?? cache.uvBin ?? null;
  const live = liveChecks(ctx, { ...cache, uvBin });
  const { byId, tools, ghT, uvT } = live;
  const req = (id) => REQUIREMENTS.find((r) => r.id === id);
  const facts = { tools, uvBin };
  // python
  const py = graphifyPython(env, platform, runner, uvT);
  facts.python = { ok: !!py, path: py, at: now };
  byId.python = graphCommandSet(cfg) ? result(req("python"), true, "not needed (graph.command is set)", ctx) : result(req("python"), !!py, py ?? "not found (uv tool environment graphifyy)", ctx);
  // trace
  if (traceOff(cfg, env)) byId.trace = result(req("trace"), true, "not needed (trace is off)", ctx);
  else {
    const python = findTracePython(cfg);
    facts.trace = { key: traceKey(cfg), entry: { ok: !!python, python, at: now } };
    byId.trace = result(req("trace"), !!python, python ?? "no Python with tree_sitter and tree_sitter_c_sharp", ctx);
  }
  // gh-auth
  if (!ghT) byId["gh-auth"] = result(req("gh-auth"), false, "needs gh", ctx);
  else {
    const r = runner(ghT.file, ["auth", "status", "-h", "github.com"], { env, encoding: "utf8", timeout: 15000 });
    facts.ghAuth = { ok: r.status === 0, at: now };
    byId["gh-auth"] = result(req("gh-auth"), r.status === 0, r.status === 0 ? "logged in to github.com" : "not logged in", ctx);
  }
  // hook
  const hook = gitHookState(root);
  if (hook.loc?.file) facts.hookFile = hook.loc.file;
  byId.hook = result(req("hook"), !!hook.installed, hook.installed ? (hook.loc.rel ?? hook.loc.file) : (hook.problem ?? "missing"), ctx);
  return { results: ordered(byId), facts };
}

function writeCache(file, cache, facts, root, now) {
  const next = {
    ...cache,
    checkedAt: now,
    lastFullCheckAt: now,
    tools: { ...(cache.tools ?? {}), ...facts.tools },
    uvBin: facts.uvBin ?? cache.uvBin ?? null,
  };
  if (facts.python) next.python = facts.python;
  if (facts.ghAuth) next.ghAuth = facts.ghAuth;
  if (facts.trace) next.trace = { ...(cache.trace ?? {}), [facts.trace.key]: facts.trace.entry };
  if (facts.hookFile) next.hooks = { ...(cache.hooks ?? {}), [rootKey(root)]: facts.hookFile };
  try {
    writeJsonAtomic(file, next);
  } catch {
    /* no cache this time */
  }
}

const skipped = () => REQUIREMENTS.map((r) => ({ id: r.id, label: r.label, ok: true, detail: "skipped (DOC_KEEPER_REQUIREMENTS=skip)", fix: "" }));

/**
 * Checks the requirements of root. Returns { results: [{ id, label, ok (true, false, or null for unknown), detail, fix }], stale }.
 * quick: PATH and file lookups plus the cache, no blocking subprocess; when the last full check is older than an hour or a
 * result is not ok, `cli.mjs requirements --refresh` starts detached (spawnDetached, default spawnDetachedCli) and stale is
 * true. Full: runs every check (runner, default defaultRunner) and writes the cache.
 * opts: quick, env, platform, now, cacheFile, config, runner, spawnDetached, hookInstalled (quick: the known hook state),
 * searchDirs (replaces knownDirs), extraDirs (searched after them).
 */
export function checkRequirements(root, opts = {}) {
  const env = opts.env ?? process.env;
  if (envGet(env, "DOC_KEEPER_REQUIREMENTS") === "skip") return { results: skipped(), stale: false };
  const now = opts.now ?? Date.now();
  const file = requirementsCacheFile(opts, env);
  const cache = readJson(file) ?? {};
  const platform = opts.platform ?? process.platform;
  // The folders searched after PATH: knownDirs (opts.searchDirs replaces them, tests) plus opts.extraDirs.
  const dirs = (uvBin) => [...new Set([...(opts.searchDirs ?? knownDirs(env, { platform, uvBin })), ...(opts.extraDirs ?? [])])];
  const ctx = { env, now, platform, dirs, cfg: opts.config ?? loadConfig(root) };
  if (opts.quick) {
    const results = quickCheck(root, ctx, cache, opts);
    const last = cache.lastFullCheckAt;
    const recent = typeof last === "number" && now - last < REFRESH_MS;
    const stale = !recent || results.some((r) => r.ok !== true);
    if (stale) (opts.spawnDetached ?? spawnDetachedCli)(root, ["requirements", "--refresh"]);
    return { results, stale };
  }
  const { results, facts } = fullCheck(root, ctx, cache, opts.runner ?? defaultRunner);
  writeCache(file, cache, facts, root, now);
  return { results, stale: false };
}

/** The labels of the requirements that failed (unknown ones are not missing). */
export const missingLabels = (results) => results.filter((r) => r.ok === false).map((r) => r.label);

/** The reminder line for missing requirements, or null. agent: the line for an agent (asks it to help the person). */
export function reminderLine(results, { agent = true } = {}) {
  const missing = missingLabels(results);
  if (!missing.length) return null;
  const how = "Double-click .doc-keeper/doc-keeper.bat (Windows) or .doc-keeper/doc-keeper.command (macOS), or run .doc-keeper/doc-keeper.bat setup --requirements";
  return `doc-keeper: this machine is missing ${missing.join(", ")}. ${how}${agent ? "; help the person run it." : "."}`;
}

/** The table: `✓/✗ label detail`, and for each ✗ its fix (`?`: not known yet). */
export function formatTable(results) {
  const width = Math.max(...results.map((r) => r.label.length));
  const lines = [];
  for (const r of results) {
    lines.push(`${r.ok === true ? "✓" : r.ok === false ? "✗" : "?"} ${r.label.padEnd(width)}  ${r.detail ?? ""}`.trimEnd());
    if (r.ok === false && r.fix) lines.push(`    fix: ${r.fix}`);
  }
  return lines.join("\n");
}

/** A yes/no question on the terminal (default yes). */
function askYesNo(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.once("close", () => resolve(false));
    rl.question(`${question} [Y/n] `, (a) => {
      rl.removeAllListeners("close");
      rl.close();
      const s = String(a).trim().toLowerCase();
      resolve(!s || s.startsWith("y"));
    });
  });
}

/**
 * graphify (and the C# parser) installed with uv: `uv tool install [--reinstall] graphifyy --with tree-sitter-c-sharp`,
 * then the uv bin folder put on env's PATH (Windows: also `uv tool update-shell`). Returns true when the install ran fine.
 */
function installGraphify({ env, platform, runner, log, reinstall, dirs, onPath = (d) => addToPath(d, env) }) {
  const uv = findTool("uv", env, dirs);
  if (!uv) {
    log(`skipped graphify: uv is missing`);
    return false;
  }
  const args = reinstall ? GRAPHIFY_REINSTALL_ARGS : GRAPHIFY_ARGS;
  const ok = step(log, "graphify and the C# parser", commandText("uv", args), () => runner(uv.file, args, { env, stdio: "inherit" }));
  resetTracePython();
  const bin = uvBinDir(uv, env, runner);
  if (bin) onPath(bin);
  if (ok && platform === "win32") step(log, "the uv tool folder on PATH", "uv tool update-shell", () => runner(uv.file, ["tool", "update-shell"], { env, stdio: "inherit" }));
  return ok;
}

/** Runs one install step: logs `installing <label>: <command>` and its result; never throws. Returns true on exit 0. */
function step(log, label, text, fn) {
  log(`installing ${label}: ${text}`);
  let r;
  try {
    r = fn();
  } catch (e) {
    r = { status: 1, error: e };
  }
  const ok = r?.status === 0;
  log(`  ${label}: ${ok ? "done" : `failed${r?.error ? ` (${String(r.error.message ?? r.error).split(/\r?\n/)[0]})` : ` (exit ${r?.status ?? "?"})`}`}`);
  return ok;
}

/**
 * graphify on PATH, installing it (with the C# parser) through uv when uv is there. For setup.mjs without --requirements.
 * Returns { ok, message }.
 */
export function ensureGraphify({ env = process.env, platform = process.platform, runner = defaultRunner, log = (s) => process.stdout.write(`${s}\n`), cacheFile } = {}) {
  const cache = readJson(requirementsCacheFile({ cacheFile }, env)) ?? {};
  const extra = () => knownDirs(env, { platform, uvBin: cache.uvBin });
  const have = () => findTool("graphify", env, extra());
  let t = have();
  if (t?.onPath) return { ok: true };
  if (!t) {
    if (!findTool("uv", env, extra())) {
      return {
        ok: false,
        message: `doc-keeper: graphify is needed and uv is missing. Install uv (${installer("uv", platform).text}), then run: uv tool install graphifyy --with tree-sitter-c-sharp, and run setup again (or run node .doc-keeper/setup.mjs --requirements, which installs both).`,
      };
    }
    if (!installGraphify({ env, platform, runner, log: (s) => log(`doc-keeper: ${s}`), reinstall: false, dirs: extra() })) return { ok: false, message: "doc-keeper: uv tool install graphifyy failed; install graphify by hand and run setup again." };
    t = have();
    if (t?.onPath) return { ok: true };
  }
  if (t) {
    addToPath(path.dirname(t.file), env);
    return { ok: true, message: `doc-keeper: graphify is in ${path.dirname(t.file)}, which is not on your PATH yet; ${NEW_TERMINAL}.` };
  }
  return { ok: false, message: "doc-keeper: graphify was installed but is not on PATH; run uv tool update-shell, open a new terminal and run setup again." };
}

/**
 * Installs every missing requirement without asking (the person ran setup to install): uv, graphify with the C# parser,
 * gh, Claude Code (when claude is a configured agent), the git hook; when interactive, starts `gh auth login` and offers
 * to start claude for its sign-in. A failed step does not stop the others. Returns { results, ok } of a final full check.
 * opts: like checkRequirements, plus log, interactive, ask (yes/no question, async).
 */
export async function installRequirements(root, opts = {}) {
  const env = opts.env ?? process.env;
  const log = opts.log ?? ((s) => process.stdout.write(`${s}\n`));
  if (envGet(env, "DOC_KEEPER_REQUIREMENTS") === "skip") return { results: skipped(), ok: true };
  const platform = opts.platform ?? process.platform;
  const runner = opts.runner ?? defaultRunner;
  const ask = opts.ask ?? askYesNo;
  const cfg = opts.config ?? loadConfig(root);
  // The checks see the PATH this process started with, and the folders this run added only as extra folders, so a tool
  // installed now is reported as outside PATH ("open a new terminal / restart the agent"); the installers get the new PATH.
  const added = [];
  const onPath = (dir) => {
    if (!dir) return;
    addToPath(dir, env);
    if (!added.includes(dir)) added.push(dir);
  };
  const checkEnv = { ...env, [pathKey(env)]: String(env[pathKey(env)] ?? "") };
  const all = { ...opts, env: checkEnv, platform, runner, config: cfg, quick: false, extraDirs: added };
  const check = () => Object.fromEntries(checkRequirements(root, all).results.map((r) => [r.id, r]));
  const cache = () => readJson(requirementsCacheFile(opts, env)) ?? {};
  const dirs = () => [...new Set([...(opts.searchDirs ?? knownDirs(env, { platform, uvBin: cache().uvBin })), ...added])];
  const home = homeOf(env, platform);
  let r = check();

  for (const id of ["node", "git"]) if (r[id].ok === false) log(`${r[id].label} is missing: ${r[id].fix}`);

  if (r.uv.ok === false) {
    const uv = installer("uv", platform);
    if (step(log, "uv", uv.text, () => runner(uv.cmd, uv.args, { env, stdio: "inherit" }))) onPath(path.join(home, ".local", "bin"));
  }

  const needGraphify = (!graphCommandSet(cfg) && (r.graphify.ok === false || r.python.ok === false)) || r.trace.ok === false;
  if (needGraphify) {
    const exists = !!findTool("graphify", env, dirs()) || (r.python.ok === true && !graphCommandSet(cfg));
    installGraphify({ env, platform, runner, log, reinstall: exists && r.trace.ok === false, dirs: dirs(), onPath });
  }

  if (r.gh.ok === false) {
    const brew = platform === "darwin" && findTool("brew", env, dirs());
    if (platform === "win32") {
      if (resolveCommand("winget", env)) {
        if (step(log, "gh", commandText("winget", GH_WINGET_ARGS), () => runner("winget", GH_WINGET_ARGS, { env, stdio: "inherit" }))) {
          const pf = envGet(env, "ProgramFiles");
          if (pf) onPath(path.join(pf, "GitHub CLI"));
        }
      } else log(`gh: winget is missing; install the GitHub CLI from ${GH_LINK}`);
    } else if (brew) {
      if (step(log, "gh", "brew install gh", () => runner(brew.file, ["install", "gh"], { env, stdio: "inherit" }))) onPath(path.dirname(brew.file));
    } else log(`gh: install the GitHub CLI from ${GH_LINK}`);
  }

  const agents = agentCommands(cfg);
  if (r.agent.ok === false) {
    if ((cfg.agent ?? []).includes("claude")) {
      const c = installer("claude", platform);
      if (step(log, "Claude Code", c.text, () => runner(c.cmd, c.args, { env, stdio: "inherit" }))) {
        onPath(path.join(home, ".local", "bin"));
        const claude = findTool("claude", env);
        if (claude && opts.interactive) {
          log("Claude Code needs you to sign in once: run claude and follow its login.");
          if (await ask("Start claude now?")) runner(claude.file, [], { env, stdio: "inherit" });
        } else if (claude) log("Claude Code: sign in once by running claude in a terminal.");
      }
    } else log(`agent: ${fixText("agent", { platform, cfg })} (${agents.map((a) => a.cmd).join(", ") || "none configured"})`);
  }

  if (r.hook.ok === false) {
    step(log, "the git pre-push hook", "node .doc-keeper/setup.mjs (the marked block in pre-push)", () => {
      const h = installGitHook(root);
      if (!h.changed && h.message) throw new Error(h.message);
      return { status: h.changed ? 0 : 1 };
    });
  }

  r = check();
  if (r["gh-auth"].ok === false && r.gh.ok === true) {
    if (opts.interactive) {
      const gh = findTool("gh", env, dirs());
      step(log, "gh login", `gh ${GH_LOGIN_ARGS.join(" ")}`, () => runner(gh.file, GH_LOGIN_ARGS, { env, stdio: "inherit" }));
      r = check();
    } else log(`gh login: ${r["gh-auth"].fix}`);
  }
  const results = ordered(r);
  return { results, ok: results.every((x) => x.ok === true) };
}
