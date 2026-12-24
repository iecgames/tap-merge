// Asset roles: what each Unity asset does in the game, worked out from the C# code before any agent looks at it.
// Every asset reference of the assets map (kit/lib/assets.mjs) gets a status: `placed` (a built-in component field holds
// it), `traced` / `traced, candidates` (its value reaches a role-revealing Unity call, with the file:line chain),
// `lost at <file>:<line> (<reason>)` or `no code use`. The C# is parsed with tree-sitter from graphify's Python
// (kit/tools/trace_cs.py, run with -I); the parse is cached per sha1 of each file's content. Output:
// graphify-out/asset-roles.json (version 1, compact, sorted) and the roles shown in the generated docs/assets/.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveCommand, spawnResolved } from "./agents.mjs";
import { unitExcludes } from "./config.mjs";
import { listTracked } from "./docs.mjs";
import { cleanEnv, commonDir } from "./git.mjs";
import { matcher } from "./glob.mjs";
import { GRAPH_DIR } from "./graph.mjs";

export const TRACE_SCRIPT = fileURLToPath(new URL("../tools/trace_cs.py", import.meta.url));
export const TRACE_UNAVAILABLE = "role trace unavailable (graphify's Python with tree-sitter not found)";
export const ROLES_FILE = "asset-roles.json";
/** Bumped when the parse tables change shape: older cache files are parsed again. */
const TABLE_VERSION = 2;
export const MAX_HOPS = 8;
export const MAX_CANDIDATES = 5;
export const STATUSES = ["placed", "traced", "traced, candidates", "lost", "no code use"];
const CODE_MAX = 160;
const CHAIN_MAX = MAX_HOPS + 1;

/**
 * Role-revealing Unity APIs (extend here). type "assign": `<x>.<member> = value`; "index": `<x>.<member>[i] = value`;
 * "call": the value is argument `arg` of `<method>(…)` (`receiver`: only on that receiver, `parent`: report the parent
 * argument, `onRecv`: the receiver is the object); "recv": the value is the receiver of `<method>()` (`args` 0: no
 * arguments, "string": a string first argument).
 */
export const SINKS = [
  { type: "assign", members: ["sprite", "overrideSprite"], kind: "sprite" },
  { type: "assign", members: ["texture", "mainTexture"], kind: "texture" },
  { type: "assign", members: ["material", "sharedMaterial"], kind: "material" },
  { type: "index", members: ["materials", "sharedMaterials"], kind: "material" },
  { type: "assign", members: ["clip"], kind: "sound" },
  { type: "call", method: "PlayOneShot", arg: 0, kind: "sound", onRecv: true },
  { type: "call", method: "PlayClipAtPoint", arg: 0, kind: "sound" },
  { type: "call", method: "Instantiate", arg: 0, kind: "prefab", parent: true },
  { type: "call", method: "InstantiateAsync", arg: 0, kind: "prefab", parent: true },
  { type: "recv", method: "Play", args: 0, kind: "effect" },
  { type: "recv", method: "Play", args: "string", kind: "animation" },
  { type: "assign", members: ["runtimeAnimatorController"], kind: "animation" },
  { type: "assign", members: ["font"], kind: "font" },
  { type: "assign", members: ["mesh", "sharedMesh"], kind: "model" },
  // AssetBundle loads by name (a GUID-string field holding the asset's GUID, a key, …).
  { type: "call", method: "LoadAsset", arg: 0, kind: "bundle load" },
  { type: "call", method: "LoadAssetAsync", arg: 0, kind: "bundle load" },
  { type: "call", method: "LoadAllAssets", arg: 0, kind: "bundle load" },
  { type: "call", method: "LoadAllAssetsAsync", arg: 0, kind: "bundle load" },
];

// Role words of built-in component fields (direct placement), by field name without indexes.
const PLACED = {
  m_Sprite: "sprite",
  m_audioClip: "sound",
  m_Materials: "material",
  m_Material: "material",
  m_SharedMaterial: "material",
  m_Mesh: "model",
  m_Controller: "animation controller",
  m_Avatar: "avatar",
  m_Font: "font",
  "m_FontData.m_Font": "font",
  m_fontAsset: "font",
  m_sharedMaterial: "material",
  m_Texture: "texture",
  m_SourcePrefab: "prefab instance",
  m_Shader: "shader",
  m_AnimationClips: "animation",
  m_Clip: "animation",
  m_Animation: "animation",
  m_PackedSprites: "packed in atlas",
  "m_EditorData.packables": "packed in atlas",
};

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const base = (p) => String(p).slice(String(p).lastIndexOf("/") + 1);
const stem = (p) => base(p).replace(/\.[^.]*$/, "");

