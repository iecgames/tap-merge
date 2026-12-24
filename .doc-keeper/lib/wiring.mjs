// What setup adds to a repo and how it is checked and removed: doc-keeper.json, .graphifyignore, the graphify-out/ line in
// .gitignore, Claude Code (.claude/settings.json hooks + enabledMcpjsonServers, .mcp.json), Codex (.codex/hooks.json,
// marked block in .codex/config.toml), pi (.pi/extensions/doc-keeper/index.js, .pi/mcp.json), a marked block in AGENTS.md
// (and CLAUDE.md when it does not include @AGENTS.md) and a marked block in the git pre-push hook.
// JSON files are merged by key, arrays element by element; foreign content is never overwritten.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG_FILE, DEFAULT_CONFIG, KIT_DIR, loadConfig } from "./config.mjs";
import { git } from "./git.mjs";

const KIT = fileURLToPath(new URL("..", import.meta.url));
export const MARK = ".doc-keeper/hooks/agent.mjs";
const START = "# doc-keeper:start";
/** The line that marks doc-keeper's block in the git pre-push hook. */
export const HOOK_START = START;
const END = "# doc-keeper:end";
const MD_START = "<!-- doc-keeper:start -->";
const MD_END = "<!-- doc-keeper:end -->";
const GITIGNORE_LINES = ["# doc-keeper", "graphify-out/"];
export const GRAPHIFYIGNORE = [
  "# doc-keeper: paths graphify skips (gitignore syntax; also excluded from doc-keeper units)",
  "Library/",
  "Temp/",
  "Logs/",
  "obj/",
  "Build*/",
  "UserSettings/",
  "docs/",
  "graphify-out/",
  ".doc-keeper/",
  ".claude/",
  ".agents/",
  ".codex/",
  ".pi/",
  "",
].join("\n");
const MCP_SERVER = { command: "graphify-mcp", args: ["graphify-out/graph.json"] };
const SHELL = /^#!.*\b(sh|bash|dash|zsh)\b/;

export const HOOK_BLOCK = [
  START,
  '__dk_in=$(mktemp); cat > "$__dk_in"; exec < "$__dk_in"',
  "__dk_root=$(pwd)",
  `trap '__dk_rc=$?; cd "$__dk_root"; [ $__dk_rc -eq 0 ] && [ -f "$__dk_root/.doc-keeper/hooks/pre-push.mjs" ] && node "$__dk_root/.doc-keeper/hooks/pre-push.mjs" "$1" "$2" < "$__dk_in" >&2 || true; rm -f "$__dk_in"; exit $__dk_rc' EXIT`,
  END,
].join("\n");

export const POST_CHECKOUT_BLOCK = [
  START,
  'if [ "${DOC_KEEPER_BACKGROUND:-}" != "1" ] && command -v node >/dev/null 2>&1; then',
  '  __dk_root=$(git rev-parse --show-toplevel 2>/dev/null)',
  '  if [ -n "$__dk_root" ] && [ -f "$__dk_root/.doc-keeper/cli.mjs" ]; then',
  '    __dk_out=$(node "$__dk_root/.doc-keeper/cli.mjs" sync 2>/dev/null) || printf \'%s (fix: .doc-keeper/doc-keeper.bat sync or .doc-keeper/doc-keeper.command sync)\\n\' "$(printf \'%s\\n\' "${__dk_out:-doc-keeper: docs sync failed}" | head -n 1)" >&2 || true',
  "  fi",
  "fi",
  END,
].join("\n");

const claudeCommand = (event) => `node "$CLAUDE_PROJECT_DIR/.doc-keeper/hooks/agent.mjs" ${event} --agent claude`;
const codexCommand = (event) => `node "$(git rev-parse --show-toplevel)/.doc-keeper/hooks/agent.mjs" ${event} --agent codex`;
const ourEntry = (e) => JSON.stringify(e ?? null).includes(MARK);

