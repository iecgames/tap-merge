// Headless agents of the doc job: command templates (claude, codex, pi, or a custom one from doc-keeper.json), the
// first one whose CLI is on PATH, and a safe way to spawn it. On Windows a .cmd/.bat goes through cmd with every
// argument quoted; arguments holding ", %, ^ or a line break are refused, so the prompt goes through stdin or a file.
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { git } from "./git.mjs";

const CLAUDE_TOOLS =
  "Read,Edit,Write,Glob,Grep,Bash(node .doc-keeper/cli.mjs confirm:*),Bash(node .doc-keeper/cli.mjs obsolete:*),Bash(node .doc-keeper/cli.mjs status:*)";

/**
 * Default templates. Placeholders: {prompt}, {promptFile}, {settingsFile}, {model}, {maxTurns}. Without {prompt} or
 * {promptFile} the prompt goes to stdin. `cli`: the agent can run `node .doc-keeper/cli.mjs` (else it lists its
 * confirms in docs/.doc-keeper-confirm).
 */
export const AGENT_DEFAULTS = {
  claude: {
    command: ["claude", "-p", "--settings", "{settingsFile}", "--permission-mode", "acceptEdits", "--allowedTools", CLAUDE_TOOLS],
    modelArgs: ["--model", "{model}"],
    maxTurnsArgs: ["--max-turns", "{maxTurns}"],
    cli: true,
  },
  codex: { command: ["codex", "exec", "--full-auto", "-"], modelArgs: ["--model", "{model}"], cli: true },
  pi: {
    command: ["pi", "--print", "--no-approve", "--tools", "read,edit,write,grep,find,ls", "@{promptFile}", "Do the task in the attached file."],
    modelArgs: ["--model", "{model}"],
    cli: false,
  },
};

const pathKey = (env) => Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";

/** { file, shell } for a command name searched on PATH (PATHEXT on Windows), or null. "node" is this Node. */
export function resolveCommand(name, env = process.env) {
  if (!name) return null;
  if (name === "node") return { file: process.execPath, shell: false };
  const win = process.platform === "win32";
  const exts = win ? (env[Object.keys(env).find((k) => k.toUpperCase() === "PATHEXT")] ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean) : [""];
  const hasExt = win && /\.[A-Za-z0-9]+$/.test(name);
  const names = hasExt ? [name] : exts.map((e) => name + e.toLowerCase());
  const dirs = /[\\/]/.test(name) ? [""] : String(env[pathKey(env)] ?? "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const n of names) {
      const file = dir ? path.join(dir, n) : path.resolve(n);
      try {
        if (!fs.statSync(file).isFile()) continue;
        if (!win) fs.accessSync(file, fs.constants.X_OK);
      } catch {
        continue;
      }
      return { file, shell: win && /\.(cmd|bat)$/i.test(file) };
    }
  }
  return null;
}

/** An argument quoted for cmd.exe; throws for characters cmd would expand or split on. */
export function quoteForCmd(arg) {
  const s = String(arg);
  if (/["%^\r\n]/.test(s)) throw new Error(`argument refused for a .cmd/.bat command (holds ", %, ^ or a line break): ${s.slice(0, 60)}`);
  return `"${s}"`;
}

/** spawnSync of a resolved command; returns { status, stdout, stderr, error }. */
export function spawnResolved(resolved, args, opts = {}) {
  const base = { windowsHide: true, maxBuffer: 1 << 28, ...opts };
  if (resolved.shell) {
    const line = [quoteForCmd(resolved.file), ...args.map(quoteForCmd)].join(" ");
    return spawnSync(line, { ...base, shell: true });
  }
  return spawnSync(resolved.file, args, base);
}

/**
 * Async spawn of a resolved command (same .cmd/.bat handling as spawnResolved). Off win32 the child leads its own process
 * group (detached) so killTree can end the whole tree.
 */
export function spawnResolvedAsync(resolved, args, opts = {}) {
  const base = { windowsHide: true, detached: process.platform !== "win32", ...opts };
  if (resolved.shell) {
    const line = [quoteForCmd(resolved.file), ...args.map(quoteForCmd)].join(" ");
    return spawn(line, { ...base, shell: true });
  }
  return spawn(resolved.file, args, base);
}

/** Kills a child and its whole process tree (taskkill /T /F on win32, the process group elsewhere). */
export function killTree(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  try {
    if (process.platform === "win32") spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true, stdio: "ignore" });
    else process.kill(-child.pid, "SIGKILL");
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      /* already gone */
    }
  }
}

/** The agent to use: `git config doc-keeper.agent`, else the first of config `agent` whose CLI is on PATH; or null. */
export function chooseAgent(root, cfg, env = process.env) {
  const override = git(root, ["config", "--get", "doc-keeper.agent"]).out;
  const names = override ? [override] : (cfg.agent ?? []);
  for (const name of names) {
    const tpl = { ...(AGENT_DEFAULTS[name] ?? { cli: true }), ...(cfg.agents?.[name] ?? {}) };
    if (!Array.isArray(tpl.command) || !tpl.command.length) continue;
    const resolved = resolveCommand(tpl.command[0], env);
    if (resolved) return { name, tpl, resolved, tried: names };
  }
  return null;
}

const fill = (s, values) => String(s).replace(/\{(prompt|promptFile|settingsFile|model|maxTurns)\}/g, (m, k) => (values[k] ?? m));

/** { args, input } for one run: placeholders filled, model/maxTurns args added when set, the prompt on stdin unless placed. */
export function agentArgs(tpl, { prompt, promptFile, settingsFile }) {
  const values = { prompt, promptFile, settingsFile, model: tpl.model, maxTurns: tpl.maxTurns == null ? undefined : String(tpl.maxTurns) };
  const rest = tpl.command.slice(1);
  const extras = [...(tpl.model && tpl.modelArgs ? tpl.modelArgs : []), ...(tpl.maxTurns && tpl.maxTurnsArgs ? tpl.maxTurnsArgs : [])];
  const at = rest.findIndex((a) => a === "-" || /\{prompt(File)?\}/.test(a));
  const ordered = at < 0 ? [...rest, ...extras] : [...rest.slice(0, at), ...extras, ...rest.slice(at)];
  const placed = rest.some((a) => /\{prompt(File)?\}/.test(a));
  return { args: ordered.map((a) => fill(a, values)), input: placed ? undefined : prompt };
}