let found = null;

/** Forgets the remembered findTracePython lookup (after graphify or its parser was installed). */
export function resetTracePython() {
  found = null;
}

/** The candidate interpreters in order (see README "Roles"). */
function pythonCandidates(cfg, env = process.env) {
  const out = [];
  const add = (p) => p && !out.includes(p) && out.push(p);
  if (env.DOC_KEEPER_TRACE_PYTHON) add(env.DOC_KEEPER_TRACE_PYTHON);
  if (typeof cfg?.trace?.python === "string" && cfg.trace.python) add(cfg.trace.python);
  const win = process.platform === "win32";
  const inVenv = (dir) => (win ? path.join(dir, "Scripts", "python.exe") : path.join(dir, "bin", "python"));
  const uv = resolveCommand("uv", env);
  if (uv) {
    const r = spawnResolved(uv, ["tool", "dir"], { encoding: "utf8", env: cleanEnv(), timeout: 20000 });
    const dir = String(r.stdout ?? "").trim().split(/\r?\n/).pop();
    if (r.status === 0 && dir) add(inVenv(path.join(dir, "graphifyy")));
  }
  if (env.APPDATA) add(inVenv(path.join(env.APPDATA, "uv", "tools", "graphifyy")));
  add(inVenv(path.join(os.homedir(), ".local", "share", "uv", "tools", "graphifyy")));
  if (env.PIPX_HOME) add(inVenv(path.join(env.PIPX_HOME, "venvs", "graphifyy")));
  add(inVenv(path.join(os.homedir(), ".local", "pipx", "venvs", "graphifyy")));
  if (env.USERPROFILE) add(inVenv(path.join(env.USERPROFILE, "pipx", "venvs", "graphifyy")));
  return out;
}

/** Does python import tree_sitter and tree_sitter_c_sharp? */
function worksWithTreeSitter(python) {
  try {
    if (!fs.statSync(python).isFile()) return false;
  } catch {
    return false;
  }
  const r = spawnResolved({ file: python, shell: false }, ["-I", "-B", "-c", "import tree_sitter, tree_sitter_c_sharp"], { env: cleanEnv(), timeout: 30000, stdio: "ignore" });
  return r.status === 0;
}

/**
 * graphify's Python with tree-sitter C#: env DOC_KEEPER_TRACE_PYTHON (`none` disables), config trace.python, the uv tool
 * folder (`uv tool dir`), the default uv folders, the pipx venvs. `candidates` replaces that list (tests). Returns the
 * interpreter path or null; the default lookup is remembered for the process.
 */
export function findTracePython(cfg, { candidates } = {}) {
  if (!candidates && String(process.env.DOC_KEEPER_TRACE_PYTHON ?? "").toLowerCase() === "none") return null;
  if (!candidates && found !== null && found.key === (cfg?.trace?.python ?? "")) return found.python;
  const list = candidates ?? pythonCandidates(cfg);
  const python = list.find((p) => String(p).toLowerCase() !== "none" && worksWithTreeSitter(p)) ?? null;
  if (!candidates) found = { key: cfg?.trace?.python ?? "", python };
  return python;
}

/**
 * A test for editor-only code, which never ships: a file under an `Editor/` folder, or in an assembly whose nearest
 * `.asmdef` (in its folder or a parent folder) has `includePlatforms: ["Editor"]`. Folder listings are cached per call.
 */
export function editorOnlyCode(root) {
  const byDir = new Map();
  const asmdefEditor = (dir) => {
    if (byDir.has(dir)) return byDir.get(dir);
    let v;
    let names = [];
    try {
      names = fs.readdirSync(path.join(root, dir || ".")).filter((n) => n.endsWith(".asmdef")).sort(cmp);
    } catch {
      names = [];
    }
    if (names.length) {
      let platforms = null;
      try {
        platforms = JSON.parse(fs.readFileSync(path.join(root, dir, names[0]), "utf8").replace(/^﻿/, "")).includePlatforms;
      } catch {
        platforms = null;
      }
      v = Array.isArray(platforms) && platforms.length === 1 && platforms[0] === "Editor";
    } else v = dir && dir !== "." ? asmdefEditor(path.posix.dirname(dir) === "." ? "" : path.posix.dirname(dir)) : false;
    byDir.set(dir, v);
    return v;
  };
  return (f) => /(^|\/)Editor\//.test(f) || asmdefEditor(path.posix.dirname(f) === "." ? "" : path.posix.dirname(f));
}