// ---------- small file helpers ----------

const lf = (s) => (s === null || s === undefined ? s : String(s).replace(/\r\n/g, "\n"));

const read = (abs) => {
  try {
    return fs.readFileSync(abs, "utf8");
  } catch {
    return null;
  }
};

function write(abs, text) {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
}

/** Removes empty folders from dir up to (not including) root. */
function pruneDirs(root, dir) {
  let d = dir;
  while (path.resolve(d).startsWith(path.resolve(root)) && path.resolve(d) !== path.resolve(root)) {
    try {
      if (fs.readdirSync(d).length) return;
      fs.rmdirSync(d);
    } catch {
      return;
    }
    d = path.dirname(d);
  }
}

/** Edits a JSON file through fn(obj) -> changed?; an emptied file is deleted. Returns "changed" | "same" | error text. */
function editJson(root, rel, fn) {
  const abs = path.join(root, rel);
  const text = read(abs);
  let obj = {};
  if (text !== null && text.trim()) {
    try {
      obj = JSON.parse(text);
    } catch (e) {
      return `${rel} is not valid JSON (${e.message}); left unchanged`;
    }
  }
  if (!fn(obj)) return "same";
  if (!Object.keys(obj).length) {
    fs.rmSync(abs, { force: true });
    pruneDirs(root, path.dirname(abs));
  } else write(abs, JSON.stringify(obj, null, 2) + "\n");
  return "changed";
}

const readJsonFile = (root, rel) => {
  try {
    return JSON.parse(read(path.join(root, rel)) ?? "{}");
  } catch {
    return null;
  }
};

/** Adds our hook entry to obj.hooks[event] when no entry is ours (default: mentions .doc-keeper/hooks/agent.mjs). */
function addHook(obj, event, entry, isOurs = ourEntry) {
  obj.hooks ??= {};
  obj.hooks[event] ??= [];
  if (obj.hooks[event].some(isOurs)) return false;
  obj.hooks[event].push(entry);
  return true;
}

/** Removes our hook entries; drops keys that end up empty. */
function removeHooks(obj, isOurs = ourEntry) {
  if (!obj.hooks || typeof obj.hooks !== "object") return false;
  let changed = false;
  for (const [event, list] of Object.entries(obj.hooks)) {
    if (!Array.isArray(list)) continue;
    const kept = list.filter((e) => !isOurs(e));
    if (kept.length === list.length) continue;
    changed = true;
    if (kept.length) obj.hooks[event] = kept;
    else delete obj.hooks[event];
  }
  if (changed && !Object.keys(obj.hooks).length) delete obj.hooks;
  return changed;
}

const sameServer = (s) => s && s.command === MCP_SERVER.command && JSON.stringify(s.args) === JSON.stringify(MCP_SERVER.args);

function addServer(obj) {
  obj.mcpServers ??= {};
  if (obj.mcpServers.graphify) return false;
  obj.mcpServers.graphify = { ...MCP_SERVER };
  return true;
}

function removeServer(obj) {
  if (!sameServer(obj.mcpServers?.graphify)) return false;
  delete obj.mcpServers.graphify;
  if (!Object.keys(obj.mcpServers).length) delete obj.mcpServers;
  return true;
}

// ---------- marked text blocks ----------

const blockRe = (start, end) => new RegExp(`\\n?${esc(start)}[\\s\\S]*?${esc(end)}\\n?`);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A marked Markdown block: the markers on lines of their own (a marker quoted inside a sentence is not one). */
const mdBlockRe = (start, end, lead = "") => new RegExp(`${lead}^${esc(start)}[ \\t]*\\r?$[\\s\\S]*?^${esc(end)}[ \\t]*(?=\\r?$)`, "m");

function agentsBlock(root) {
  const cfg = loadConfig(root);
  const text = lf(read(path.join(KIT, "templates", "agents-block.md")) ?? "").replace(/`docs\//g, `\`${cfg.docsDir}/`).trim();
  return `${MD_START}\n${text}\n${MD_END}`;
}

