// The code graph: graphify (`graphify update .`, GRAPHIFY_BACKEND=none) writes graphify-out/graph.json; doc-keeper adds
// Unity asset -> script edges (graphify-out/unity-edges.json) from `m_Script` references and `*.cs.meta` guids.
// Both are read as file-level edges for maybe-affected docs and the overview.
import fs from "node:fs";
import path from "node:path";
import { resolveCommand, spawnResolved } from "./agents.mjs";

export const GRAPH_DIR = "graphify-out";
export const DEFAULT_GRAPH_COMMAND = ["graphify", "update", ".", "--force", "--no-cluster"];
export const ASSET_EXT = /\.(unity|prefab|asset|controller|overrideController)$/;
const SCRIPT_REF = /m_Script: \{fileID: 11500000, guid: ([0-9a-fA-F]{32})/g;
export const LFS_POINTER = "version https://git-lfs.github.com/spec/";

/** Runs the graph command at root. Returns { ok, message }. */
export function runGraphCommand(root, cfg, { env = process.env, timeout } = {}) {
  const command = Array.isArray(cfg.graph?.command) && cfg.graph.command.length ? cfg.graph.command : DEFAULT_GRAPH_COMMAND;
  const resolved = resolveCommand(command[0], env);
  if (!resolved) return { ok: false, message: `${command[0]} is not on PATH (run node .doc-keeper/setup.mjs)` };
  const r = spawnResolved(resolved, command.slice(1), { cwd: root, env: { ...env, GRAPHIFY_BACKEND: "none" }, encoding: "utf8", timeout });
  if (r.error || r.status !== 0) {
    const text = String(r.stderr || r.stdout || r.error?.message || "").trim().split(/\r?\n/).pop();
    return { ok: false, message: `graph build failed: ${text || `exit ${r.status}`}` };
  }
  return { ok: true, message: "graph built" };
}

/** The script guids found in one asset file, read in chunks (scenes can be tens of MB). { guids, lfs } */
export function scriptGuidsOf(file) {
  const guids = new Set();
  let fd;
  try {
    fd = fs.openSync(file, "r");
  } catch {
    return { guids, lfs: false };
  }
  const buf = Buffer.alloc(1 << 20);
  let carry = "";
  let first = true;
  let lfs = false;
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      const text = carry + buf.toString("latin1", 0, n);
      if (first && text.startsWith(LFS_POINTER)) {
        lfs = true;
        break;
      }
      first = false;
      for (const m of text.matchAll(SCRIPT_REF)) guids.add(m[1].toLowerCase());
      carry = text.slice(-100);
    }
  } finally {
    fs.closeSync(fd);
  }
  return { guids, lfs };
}

/** Builds graphify-out/unity-edges.json from the tracked files present on disk. Returns { edges, lfsIncomplete }. */
export function buildUnityEdges(root, files) {
  const byGuid = new Map();
  for (const f of files) {
    if (!f.endsWith(".cs.meta")) continue;
    try {
      const m = /^guid:\s*([0-9a-fA-F]{32})/m.exec(fs.readFileSync(path.join(root, f), "utf8"));
      if (m) byGuid.set(m[1].toLowerCase(), f.slice(0, -".meta".length));
    } catch {
      /* not on disk */
    }
  }
  const edges = [];
  let lfsIncomplete = false;
  for (const f of files) {
    if (!ASSET_EXT.test(f)) continue;
    const { guids, lfs } = scriptGuidsOf(path.join(root, f));
    if (lfs) lfsIncomplete = true;
    for (const g of guids) if (byGuid.has(g)) edges.push({ source: f, target: byGuid.get(g), relation: "uses_script" });
  }
  edges.sort((a, b) => a.source.localeCompare(b.source) || a.target.localeCompare(b.target));
  const data = { version: 1, lfsIncomplete, edges };
  fs.mkdirSync(path.join(root, GRAPH_DIR), { recursive: true });
  fs.writeFileSync(path.join(root, GRAPH_DIR, "unity-edges.json"), JSON.stringify(data, null, 1) + "\n");
  return data;
}

const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/^\.\//, "");

/**
 * The graph as file-level edges: { fileEdges: [[from, to]] (graphify, different files), unity: [{source,target}],
 * lfsIncomplete, hasGraph }. Missing files give empty lists.
 */
export function loadGraph(root, { deadline } = {}) {
  const out = { fileEdges: [], unity: [], lfsIncomplete: false, hasGraph: false, timedOut: false };
  try {
    const u = JSON.parse(fs.readFileSync(path.join(root, GRAPH_DIR, "unity-edges.json"), "utf8"));
    out.unity = u.edges ?? [];
    out.lfsIncomplete = !!u.lfsIncomplete;
  } catch {
    /* none yet */
  }
  if (deadline && Date.now() > deadline) return { ...out, timedOut: true };
  let g;
  try {
    g = JSON.parse(fs.readFileSync(path.join(root, GRAPH_DIR, "graph.json"), "utf8"));
  } catch {
    return out;
  }
  out.hasGraph = true;
  const fileOf = new Map();
  for (const n of g.nodes ?? []) if (n?.source_file) fileOf.set(n.id, norm(n.source_file));
  for (const l of g.links ?? g.edges ?? []) {
    const a = fileOf.get(typeof l.source === "object" ? l.source?.id : l.source);
    const b = fileOf.get(typeof l.target === "object" ? l.target?.id : l.target);
    if (a && b && a !== b) out.fileEdges.push([a, b]);
  }
  return out;
}

/** Map of file -> Set of files one edge away (either direction, graphify and Unity edges). */
export function neighbours(graph) {
  const adj = new Map();
  const link = (a, b) => {
    if (!adj.has(a)) adj.set(a, new Set());
    adj.get(a).add(b);
  };
  for (const [a, b] of graph.fileEdges) {
    link(a, b);
    link(b, a);
  }
  for (const e of graph.unity) {
    link(e.source, e.target);
    link(e.target, e.source);
  }
  return adj;
}