/**
 * The tracked .cs files parsed by default: under an Assets folder, minus the unit excludes (vendor code) and editor-only
 * code (`Editor/` folders, Editor-only asmdefs).
 */
export function defaultTraceFiles(root, cfg, tracked, isEditor = editorOnlyCode(root)) {
  const excluded = matcher(unitExcludes(root, cfg));
  return [...tracked].filter((f) => f.endsWith(".cs") && /(^|\/)Assets\//.test(f) && !excluded(f) && !isEditor(f)).sort(cmp);
}

/** "capSprites[2]" -> { field: "capSprites", steps: [["[", 0]], indices: [2] }; "<Icon>k__BackingField" -> "Icon". */
export function splitField(fieldPath) {
  const m = /^([^.[]+)(.*)$/.exec(String(fieldPath));
  if (!m) return { field: String(fieldPath), steps: [], indices: [] };
  const field = m[1].replace(/^<(\w+)>k__BackingField$/, "$1");
  const steps = [];
  const indices = [];
  for (const t of m[2].matchAll(/\[(\d+)\]|\.([^.[]+)/g)) {
    if (t[1] !== undefined) {
      steps.push(["[", indices.length]);
      indices.push(Number(t[1]));
    } else steps.push([".", t[2].replace(/^<(\w+)>k__BackingField$/, "$1")]);
  }
  return { field, steps, indices };
}

const sameStep = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1];

function sha1(buf) {
  return crypto.createHash("sha1").update(buf).digest("hex");
}

function readJsonFile(p) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}

/** One line per placed reference: "sprite of Body/Cap (SpriteRenderer) in Bottle.prefab". */
function placedRole(container, r) {
  const f = r.field.replace(/\[\d+\]/g, "");
  const kind = r.holder === "PrefabInstance" ? "prefab instance" : (PLACED[f] ?? (/m_TexEnvs/.test(f) ? `texture ${/\.(\w+)\.m_Texture$/.exec(f)?.[1] ?? ""}`.trim() : `${r.component}.${r.field}`));
  const obj = r.objectPath || "(root)";
  if (r.holder === "PrefabInstance") return { kind, role: `${kind} ${obj} in ${base(container)}` };
  return { kind, role: `${kind} of ${obj} (${r.component}) in ${base(container)}` };
}

/** Reads the guid of an asset's .meta file (cached). */
function metaGuid(root, asset, cache) {
  if (cache.has(asset)) return cache.get(asset);
  let g = null;
  try {
    g = /^guid:\s*([0-9a-fA-F]{32})/m.exec(fs.readFileSync(path.join(root, `${asset}.meta`), "utf8"))?.[1].toLowerCase() ?? null;
  } catch {
    g = null;
  }
  cache.set(asset, g);
  return g;
}

/**
 * The serialized list `field` of every MonoBehaviour document of a container: per document, per element, the guids it
 * references and the scalar value of keyField (`- id: cap_red` / `  sprite: {fileID…, guid…}`).
 */
function listElements(abs, field, keyField) {
  let text;
  try {
    text = fs.readFileSync(abs, "utf8");
  } catch {
    return [];
  }
  const docs = [];
  let cur = null;
  let inList = false;
  let el = null;
  for (const raw of text.split(/\r?\n/)) {
    if (raw.startsWith("--- ")) {
      cur = { elements: [] };
      docs.push(cur);
      inList = false;
      continue;
    }
    if (!cur) continue;
    const indent = raw.length - raw.trimStart().length;
    if (indent === 2 && raw.slice(2).startsWith(`${field}:`)) {
      inList = true;
      continue;
    }
    if (!inList) continue;
    if (indent < 2 || (indent === 2 && !raw.slice(2).startsWith("- "))) {
      inList = false;
      continue;
    }
    let body = raw.slice(indent);
    if (indent === 2 && body.startsWith("- ")) {
      el = { guids: new Set(), key: undefined };
      cur.elements.push(el);
      body = body.slice(2);
    }
    if (!el) continue;
    const g = /guid: ([0-9a-fA-F]{32})/.exec(body);
    if (g) el.guids.add(g[1].toLowerCase());
    const kv = /^(\w+):\s*(.*)$/.exec(body);
    if (kv && kv[1] === keyField) el.key = kv[2].trim().replace(/^'(.*)'$/, "$1").replace(/^"(.*)"$/, "$1");
  }
  return docs.filter((d) => d.elements.length);
}

/**
 * Traces the roles of every asset reference of the map. Writes graphify-out/asset-roles.json (or outPath) and returns
 * { available, reason?, assets, counts, lost, timedOut, untraced, stats } (null when `trace.enabled` is false).
 * Options: files (the .cs files to parse), deadline (ms epoch; the Python child is killed then and partial results are
 * written), cacheDir, outPath, log, candidates (interpreters, for tests), script (the tracer script, for tests).
 * A Python run that ends without its done line (not timed out) sets `failed` (why) and `untraced` (the result and the file).
 */
export function traceRoles(root, cfg, map, { files, deadline, cacheDir, outPath, log = () => {}, candidates, script = TRACE_SCRIPT } = {}) {
  if (cfg?.trace?.enabled === false || !map) return null;
  const t0 = Date.now();
  const out = outPath ?? path.join(root, GRAPH_DIR, ROLES_FILE);
  const write = (data) => {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(data) + "\n");
  };
  const python = findTracePython(cfg, { candidates });
  if (!python) {
    log(`role trace: skipped, ${TRACE_UNAVAILABLE}`);
    write({ version: 1, unavailable: TRACE_UNAVAILABLE, assets: {} });
    return { available: false, reason: TRACE_UNAVAILABLE, assets: {}, counts: {}, lost: [], timedOut: false, untraced: 0, stats: {} };
  }
  // Editor-only code never ships: it is never parsed, so propagation never follows into it (given files included).
  const isEditor = editorOnlyCode(root);
  const csFiles = files ? files.filter((f) => !isEditor(f)) : defaultTraceFiles(root, cfg, listTracked(root).keys(), isEditor);
  const parsedSet = new Set(csFiles);
  const cache = cacheDir ?? path.join(commonDir(root), "doc-keeper", "trace-cache");
  fs.mkdirSync(cache, { recursive: true });
  const tables = {};
  const shas = {};
  const toParse = [];
  for (const f of csFiles) {
    let buf;
    try {
      buf = fs.readFileSync(path.join(root, f));
    } catch {
      continue;
    }
    const sha = sha1(buf);
    shas[f] = sha;
    const hit = readJsonFile(path.join(cache, `${sha}.json`));
    if (hit && hit.v === TABLE_VERSION && hit.table) tables[f] = hit.table;
    else toParse.push({ file: f, abs: path.join(root, f) });
  }

  // Sources: script fields (by class and field shape) and loaded-by-name calls; everything else is placed.
  const { details } = map.internal;
  const sources = new Map();
  const refs = [];
  const sourceOf = (key, make) => {
    let s = sources.get(key);
    if (!s) {
      s = { id: sources.size, ...make() };
      sources.set(key, s);
    }
    return s;
  };
  for (const [container, det] of [...details].sort((a, b) => cmp(a[0], b[0]))) {
    for (const r of det.refs) {
      if (r.holder === "MonoBehaviour" && r.script && parsedSet.has(r.script)) {
        const sf = splitField(r.field);
        const cls = stem(r.script);
        const shape = sf.steps.map((s) => (s[0] === "[" ? "[]" : `.${s[1]}`)).join("");
        const src = sourceOf(`f\0${cls}\0${sf.field}\0${shape}`, () => ({ kind: "field", cls, field: sf.field, path: sf.steps, script: r.script }));
        refs.push({ container, r, src, sf });
      } else {
        // Built-in components, and fields of scripts outside the parsed set (a package component, vendor or editor code):
        // placed, with the role from the component, the field and the object.
        refs.push({ container, r, placed: placedRole(container, r) });
      }
    }
  }
  for (const e of map.loadedByName ?? []) {
    if (!e.target || !parsedSet.has(e.file)) continue;
    const src = sourceOf(`l\0${e.file}\0${e.line}\0${e.literal}`, () => ({ kind: "load", file: e.file, line: e.line, literal: e.literal, path: [] }));
    refs.push({ load: e, src });
  }

  // The Python run: parse what is not cached, then propagate from every source.
  const request = {
    parse: toParse,
    tables,
    sources: [...sources.values()].map(({ script, ...s }) => s),
    sinks: SINKS,
    maxHops: MAX_HOPS,
    maxCandidates: MAX_CANDIDATES,
  };
  // No time left (a job near its timeout): nothing is traced, the placed references are still written.
  const expired = !!deadline && deadline <= Date.now();
  const r = expired
    ? { stdout: "", stderr: "", status: null, signal: "SIGTERM", error: { code: "ETIMEDOUT" } }
    : spawnResolved({ file: python, shell: false }, ["-I", "-B", script], {
        input: JSON.stringify(request),
        encoding: "utf8",
        env: cleanEnv(),
        timeout: deadline ? Math.max(1, deadline - Date.now()) : undefined,
        maxBuffer: 1 << 30,
      });
  const results = new Map();
  let stats = {};
  let done = false;
  let error = null;
  for (const line of String(r.stdout ?? "").split("\n")) {
    if (!line.trim()) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (msg.table !== undefined) {
      tables[msg.table] = msg.data;
      const sha = shas[msg.table];
      if (sha) {
        try {
          fs.writeFileSync(path.join(cache, `${sha}.json`), JSON.stringify({ v: TABLE_VERSION, table: msg.data }));
        } catch {
          /* the cache is best effort */
        }
      }
    } else if (msg.r !== undefined) results.set(msg.r, msg);
    else if (msg.stats) stats = msg.stats;
    else if (msg.done) done = true;
    else if (msg.error) error = msg.error;
  }
  const timedOut = !done && !error && (r.error?.code === "ETIMEDOUT" || r.signal != null);
  const failed = !done && !timedOut ? String(error ?? (String(r.stderr ?? "").trim().split(/\r?\n/).pop() || r.error?.message || `exit ${r.status}`)).slice(0, 200) : null;
  if (failed) log(`role trace failed: ${failed}`);

  // Map the results back to references.
  const lines = new Map();
  const codeAt = (file, line) => {
    if (!lines.has(file)) {
      let text = "";
      try {
        text = fs.readFileSync(path.join(root, file), "utf8");
      } catch {
        text = "";
      }
      lines.set(file, text.split(/\r?\n/));
    }
    return (lines.get(file)[line - 1] ?? "").trim().slice(0, CODE_MAX);
  };
  const chainOf = (ch) => (ch ?? []).slice(0, CHAIN_MAX).map(([file, line]) => ({ file, line, code: codeAt(file, line) }));
  const localIndex = new Map();
  for (const [container, c] of Object.entries(map.containers)) {
    for (const l of c.localRefs ?? []) {
      const key = `${l.component}\0${l.field.replace(/\[\d+\]$/, "")}`;
      if (!localIndex.has(key)) localIndex.set(key, []);
      localIndex.get(key).push({ container, ...l });
    }
  }
  const objectOf = (rv, rc, m, at) => {
    if (rv) {
      const all = localIndex.get(`${rv[0]}\0${rv[1]}`) ?? [];
      const here = at ? all.filter((l) => l.container === at.container) : [];
      const same = here.filter((l) => l.objectPath === at.objectPath);
      const pick = same.length ? same : here.length ? here : all;
      const targets = [...new Set(pick.map((l) => `${base(l.container)} › ${l.targetObjectPath || "(root)"} (${l.targetComponent})`))];
      if (targets.length === 1) return targets[0];
    }
    return rc ? `\`${rc}\` in ${m}` : null;
  };
  const roleOf = (h, at) => {
    const obj = objectOf(h.rv, h.rc, h.m, at);
    switch (h.s) {
      case "prefab": {
        const parent = h.pa ? ` under ${objectOf(h.pv, h.pa, h.m, at)}` : "";
        return `prefab spawned by ${h.m}${parent}`;
      }
      case "sound":
        return obj ? `sound played by ${obj}` : `sound played in ${h.m}`;
      case "effect":
        return `effect played by ${obj ?? h.m}`;
      case "bundle load":
        return `loaded from an asset bundle by \`${h.cm ?? "LoadAsset"}\` in \`${h.m}\``;
      default:
        return `${h.s} on ${obj ?? `an object in ${h.m}`}`;
    }
  };
  const keyCache = new Map();
  const guidCache = new Map();
  const keyOf = (at, slot, kf, sf, target) => {
    if (!at || slot !== 0 || !sf.steps.length || sf.steps[0][0] !== "[") return undefined;
    const ck = `${at.container}\0${sf.field}\0${kf}`;
    if (!keyCache.has(ck)) keyCache.set(ck, listElements(path.join(root, at.container), sf.field, kf));
    const g = metaGuid(root, target, guidCache);
    const idx = sf.indices[0];
    const doc = keyCache.get(ck).find((d) => d.elements[idx]?.guids.has(g));
    return doc?.elements[idx]?.key;
  };
  const assets = {};
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  const lost = [];
  let untraced = 0;
  for (const ref of refs) {
    let entry;
    let target;
    if (ref.placed) {
      target = ref.r.target;
      entry = { from: ref.container, objectPath: ref.r.objectPath, field: ref.r.field, status: "placed", role: ref.placed.role, sink: ref.placed.kind, chain: [] };
    } else {
      const res = results.get(ref.src.id);
      const at = ref.r ? { container: ref.container, objectPath: ref.r.objectPath } : null;
      target = ref.r ? ref.r.target : ref.load.target;
      const head = ref.r
        ? { from: ref.container, objectPath: ref.r.objectPath, field: ref.r.field }
        : { from: `${ref.load.file}:${ref.load.line}`, objectPath: null, field: JSON.stringify(ref.load.literal) };
      if (!res) {
        untraced++;
        continue;
      }
      if (res.error) {
        // The tracer failed on this source (trace_cs.py reports it and goes on).
        entry = { ...head, status: `lost at ${ref.src.script ?? ref.src.file}:1 (unsupported syntax)`, role: null, sink: null, chain: [] };
        (assets[target] ??= []).push(entry);
        counts.lost++;
        lost.push({ asset: target, ...entry });
        continue;
      }
      const sf = ref.sf ?? { field: "", steps: [], indices: [] };
      const hits = [];
      for (const h of res.hits ?? []) {
        let keep = true;
        let oneOf = false;
        for (const f of h.flt ?? []) {
          const [slot, kind] = f;
          if (kind === "i") keep &&= sf.indices[slot] === f[2];
          else if (kind === "k") {
            const v = keyOf(at, slot, f[3], sf, target);
            if (v === undefined) oneOf = true;
            else keep &&= v === f[2];
          } else oneOf = true;
        }
        if (keep) hits.push({ h, oneOf });
      }
      if (hits.length) {
        const roles = [...new Set(hits.map(({ h, oneOf }) => `${roleOf(h, at)}${oneOf ? " (one of)" : ""}`))];
        const cand = [...new Set(hits.flatMap(({ h }) => h.cand ?? []))].sort(cmp);
        // A traced result wins over a lost one; the lost points stay as side paths of the evidence.
        const side = [];
        for (const lo of res.lost ?? []) {
          const [file, line] = lo.ch.at(-1);
          if (side.length < 3 && !side.some((s) => s.file === file && s.line === line)) side.push({ file, line, code: codeAt(file, line), why: lo.why });
        }
        entry = {
          ...head,
          status: cand.length ? "traced, candidates" : "traced",
          role: roles.length > 3 ? `${roles.slice(0, 3).join("; ")}; +${roles.length - 3} more` : roles.join("; "),
          sink: [...new Set(hits.map(({ h }) => h.s))].join(","),
          chain: chainOf(hits[0].h.ch),
          ...(cand.length ? { candidates: cand } : {}),
          ...(side.length ? { side } : {}),
        };
      } else if (res.hits?.length) {
        entry = { ...head, status: "no code use", role: null, sink: null, chain: [] };
      } else if (res.lost?.length) {
        const lo = res.lost[0];
        const [file, line] = lo.ch.at(-1);
        entry = { ...head, status: `lost at ${file}:${line} (${lo.why})`, role: null, sink: null, chain: chainOf(lo.ch) };
      } else if (res.missing === "class" || res.missing === "field") {
        entry = { ...head, status: `lost at ${ref.src.script ?? ref.src.file}:1 (unsupported syntax)`, role: null, sink: null, chain: [] };
      } else if (res.used && res.unread && !res.dead && sameStep(res.tail?.at(-1), res.unread.ch.at(-1))) {
        // The only trail ends at a property/method return that no parsed (runtime) code reads: no shipped code uses it.
        const [file, line] = res.unread.ch.at(-1);
        entry = { ...head, status: "no code use", role: `no runtime reader; ends at ${base(file)}:${line} ${res.unread.name} (read only by editor code or not at all)`, sink: null, chain: chainOf(res.unread.ch) };
      } else if (res.used) {
        const ch = [res.dead, res.tail, res.first && [res.first]].filter(Boolean).reduce((a, b) => (b.length > a.length ? b : a));
        const [file, line] = ch.at(-1);
        entry = { ...head, status: `lost at ${file}:${line} (unsupported syntax)`, role: null, sink: null, chain: chainOf(ch) };
      } else entry = { ...head, status: "no code use", role: null, sink: null, chain: [] };
    }
    (assets[target] ??= []).push(entry);
    const key = entry.status.startsWith("lost at") ? "lost" : entry.status;
    counts[key]++;
    if (key === "lost") lost.push({ asset: target, ...entry });
  }
  const sortedAssets = {};
  for (const a of Object.keys(assets).sort(cmp)) {
    sortedAssets[a] = assets[a].sort((x, y) => cmp(x.from, y.from) || cmp(x.objectPath ?? "", y.objectPath ?? "") || cmp(x.field, y.field) || cmp(x.status, y.status));
  }
  lost.sort((a, b) => cmp(a.asset, b.asset) || cmp(a.from, b.from) || cmp(a.objectPath ?? "", b.objectPath ?? "") || cmp(a.field, b.field));
  const data = { version: 1, ...(failed ? { failed, untraced } : timedOut ? { timedOut: true, untraced } : {}), assets: sortedAssets };
  write(data);
  const allStats = { ...stats, cached: csFiles.length - toParse.length, files: csFiles.length, sources: sources.size, ms: Date.now() - t0 };
  log(
    `role trace: ${counts.placed} placed, ${counts.traced + counts["traced, candidates"]} traced, ${counts.lost} lost, ${counts["no code use"]} no code use` +
      `${timedOut ? `, timed out (${untraced} untraced)` : ""}${failed ? `, failed (${untraced} untraced)` : ""} (${allStats.files} files, ${allStats.cached} cached, ${(allStats.ms / 1000).toFixed(1)} s)`,
  );
  return { available: true, assets: sortedAssets, counts, lost, timedOut, failed, untraced, stats: allStats };
}