/** Puts or replaces the marked Markdown block; creates the file when create is true. */
function putMdBlock(root, rel, block, create, mdStart = MD_START, mdEnd = MD_END) {
  const abs = path.join(root, rel);
  const text = read(abs);
  if (text === null && !create) return false;
  const src = text ?? "";
  let next;
  if (lf(src).includes(block)) return false;
  if (mdBlockRe(mdStart, mdEnd).test(src)) {
    next = src.replace(mdBlockRe(mdStart, mdEnd), () => block);
  } else next = src ? `${src.replace(/\s*$/, "")}\n\n${block}\n` : `${block}\n`;
  if (lf(next) === lf(src)) return false;
  write(abs, next);
  return true;
}

function removeMdBlock(root, rel, mdStart = MD_START, mdEnd = MD_END) {
  const abs = path.join(root, rel);
  const text = read(abs);
  if (text === null || !mdBlockRe(mdStart, mdEnd).test(text)) return false;
  const next = text.replace(new RegExp(`${mdBlockRe(mdStart, mdEnd, "\\n*").source}\\r?\\n?`, "m"), "\n").replace(/^\n+/, "");
  if (!next.trim()) fs.rmSync(abs, { force: true });
  else write(abs, next.replace(/\n+$/, "\n"));
  return true;
}

const hasMdBlock = (root, rel, block) => lf(read(path.join(root, rel)) ?? "").includes(block);
const claudeNeedsBlock = (root) => {
  const text = read(path.join(root, "CLAUDE.md"));
  return text !== null && !/@AGENTS\.md/.test(text.replace(mdBlockRe(MD_START, MD_END), ""));
};

const TOML_BLOCK = [START, "[mcp_servers.graphify]", 'command = "graphify-mcp"', 'args = ["graphify-out/graph.json"]', END].join("\n");
const tomlHasForeignGraphify = (text) => /^\s*\[mcp_servers\.graphify\]/m.test(String(text ?? "").replace(blockRe(START, END), "\n"));

// ---------- the git hook ----------

/** The folder a core.hooksPath value names: a leading `~` is the home folder, a relative value is from root. */
export function resolveHooksDir(root, value) {
  return path.resolve(root, value.replace(/^~(?=[\\/])/, process.env.HOME ?? process.env.USERPROFILE ?? "~"));
}

/** Where a git hook (default pre-push) lives: { file, rel (repo-relative when inside the repo) } or { globalOnly, file } (set only globally). */
export function hookLocation(root, name = "pre-push") {
  const local = git(root, ["config", "--local", "--get", "core.hooksPath"]).out;
  if (local) {
    const file = path.join(resolveHooksDir(root, local), name);
    const rel = path.relative(root, file).split(path.sep).join("/");
    return { file, rel: rel.startsWith("..") ? null : rel };
  }
  const any = git(root, ["config", "--get", "core.hooksPath"]).out;
  if (any) return { globalOnly: any, file: path.join(resolveHooksDir(root, any), name) };
  const hooks = git(root, ["rev-parse", "--git-path", "hooks"]).out || ".git/hooks";
  return { file: path.join(path.resolve(root, hooks), name), rel: null };
}

/** The state of the git hook: { installed, problem, warning, loc }. */
export function gitHookState(root) {
  const loc = hookLocation(root);
  if (loc.globalOnly) {
    if (read(loc.file)?.includes(START)) return { loc, installed: true };
    return { loc, installed: false, problem: `core.hooksPath is set only globally (${loc.globalOnly}); add the pre-push call by hand (see README) or set it with git config --local` };
  }
  const text = read(loc.file);
  if (text === null) return { loc, installed: false };
  const shown = loc.rel ?? loc.file;
  if (text.includes(START)) {
    const body = text.replace(blockRe(START, END), "\n");
    const warn = /^\s*trap\s+.*\s(EXIT|0)\s*$/m.test(body) || /^\s*exec\b/m.test(body);
    return {
      loc,
      installed: true,
      warning: warn ? `doc-keeper: ${shown} sets its own trap on EXIT or uses exec; check that doc-keeper's pre-push call still runs (see README)` : null,
    };
  }
  if (!SHELL.test(text.split(/\r?\n/)[0])) return { loc, installed: false, problem: `doc-keeper: ${shown} is not a shell script; add the pre-push call by hand (see README)` };
  return { loc, installed: false };
}

/** Inserts the marked block after the shebang (creates the hook when missing). Returns { changed, message }. */
export function installGitHook(root) {
  const st = gitHookState(root);
  if (st.installed) return { changed: false };
  if (st.problem) return { changed: false, message: st.problem.startsWith("doc-keeper:") ? st.problem : `doc-keeper: ${st.problem}` };
  const text = read(st.loc.file);
  let next;
  if (text === null) next = `#!/bin/sh\n${HOOK_BLOCK}\n`;
  else {
    const nl = text.indexOf("\n");
    next = nl < 0 ? `${text}\n${HOOK_BLOCK}\n` : `${text.slice(0, nl + 1)}${HOOK_BLOCK}\n${text.slice(nl + 1)}`;
  }
  write(st.loc.file, next);
  try {
    fs.chmodSync(st.loc.file, 0o755);
  } catch {
    /* Windows */
  }
  return { changed: true, file: st.loc.rel ?? null };
}

export function uninstallGitHook(root) {
  const loc = hookLocation(root);
  if (loc.globalOnly) return false;
  const text = read(loc.file);
  if (text === null || !text.includes(START)) return false;
  const next = text.replace(new RegExp(`${esc(START)}[\\s\\S]*?${esc(END)}\\n?`), "");
  if (next.trim() === "#!/bin/sh") fs.rmSync(loc.file, { force: true });
  else write(loc.file, next);
  return true;
}

/** A marked block in a git hook file: { installed, problem, loc }. */
function hookBlockState(root, name, start) {
  const loc = hookLocation(root, name);
  const text = read(loc.file);
  if (text !== null && text.includes(start)) return { loc, installed: true };
  if (loc.globalOnly) return { loc, installed: false, problem: `core.hooksPath is set only globally (${loc.globalOnly}); add the ${name} block by hand (see README) or set it with git config --local` };
  if (text !== null && !SHELL.test(text.split(/\r?\n/)[0])) return { loc, installed: false, problem: `${loc.rel ?? loc.file} is not a shell script; add the ${name} block by hand (see README)` };
  return { loc, installed: false };
}

/** Inserts a marked block after the shebang of a git hook (creates the hook when missing). Returns { changed, file, message }. */
function installHookBlock(root, name, start, block) {
  const st = hookBlockState(root, name, start);
  if (st.installed) {
    const text = read(st.loc.file);
    const end = start.replace(":start", ":end");
    const current = new RegExp(`${esc(start)}[\\s\\S]*?${esc(end)}`).exec(text)?.[0];
    if (current === undefined || lf(current) === block) return { changed: false };
    write(st.loc.file, text.replace(current, () => block)); // an older block of this kit: replace it
    return { changed: true, file: st.loc.rel ?? null };
  }
  if (st.problem) return { changed: false, message: `doc-keeper: ${st.problem}` };
  const text = read(st.loc.file);
  let next;
  if (text === null) next = `#!/bin/sh\n${block}\n`;
  else {
    const nl = text.indexOf("\n");
    next = nl < 0 ? `${text}\n${block}\n` : `${text.slice(0, nl + 1)}${block}\n${text.slice(nl + 1)}`;
  }
  write(st.loc.file, next);
  try {
    fs.chmodSync(st.loc.file, 0o755);
  } catch {
    /* Windows */
  }
  return { changed: true, file: st.loc.rel ?? null };
}