/** The roles of the references to asset made from the given containers / files (from), or all of them. */
export function rolesOf(roles, asset, froms) {
  const list = roles?.assets?.[asset] ?? [];
  return froms ? list.filter((e) => froms.has(e.from) || froms.has(String(e.from).replace(/:\d+$/, ""))) : list;
}

/** "CapView.cs:12 → CapView.cs:20" (at most 6 steps, then "…"). */
export function evidenceText(chain) {
  const steps = (chain ?? []).map((s) => `${base(s.file)}:${s.line}`);
  return steps.length > 6 ? `${steps.slice(0, 6).join(" → ")} → …` : steps.join(" → ");
}

/**
 * The "used as" text of a set of role entries (one asset, or one reference): traced roles with their evidence, else the
 * first lost status, else "no code use"; placed-only entries give "" (the where-used text already shows them).
 */
export function roleText(entries) {
  const traced = entries.filter((e) => e.status.startsWith("traced"));
  if (traced.length) {
    const roles = [...new Set(traced.flatMap((e) => String(e.role).split("; ")))];
    const shown = roles.length > 3 ? `${roles.slice(0, 3).join("; ")}; +${roles.length - 3} more` : roles.join("; ");
    const cand = traced.find((e) => e.candidates)?.candidates;
    const ev = evidenceText(traced[0].chain);
    const side = traced.find((e) => e.side)?.side[0];
    const sideText = side ? ` (side path lost at ${base(side.file)}:${side.line}, ${side.why})` : "";
    return `used as ${shown}${cand ? ` (candidates: ${cand.slice(0, 5).join(", ")})` : ""}${ev ? ` · evidence ${ev}${sideText}` : sideText}`;
  }
  const lostOne = entries.find((e) => e.status.startsWith("lost at"));
  if (lostOne) return lostOne.status;
  const unused = entries.find((e) => e.status === "no code use" && e.role) ?? entries.find((e) => e.status === "no code use");
  if (unused) return unused.role ? `no code use: ${unused.role}` : "no code use";
  return "";
}

/** traceRoles that never throws: null (and one log line) on an error. */
export function traceRolesSafe(root, cfg, map, opts = {}) {
  try {
    return traceRoles(root, cfg, map, opts);
  } catch (e) {
    (opts.log ?? (() => {}))(`role trace failed: ${e?.message ?? e}`);
    return null;
  }
}