function uninstallHookBlock(root, name, start, end) {
  const loc = hookLocation(root, name);
  if (loc.globalOnly) return false;
  const text = read(loc.file);
  if (text === null || !text.includes(start)) return false;
  const next = text.replace(new RegExp(`${esc(start)}[\\s\\S]*?${esc(end)}\\n?`), "");
  if (next.trim() === "#!/bin/sh") fs.rmSync(loc.file, { force: true });
  else write(loc.file, next);
  return true;
}

// ---------- install / check / uninstall ----------

/** The parts of the wiring: { name, files, ok(root), install(root) -> changed?, uninstall(root) -> changed? }. */
function parts() {
  const piExt = () => read(path.join(KIT, "templates", "pi-extension.js"));
  return [
    {
      name: CONFIG_FILE,
      files: [CONFIG_FILE],
      ok: (root) => fs.existsSync(path.join(root, CONFIG_FILE)),
      install: (root) => {
        if (fs.existsSync(path.join(root, CONFIG_FILE))) return false;
        write(path.join(root, CONFIG_FILE), JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n");
        return true;
      },
      uninstall: (root) => {
        if (!fs.existsSync(path.join(root, CONFIG_FILE))) return false;
        fs.rmSync(path.join(root, CONFIG_FILE));
        return true;
      },
    },
    {
      name: ".graphifyignore",
      files: [".graphifyignore"],
      ok: (root) => fs.existsSync(path.join(root, ".graphifyignore")),
      install: (root) => {
        if (fs.existsSync(path.join(root, ".graphifyignore"))) return false;
        write(path.join(root, ".graphifyignore"), GRAPHIFYIGNORE);
        return true;
      },
      uninstall: (root) => {
        if (lf(read(path.join(root, ".graphifyignore"))) !== GRAPHIFYIGNORE) return false;
        fs.rmSync(path.join(root, ".graphifyignore"));
        return true;
      },
    },
    {
      name: ".gitignore (graphify-out/)",
      files: [".gitignore"],
      ok: (root) => /^\/?graphify-out\/?\s*$/m.test(read(path.join(root, ".gitignore")) ?? ""),
      install: (root) => {
        const text = read(path.join(root, ".gitignore"));
        if (/^\/?graphify-out\/?\s*$/m.test(text ?? "")) return false;
        const base = text ? text.replace(/\n*$/, "\n") : "";
        write(path.join(root, ".gitignore"), `${base}${GITIGNORE_LINES.join("\n")}\n`);
        return true;
      },
      uninstall: (root) => {
        const text = read(path.join(root, ".gitignore"));
        const pair = `${GITIGNORE_LINES.join("\n")}\n`;
        if (!text || !text.includes(pair)) return false;
        const next = text.replace(pair, "");
        if (!next.trim()) fs.rmSync(path.join(root, ".gitignore"));
        else write(path.join(root, ".gitignore"), next);
        return true;
      },
    },
    {
      name: ".gitignore (docs worktree)",
      files: [".gitignore"],
      ok: (root) => {
        const cfg = loadConfig(root);
        if (!cfg.docsBranch) return true;
        return new RegExp(`^/?${esc(cfg.docsDir)}/?\\s*$`, "m").test(read(path.join(root, ".gitignore")) ?? "");
      },
      install: (root) => {
        const cfg = loadConfig(root);
        if (!cfg.docsBranch) return false;
        const text = read(path.join(root, ".gitignore"));
        if (new RegExp(`^/?${esc(cfg.docsDir)}/?\\s*$`, "m").test(text ?? "")) return false;
        const base = text ? text.replace(/\n*$/, "\n") : "";
        write(path.join(root, ".gitignore"), `${base}# doc-keeper: docs worktree (branch ${cfg.docsBranch})\n${cfg.docsDir}/\n`);
        return true;
      },
      uninstall: (root) => {
        const cfg = loadConfig(root);
        const text = read(path.join(root, ".gitignore"));
        if (!text) return false;
        const re = new RegExp(`# doc-keeper: docs worktree[^\\n]*\\n${esc(cfg.docsDir)}/\\n?`);
        if (!re.test(text)) return false;
        const next = text.replace(re, "");
        if (!next.trim()) fs.rmSync(path.join(root, ".gitignore"));
        else write(path.join(root, ".gitignore"), next);
        return true;
      },
    },
    {
      name: "Claude Code hooks and MCP (.claude/settings.json)",
      files: [".claude/settings.json"],
      ok: (root) => {
        const s = readJsonFile(root, ".claude/settings.json");
        return !!s && ["SessionStart", "UserPromptSubmit"].every((e) => (s.hooks?.[e] ?? []).some(ourEntry)) && (s.enabledMcpjsonServers ?? []).includes("graphify");
      },
      install: (root) =>
        editJson(root, ".claude/settings.json", (s) => {
          let c = addHook(s, "SessionStart", { hooks: [{ type: "command", command: claudeCommand("session-start"), timeout: 10 }] });
          c = addHook(s, "UserPromptSubmit", { hooks: [{ type: "command", command: claudeCommand("prompt"), timeout: 10 }] }) || c;
          s.enabledMcpjsonServers ??= [];
          if (!s.enabledMcpjsonServers.includes("graphify")) {
            s.enabledMcpjsonServers.push("graphify");
            c = true;
          }
          return c;
        }),
      uninstall: (root) =>
        editJson(root, ".claude/settings.json", (s) => {
          let c = removeHooks(s);
          if (Array.isArray(s.enabledMcpjsonServers) && s.enabledMcpjsonServers.includes("graphify")) {
            s.enabledMcpjsonServers = s.enabledMcpjsonServers.filter((x) => x !== "graphify");
            if (!s.enabledMcpjsonServers.length) delete s.enabledMcpjsonServers;
            c = true;
          }
          return c;
        }),
    },
    jsonServerPart(".mcp.json", "Claude Code MCP (.mcp.json)"),
    {
      name: "Codex hooks (.codex/hooks.json)",
      files: [".codex/hooks.json"],
      ok: (root) => {
        const s = readJsonFile(root, ".codex/hooks.json");
        return !!s && ["SessionStart", "UserPromptSubmit"].every((e) => (s.hooks?.[e] ?? []).some(ourEntry));
      },
      install: (root) =>
        editJson(root, ".codex/hooks.json", (s) => {
          let c = addHook(s, "SessionStart", { matcher: "startup|resume", hooks: [{ type: "command", command: codexCommand("session-start"), timeout: 10 }] });
          c = addHook(s, "UserPromptSubmit", { hooks: [{ type: "command", command: codexCommand("prompt"), timeout: 10 }] }) || c;
          return c;
        }),
      uninstall: (root) => editJson(root, ".codex/hooks.json", removeHooks),
    },
    {
      name: "Codex MCP (.codex/config.toml)",
      files: [".codex/config.toml"],
      ok: (root) => {
        const text = lf(read(path.join(root, ".codex/config.toml")) ?? "");
        return text.includes(TOML_BLOCK) || tomlHasForeignGraphify(text);
      },
      install: (root) => {
        const abs = path.join(root, ".codex/config.toml");
        const text = read(abs);
        if (text !== null && (lf(text).includes(TOML_BLOCK) || tomlHasForeignGraphify(text))) return false;
        const base = text && text.includes(START) ? text.replace(blockRe(START, END), "\n") : text;
        write(abs, base && base.trim() ? `${base.replace(/\n*$/, "\n")}\n${TOML_BLOCK}\n` : `${TOML_BLOCK}\n`);
        return true;
      },
      uninstall: (root) => {
        const abs = path.join(root, ".codex/config.toml");
        const text = read(abs);
        if (text === null || !text.includes(START)) return false;
        const next = text.replace(new RegExp(`\\n*${esc(START)}[\\s\\S]*?${esc(END)}\\n?`), "\n").replace(/^\n+/, "");
        if (!next.trim()) {
          fs.rmSync(abs);
          pruneDirs(root, path.dirname(abs));
        } else write(abs, next.replace(/\n+$/, "\n"));
        return true;
      },
    },
    {
      name: "pi extension (.pi/extensions/doc-keeper/index.js)",
      files: [".pi/extensions/doc-keeper/index.js"],
      ok: (root) => lf(read(path.join(root, ".pi/extensions/doc-keeper/index.js"))) === lf(piExt()),
      install: (root) => {
        const abs = path.join(root, ".pi/extensions/doc-keeper/index.js");
        if (lf(read(abs)) === lf(piExt())) return false;
        write(abs, piExt());
        return true;
      },
      uninstall: (root) => {
        const dir = path.join(root, ".pi/extensions/doc-keeper");
        if (!fs.existsSync(dir)) return false;
        fs.rmSync(dir, { recursive: true, force: true });
        pruneDirs(root, path.dirname(dir));
        return true;
      },
    },
    jsonServerPart(".pi/mcp.json", "pi MCP (.pi/mcp.json)"),
    {
      name: "AGENTS.md block",
      files: ["AGENTS.md"],
      ok: (root) => hasMdBlock(root, "AGENTS.md", agentsBlock(root)),
      install: (root) => putMdBlock(root, "AGENTS.md", agentsBlock(root), true),
      uninstall: (root) => removeMdBlock(root, "AGENTS.md"),
    },
    {
      name: "CLAUDE.md block",
      files: ["CLAUDE.md"],
      ok: (root) => !claudeNeedsBlock(root) || hasMdBlock(root, "CLAUDE.md", agentsBlock(root)),
      install: (root) => (claudeNeedsBlock(root) ? putMdBlock(root, "CLAUDE.md", agentsBlock(root), false) : false),
      uninstall: (root) => removeMdBlock(root, "CLAUDE.md"),
    },
    skillPart(),
  ];
}

const SKILL_MARK = "Installed by doc-keeper from .doc-keeper/skills/";
const SKILL_ROOTS = [".agents/skills", ".claude/skills"];

function kitSkillEntries() {
  const base = path.join(KIT, "skills");
  if (!fs.existsSync(base)) return [];
  const entries = [];
  for (const name of fs.readdirSync(base)) {
    const dir = path.join(base, name);
    if (!fs.existsSync(path.join(dir, "SKILL.md"))) continue;
    const walk = (abs, rel) => {
      for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
        const p = path.join(abs, e.name);
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) walk(p, r);
        else if (e.isFile()) entries.push({ name, rel: r, src: p });
      }
    };
    walk(dir, "");
  }
  return entries;
}

function skillPart() {
  const entries = kitSkillEntries();
  const files = entries.flatMap((e) => SKILL_ROOTS.map((r) => `${r}/${e.name}/${e.rel}`));
  const foreign = (root, name, skillRoot) => {
    const txt = read(path.join(root, skillRoot, name, "SKILL.md"));
    return txt !== null && !txt.includes(SKILL_MARK);
  };
  return {
    name: "doc-keeper skills (.agents/skills/*, .claude/skills/*)",
    files,
    ok: (root) =>
      entries.every((e) =>
        SKILL_ROOTS.every((r) => foreign(root, e.name, r) || lf(read(path.join(root, r, e.name, e.rel))) === lf(read(e.src))),
      ),
    install: (root) => {
      let changed = false;
      for (const e of entries) {
        const srcText = read(e.src);
        for (const r of SKILL_ROOTS) {
          if (foreign(root, e.name, r)) continue;
          const dest = path.join(root, r, e.name, e.rel);
          if (lf(read(dest)) === lf(srcText)) continue;
          write(dest, srcText);
          changed = true;
        }
      }
      return changed;
    },
    uninstall: (root) => {
      let changed = false;
      const names = [...new Set(entries.map((e) => e.name))];
      for (const name of names) {
        for (const r of SKILL_ROOTS) {
          const skillMd = path.join(root, r, name, "SKILL.md");
          if (!(read(skillMd) ?? "").includes(SKILL_MARK)) continue;
          const dir = path.join(root, r, name);
          fs.rmSync(dir, { recursive: true, force: true });
          pruneDirs(root, path.dirname(dir));
          changed = true;
        }
      }
      return changed;
    },
  };
}

function jsonServerPart(rel, name) {
  return {
    name,
    files: [rel],
    ok: (root) => !!readJsonFile(root, rel)?.mcpServers?.graphify,
    install: (root) => editJson(root, rel, addServer),
    uninstall: (root) => editJson(root, rel, removeServer),
  };
}

const isChanged = (r) => r === true || r === "changed";

export const installPostCheckoutHook = (root) => installHookBlock(root, "post-checkout", START, POST_CHECKOUT_BLOCK);
export const uninstallPostCheckoutHook = (root) => uninstallHookBlock(root, "post-checkout", START, END);

/** Installs all wiring parts and git hooks. Returns { changed: [repo-relative files], messages: [lines] }. */
export function installWiring(root) {
  const changed = [];
  const messages = [];
  for (const p of parts()) {
    const r = p.install(root);
    if (isChanged(r)) changed.push(...p.files);
    else if (typeof r === "string" && r !== "same") messages.push(`doc-keeper: ${r}`);
  }
  const hook = installGitHook(root);
  if (hook.changed && hook.file) changed.push(hook.file);
  if (hook.message) messages.push(hook.message);
  const pc = installPostCheckoutHook(root);
  if (pc.changed && pc.file) changed.push(pc.file);
  return { changed: [...new Set(changed)], messages };
}

/** { missing: [what], warnings: [lines], files: [repo-relative setup files to commit] }. */
export function checkWiring(root) {
  const missing = [];
  const warnings = [];
  for (const p of parts()) if (!p.ok(root)) missing.push(p.name);
  const hook = gitHookState(root);
  if (hook.problem) missing.push(hook.problem.replace(/^doc-keeper: /, ""));
  else if (!hook.installed) missing.push(`git pre-push hook (${hook.loc.rel ?? hook.loc.file})`);
  if (hook.warning) warnings.push(hook.warning);
  return { missing, warnings, files: setupFiles(root) };
}

/** Removes every part. Returns { changed: [files] }. */
export function uninstallWiring(root) {
  const changed = [];
  for (const p of parts()) if (isChanged(p.uninstall(root))) changed.push(...p.files);
  if (uninstallGitHook(root)) changed.push(hookLocation(root).rel ?? "pre-push hook");
  if (uninstallPostCheckoutHook(root)) changed.push(hookLocation(root, "post-checkout").rel ?? "post-checkout hook");
  return { changed: [...new Set(changed)] };
}

/** Is p one of setup's files (an entry of setupFiles(root); a folder entry ends with "/" and matches what is inside)? */
export const isSetupPath = (setup, p) => setup.some((s) => (s.endsWith("/") ? p.startsWith(s) : p === s));

/** The repo-relative files setup owns or edits that exist now (what the person commits). */
export function setupFiles(root) {
  const list = [`${KIT_DIR}/`];
  for (const p of parts()) for (const f of p.files) {
    const text = read(path.join(root, f));
    if (text !== null && (f === CONFIG_FILE || /doc-keeper|graphify/.test(text))) list.push(f);
  }
  for (const name of ["pre-push", "post-checkout"]) {
    const loc = hookLocation(root, name);
    if (loc.rel && fs.existsSync(loc.file) && /doc-keeper/.test(read(loc.file) ?? "")) list.push(loc.rel);
  }
  return [...new Set(list)];
}
