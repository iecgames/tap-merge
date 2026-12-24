// The assets map: which objects every Unity scene has and which prefabs, models, sprites/textures, sounds, effects,
// materials, animations and ScriptableObjects it uses, and where. Static extraction (no Unity editor): the GUIDs of the
// tracked `.meta` files and a light line-based scan of the text YAML of scenes, prefabs and assets. Output:
// graphify-out/assets.json (version 1, sorted, compact) and the generated docs/assets/<scene>.md, docs/assets/INDEX.md and
// the content inventory docs/assets/content/*.md (asset bundles, Addressables, Resources, data sets).
import fs from "node:fs";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { unitExcludes, validGlobList } from "./config.mjs";
import { listTracked } from "./docs.mjs";
import { globError, matcher } from "./glob.mjs";
import { GRAPH_DIR, LFS_POINTER } from "./graph.mjs";
import { GENERATED_HEADER, withoutSource } from "./overview.mjs";
import { TRACE_UNAVAILABLE, roleText, rolesOf, traceRolesSafe } from "./trace.mjs";

export const CONTAINER_EXT = /\.(unity|prefab|asset|mat|controller|overrideController|anim|spriteatlas)$/;
export const BUILTIN_GUIDS = new Set(["0000000000000000e000000000000000", "0000000000000000f000000000000000"]);
const GUID_LINE = /^guid:\s*([0-9a-fA-F]{32})/m;
const HEADER = /^--- !u!(-?\d+) &(-?\d+)( stripped)?/;
const REF = /\{fileID: (-?\d+)(?:, guid: ([0-9a-fA-F]{32}))?/g;
const FILE_ID = /fileID: (-?\d+)/;
const GUID_IN = /guid: ([0-9a-fA-F]{32})/;
// A scalar that may be a GUID string (`_levelPrefabGuid: 0123…`, quoted or not): exactly 32 hex characters.
const HEX32 = /^['"]?[0-9a-fA-F]{32}['"]?$/;
const hex32 = (t) => t.length >= 32 && t.length <= 34 && HEX32.test(t);
const MOD = /^m_Modification\.m_Modifications\[(\d+)\]\.(\w+)$/;
// Fields that only build the hierarchy or link to the prefab (and m_Script, already on the component).
const STRUCTURAL = new Set([
  "m_GameObject",
  "m_Father",
  "m_Children",
  "m_Component",
  "m_PrefabInstance",
  "m_PrefabAsset",
  "m_CorrespondingSourceObject",
  "m_PrefabInternal",
  "m_PrefabParentObject",
  "m_Script",
  "m_Name",
]);
// Components whose same-file references are kept (localRefs).
const LOCAL_TYPES = new Set(["MonoBehaviour", "SpriteRenderer", "MeshRenderer", "SkinnedMeshRenderer", "AudioSource", "ParticleSystemRenderer", "LineRenderer", "TrailRenderer"]);
// Package scripts that show up often; used only for the component name (the script itself stays "unresolved script").
const KNOWN_SCRIPTS = {
  "76c392e42b5098c458856cdf6ecaaaa1": "EventSystem",
  "4f231c4fb786f3946a6b90b886c48677": "StandaloneInputModule",
  fe87c0e1cc204ed48ad3b37840f39efc: "Image",
  "4e29b1a8efbd4b44bb3f3716e73f07ff": "Button",
  "0cd44c1031e13a943bb63640046fad76": "CanvasScaler",
  dc42784cf147c0c48a680349fa168899: "GraphicRaycaster",
  "5f7201a12d95ffc409449d95f23cf332": "Text",
  f4688fdb7df04437aeb418b961361dc5: "TextMeshProUGUI",
};
const KINDS = { unity: "scene", prefab: "prefab", asset: "asset", mat: "material", controller: "controller", overrideController: "overrideController", anim: "animation", spriteatlas: "spriteatlas" };
const EXT_TYPE = {
  fbx: "model",
  obj: "model",
  blend: "model",
  dae: "model",
  spriteatlas: "texture",
  mat: "material",
  prefab: "prefab",
  anim: "animation",
  controller: "animation",
  overrideController: "animation",
  asset: "scriptable",
  shader: "shader",
  shadergraph: "shader",
  shadersubgraph: "shader",
  cginc: "shader",
  hlsl: "shader",
  ttf: "font",
  otf: "font",
  fontsettings: "font",
  unity: "scene",
};
for (const e of ["png", "jpg", "jpeg", "tga", "psd", "tif", "tiff", "gif", "bmp", "exr", "hdr", "webp", "iff", "pict"]) EXT_TYPE[e] = "texture";
for (const e of ["wav", "mp3", "ogg", "aif", "aiff", "aifc", "flac", "mod", "it", "s3m", "xm"]) EXT_TYPE[e] = "audio";
/** Asset types in the order of the docs (scene table columns and assets.json keys). */
export const ASSET_TYPES = ["prefab", "model", "texture", "audio", "sfx", "vfx", "material", "animation", "scriptable", "shader", "font", "scene", "other"];
const SCENE_MAX_LINES = 400;
const INDEX_MAX_LINES = 600;
const GROUP_NAMES = 10;

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sorted = (it) => [...it].sort(cmp);
const posix = (p) => p.split(path.sep).join("/");
const base = (p) => p.slice(p.lastIndexOf("/") + 1);
const stem = (p) => base(p).replace(/\.[^.]*$/, "");
const dirOf = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : ".");
const join = (a, b) => (a === "" ? b : b === "" ? a : `${a}/${b}`);
const code = (s) => `\`${String(s).replace(/`/g, "'")}\``;
const fieldOf = (propertyPath) => String(propertyPath).replace(/\.Array\.data\[(\d+)\]/g, "[$1]");

/** The asset type of a path from its extension ("folder" for folders, "other" when unknown). */
export function assetType(p, folders) {
  if (folders?.has(p)) return "folder";
  const dot = p.lastIndexOf(".");
  if (dot < 0 || dot < p.lastIndexOf("/")) return "other";
  return EXT_TYPE[p.slice(dot + 1)] ?? EXT_TYPE[p.slice(dot + 1).toLowerCase()] ?? "other";
}

function unquote(text) {
  const t = text.trim();
  if (t.startsWith("'") && t.endsWith("'") && t.length > 1) return t.slice(1, -1).replace(/''/g, "'");
  if (t.startsWith('"') && t.endsWith('"') && t.length > 1) {
    try {
      return JSON.parse(t);
    } catch {
      return t.slice(1, -1);
    }
  }
  return t;
}

const fileIdOf = (text) => {
  const m = FILE_ID.exec(text);
  return m && m[1] !== "0" ? m[1] : null;
};
const guidOf = (text) => GUID_IN.exec(text)?.[1].toLowerCase() ?? null;

/** Calls onLine for every line of a text YAML file (read in chunks, decoded as UTF-8). Returns null, or why it is unreadable. */
export function readYamlLines(abs, onLine) {
  let fd;
  try {
    fd = fs.openSync(abs, "r");
  } catch {
    return "not on disk";
  }
  const buf = Buffer.alloc(1 << 20);
  const decoder = new StringDecoder("utf8");
  let carry = "";
  let first = true;
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      if (first) {
        first = false;
        const head = buf.toString("latin1", buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? 3 : 0, Math.min(n, 64));
        if (head.startsWith(LFS_POINTER)) return "LFS pointer (not pulled)";
        if (!head.startsWith("%YAML")) return buf.subarray(0, n).includes(0) ? "binary (not text YAML)" : "not text YAML";
      }
      const text = carry + decoder.write(buf.subarray(0, n));
      let start = 0;
      for (let nl = text.indexOf("\n"); nl >= 0; nl = text.indexOf("\n", start)) {
        onLine(text.charCodeAt(nl - 1) === 13 ? text.slice(start, nl - 1) : text.slice(start, nl));
        start = nl + 1;
      }
      carry = text.slice(start);
    }
    if (first) return "empty file";
    const rest = carry + decoder.end();
    if (rest) onLine(rest.endsWith("\r") ? rest.slice(0, -1) : rest);
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

/** "key: value" / "key:" -> { key, value }, or null when the text is a plain item. */
function splitKey(line, from) {
  const ch = line.charCodeAt(from);
  if (ch === 123 || ch === 91 || ch === 34 || ch === 39) return null; // { [ " '
  const colon = line.indexOf(":", from);
  if (colon < 0) return null;
  if (colon === line.length - 1) return { key: line.slice(from, colon), value: "" };
  if (line.charCodeAt(colon + 1) !== 32) return null;
  return { key: line.slice(from, colon), value: line.slice(colon + 2) };
}

/**
 * Parses one container: documents (`--- !u!<classId> &<fileId>[ stripped]`), their class name, m_Name, hierarchy links,
 * script guid, prefab-instance data and every `{fileID[, guid]}` reference with its YAML property path, plus candidate
 * GUID-string references (`guidStrings`: a scalar of exactly 32 hex characters, { field, guid, byString }).
 * Returns { docs: Map<fileId, doc> } or { unreadable: reason }.
 */
export function parseContainer(abs) {
  const docs = new Map();
  let doc = null;
  let stack = [];
  let pending = null;
  const prefix = () => {
    let s = "";
    for (const f of stack) s += f.idx >= 0 ? `${f.name}[${f.idx}].` : `${f.name}.`;
    return s;
  };
  const onValue = (field, text) => {
    if (doc.inst) {
      const pi = doc.inst;
      if (field === "m_SourcePrefab" || field === "m_ParentPrefab") pi.source = guidOf(text);
      else if (field === "m_Modification.m_TransformParent") pi.parent = fileIdOf(text);
      else {
        const m = MOD.exec(field);
        if (m) (pi.mods[m[1]] ??= {})[m[2]] = text;
      }
      return;
    }
    switch (field) {
      case "m_Name":
        doc.name = unquote(text);
        return;
      case "m_GameObject":
        doc.go = fileIdOf(text);
        return;
      case "m_Father":
        doc.father = fileIdOf(text);
        return;
      case "m_Script":
        doc.script = guidOf(text);
        return;
      case "m_PrefabInstance":
      case "m_PrefabInternal":
        doc.prefabInstance = fileIdOf(text);
        return;
      case "m_CorrespondingSourceObject":
      case "m_PrefabParentObject": {
        const f = fileIdOf(text);
        const g = guidOf(text);
        if (f && g) doc.source = { fileId: f, guid: g };
        return;
      }
    }
    const structural = () => {
      let end = field.length;
      for (let k = 0; k < field.length; k++) {
        const c = field.charCodeAt(k);
        if (c === 46 || c === 91) {
          end = k;
          break;
        }
      }
      return STRUCTURAL.has(end === field.length ? field : field.slice(0, end));
    };
    // A candidate GUID-string reference: kept only when buildAssetMap finds a tracked asset with that .meta GUID.
    if (text.length <= 40) {
      const t = text.trim();
      if (hex32(t)) {
        if (!structural()) doc.guidStrings.push({ field, guid: t.replace(/['"]/g, "").toLowerCase(), byString: true });
        return;
      }
    }
    if (!text.includes("fileID") || text.charCodeAt(0) === 34 || text.charCodeAt(0) === 39) return; // quoted strings hold no refs
    if (structural()) return;
    REF.lastIndex = 0;
    for (const m of text.matchAll(REF)) {
      if (m[1] === "0") continue;
      doc.refs.push({ field, fileId: m[1], guid: m[2] ? m[2].toLowerCase() : null });
    }
  };
  const flush = () => {
    const p = pending;
    pending = null;
    if (p.field !== null) onValue(p.field, p.text);
  };
  const setPending = (key, text, threshold, itemField) => {
    let field = null;
    if (itemField !== undefined) field = doc.inst || text.includes("fileID") || hex32(text) ? itemField() : null;
    else if (!stack.length) field = key;
    else if (doc.inst || text.includes("fileID") || hex32(text)) field = prefix() + key;
    pending = { field, text, threshold };
  };
  const reason = readYamlLines(abs, (line) => {
    let i = 0;
    while (line.charCodeAt(i) === 32) i++;
    if (pending) {
      if (i === line.length || i > pending.threshold) {
        pending.text += ` ${line.slice(i)}`;
        return;
      }
      flush();
    }
    if (i === line.length) return;
    if (i === 0) {
      if (line.startsWith("--- ")) {
        const m = HEADER.exec(line);
        stack = [];
        doc = m ? { fileId: m[2], classId: Number(m[1]), stripped: !!m[3], type: null, refs: [], guidStrings: [] } : null;
        if (doc) docs.set(doc.fileId, doc);
        return;
      }
      if (doc && doc.type === null && line.charCodeAt(0) !== 37) {
        doc.type = line.endsWith(":") ? line.slice(0, -1) : line;
        if (doc.type === "PrefabInstance" || (doc.type === "Prefab" && doc.classId === 1001)) doc.inst = { source: null, parent: null, mods: {} };
      }
      return;
    }
    if (!doc) return;
    if (line.charCodeAt(i) === 45 && (i + 1 === line.length || line.charCodeAt(i + 1) === 32)) {
      while (stack.length && stack[stack.length - 1].indent > i) stack.pop();
      const owner = stack[stack.length - 1];
      if (!owner) return;
      owner.idx++;
      const c = i + 2;
      if (c >= line.length) return;
      const kv = splitKey(line, c);
      if (!kv) setPending(null, line.slice(c), i, () => prefix().slice(0, -1));
      else if (kv.value === "") stack.push({ indent: c, name: kv.key, idx: -1 });
      else setPending(kv.key, kv.value, c, () => prefix() + kv.key);
      return;
    }
    while (stack.length && stack[stack.length - 1].indent >= i) stack.pop();
    const kv = splitKey(line, i);
    if (!kv) return;
    if (kv.value === "") stack.push({ indent: i, name: kv.key, idx: -1 });
    else setPending(kv.key, kv.value, i);
  });
  if (pending && doc) flush();
  return reason ? { unreadable: reason } : { docs };
}

const BUNDLE_NAME = /^[ \t]*assetBundleName:[ \t]*(.*)$/m;
const BUNDLE_VARIANT = /^[ \t]*assetBundleVariant:[ \t]*(.*)$/m;

/**
 * { guid -> asset path }, folder paths and the asset bundle names (`assetBundleName` and `assetBundleVariant`, "name" or
 * "name.variant"; empty means none) from the tracked .meta files.
 */
function guidTable(root, files) {
  const byGuid = new Map();
  const folders = new Set();
  const bundleOf = new Map();
  for (const f of files) {
    if (!f.endsWith(".meta")) continue;
    let text;
    try {
      text = fs.readFileSync(path.join(root, f), "utf8");
    } catch {
      continue;
    }
    const m = GUID_LINE.exec(text);
    if (!m) continue;
    const asset = f.slice(0, -".meta".length);
    byGuid.set(m[1].toLowerCase(), asset);
    if (/^folderAsset: yes/m.test(text)) folders.add(asset);
    if (text.includes("assetBundleName:")) {
      const name = unquote(BUNDLE_NAME.exec(text)?.[1] ?? "");
      const variant = unquote(BUNDLE_VARIANT.exec(text)?.[1] ?? "");
      if (name) bundleOf.set(asset, variant ? `${name}.${variant}` : name);
    }
  }
  return { byGuid, folders, bundleOf };
}

/**
 * The asset bundles named in the .meta files: { bundles: { <name[.variant]>: [paths] }, via: Map<path, folder> }. A name
 * on a folder applies to the assets inside it without a name of their own (the nearest named folder wins); those are
 * listed under that bundle and recorded in `via`.
 */
function metaBundles(byGuid, folders, bundleOf) {
  const lists = new Map();
  const via = new Map();
  const add = (name, p) => (lists.get(name) ?? lists.set(name, []).get(name)).push(p);
  const namedFolders = new Map([...bundleOf].filter(([p]) => folders.has(p)));
  for (const p of byGuid.values()) {
    if (folders.has(p)) continue;
    const own = bundleOf.get(p);
    if (own) {
      add(own, p);
      continue;
    }
    if (!namedFolders.size) continue;
    for (let d = p.lastIndexOf("/"); d > 0; d = p.lastIndexOf("/", d - 1)) {
      const name = namedFolders.get(p.slice(0, d));
      if (!name) continue;
      add(name, p);
      via.set(p, p.slice(0, d));
      break;
    }
  }
  const bundles = {};
  for (const name of sorted(lists.keys())) bundles[name] = sorted(lists.get(name));
  return { bundles, via };
}

const ADDRESSABLE_GROUP = /(^|\/)Assets\/AddressableAssetsData\/AssetGroups\/[^/]+\.asset$/;

/**
 * The Addressables groups (`AddressableAssetsData/AssetGroups/*.asset`), read line by line: the group's top-level
 * `m_Name` and per `m_SerializeEntries` item its `m_GUID`, `m_Address` and `m_SerializedLabels`. Returns { groups:
 * { <group>: [{ path, address, labels }] } (sorted), addresses: Map<address, path>, addressable: Set<path> }. Folder
 * entries stay the folder (not expanded); entries whose GUID no tracked .meta has are dropped.
 */
function addressableGroups(root, files, byGuid) {
  const lists = new Map();
  const addresses = new Map();
  const addressable = new Set();
  for (const f of files) {
    if (!ADDRESSABLE_GROUP.test(f)) continue;
    let name = null;
    let inEntries = false;
    let entry = null;
    let labelsIndent = -1;
    const entries = [];
    const reason = readYamlLines(path.join(root, f), (line) => {
      let i = 0;
      while (line.charCodeAt(i) === 32) i++;
      if (i === line.length) return;
      if (i === 0) {
        inEntries = false;
        entry = null;
        labelsIndent = -1;
        return;
      }
      const item = line.charCodeAt(i) === 45 && (i + 1 === line.length || line.charCodeAt(i + 1) === 32);
      if (labelsIndent >= 0) {
        if (item && i >= labelsIndent) {
          const label = unquote(line.slice(i + 2));
          if (label) entry.labels.push(label);
          return;
        }
        labelsIndent = -1;
      }
      if (i === 2 && !item) {
        inEntries = false;
        entry = null;
        const kv = splitKey(line, 2);
        if (!kv) return;
        if (kv.key === "m_Name") name = unquote(kv.value);
        else if (kv.key === "m_SerializeEntries" && kv.value === "") inEntries = true;
        return;
      }
      if (!inEntries) return;
      const at = item && i === 2 ? 4 : i;
      if (item && i === 2) {
        entry = { guid: null, address: "", labels: [] };
        entries.push(entry);
      }
      if (!entry || at !== 4) return;
      const kv = splitKey(line, at);
      if (!kv) return;
      if (kv.key === "m_GUID") entry.guid = unquote(kv.value).toLowerCase();
      else if (kv.key === "m_Address") entry.address = unquote(kv.value);
      else if (kv.key === "m_SerializedLabels") {
        const v = kv.value.trim();
        if (v === "") labelsIndent = at;
        else if (v.startsWith("[")) entry.labels.push(...v.slice(1, -1).split(",").map(unquote).filter(Boolean));
      }
    });
    if (reason) continue;
    const group = name || stem(f);
    const list = lists.get(group) ?? lists.set(group, []).get(group);
    for (const e of entries) {
      const p = e.guid ? byGuid.get(e.guid) : null;
      if (!p) continue;
      addressable.add(p);
      addresses.set(e.address, p);
      list.push({ path: p, address: e.address, labels: sorted(new Set(e.labels)) });
    }
  }
  const groups = {};
  for (const g of sorted(lists.keys())) groups[g] = lists.get(g).sort((a, b) => cmp(a.address, b.address) || cmp(a.path, b.path));
  return { groups, addresses, addressable };
}

function readText(abs) {
  try {
    const text = fs.readFileSync(abs, "utf8");
    return text.startsWith(LFS_POINTER) ? null : text;
  } catch {
    return null;
  }
}

/** The scenes the map covers: `assetsScenes` globs, else the enabled build-settings scenes, else every scene not excluded. */
export function chooseScenes(root, cfg, files, byGuid) {
  const scenes = files.filter((f) => f.endsWith(".unity"));
  if (validGlobList(cfg.assetsScenes)) {
    const m = matcher(cfg.assetsScenes.filter((g) => !globError(g)));
    return sorted(scenes.filter(m));
  }
  const all = new Set(scenes);
  const chosen = new Set();
  for (const f of files) {
    const m = /(^|\/)ProjectSettings\/EditorBuildSettings\.asset$/.exec(f);
    if (!m) continue;
    const projectPrefix = f.slice(0, m.index + m[1].length);
    const text = readText(path.join(root, f));
    if (!text) continue;
    for (const entry of text.replace(/\r\n/g, "\n").split(/\n\s*- enabled: /).slice(1)) {
      if (!entry.startsWith("1")) continue;
      const g = /\n\s*guid: ([0-9a-fA-F]{32})/.exec(entry)?.[1]?.toLowerCase();
      const p = /\n\s*path: (.*)/.exec(entry)?.[1]?.trim();
      const byG = g ? byGuid.get(g) : null;
      if (byG && all.has(byG)) chosen.add(byG);
      else if (p && all.has(projectPrefix + unquote(p))) chosen.add(projectPrefix + unquote(p));
    }
  }
  if (chosen.size) return sorted(chosen);
  const excluded = matcher(unitExcludes(root, cfg));
  return sorted(scenes.filter((s) => !excluded(s)));
}

/** The scenes the map would cover (chooseScenes over the tracked files), without building the map. */
export function listScenes(root, cfg, files) {
  return chooseScenes(root, cfg, files, guidTable(root, files).byGuid);
}

const RESOURCES_CALL = /Resources\.Load(All)?(?:Async)?\s*(?:<[^>()]*>)?\s*\(\s*"((?:[^"\\\n]|\\.)*)"/g;
const ADDRESSABLES_CALL = /Addressables\.(?:Load\w*|InstantiateAsync)\s*(?:<[^>()]*>)?\s*\(\s*"((?:[^"\\\n]|\\.)*)"/g;

/**
 * Resources.Load* and Addressables calls with a string literal in the tracked .cs files, matched to assets (addressables:
 * the addressableGroups result). Returns { entries, addressable, resources: [{ path, key }] (every tracked file under a
 * Resources/ folder) }.
 */
function loadedByName(root, files, { addresses, addressable }) {
  // Resources: "<...>/Resources/<key>.<ext>" -> key; the last Resources segment wins.
  const resources = new Map();
  const resourceRoots = new Set();
  const resourceFiles = [];
  for (const f of files) {
    if (f.endsWith(".meta")) continue;
    const at = f.lastIndexOf("Resources/");
    if (at < 0 || (at > 0 && f[at - 1] !== "/")) continue;
    const rel = f.slice(at + "Resources/".length);
    const key = rel.replace(/\.[^./]*$/, "");
    resourceRoots.add(f.slice(0, at + "Resources".length));
    resourceFiles.push({ path: f, key });
    if (!resources.has(key)) resources.set(key, []);
    resources.get(key).push(f);
  }
  const out = [];
  for (const f of files) {
    if (!f.endsWith(".cs")) continue;
    const text = readText(path.join(root, f));
    if (!text || (!text.includes("Resources.Load") && !text.includes("Addressables."))) continue;
    const lineAt = lineCounter(text);
    for (const m of text.matchAll(RESOURCES_CALL)) {
      const literal = m[2];
      const line = lineAt(m.index);
      let targets;
      if (m[1]) {
        const dir = literal.replace(/\/+$/, "");
        targets = sorted(resourceRoots).filter((r) => files.some((x) => x.startsWith(`${dir ? `${r}/${dir}` : r}/`) && !x.endsWith(".meta"))).map((r) => (dir ? `${r}/${dir}` : r));
      } else targets = sorted(resources.get(literal) ?? []);
      if (!targets.length) out.push({ file: f, line, literal, target: null, kind: "resources" });
      for (const target of targets) out.push({ file: f, line, literal, target, kind: "resources" });
    }
    for (const m of text.matchAll(ADDRESSABLES_CALL)) out.push({ file: f, line: lineAt(m.index), literal: m[1], target: addresses.get(m[1]) ?? null, kind: "addressables" });
  }
  out.sort((a, b) => cmp(a.file, b.file) || a.line - b.line || cmp(a.literal, b.literal) || cmp(a.target ?? "", b.target ?? ""));
  return { entries: out, addressable, resources: resourceFiles.sort((a, b) => cmp(a.path, b.path)) };
}

/** index -> 1-based line number, for increasing indexes. */
function lineCounter(text) {
  let pos = 0;
  let line = 1;
  return (index) => {
    for (let i = text.indexOf("\n", pos); i >= 0 && i < index; i = text.indexOf("\n", i + 1)) {
      line++;
      pos = i + 1;
    }
    return line;
  };
}

/**
 * Builds the assets map of the checkout at root from the tracked files (`files`) and writes it to jsonPath
 * (default <root>/graphify-out/assets.json). Returns the map: the assets.json data plus `unreferenced`, `stats` and
 * per-container details used by the docs.
 */
export function buildAssetMap(root, cfg, files, { jsonPath } = {}) {
  const t0 = Date.now();
  const { byGuid, folders, bundleOf } = guidTable(root, files);
  const counts = { builtin: 0, unresolved: 0, guidStrings: 0 };
  const resolve = (guid) => {
    if (BUILTIN_GUIDS.has(guid)) {
      counts.builtin++;
      return null;
    }
    const p = byGuid.get(guid);
    if (!p) counts.unresolved++;
    return p ?? null;
  };
  const tracked = new Set(files);
  // GUID-string references: held by a MonoBehaviour of a tracked .cs script (package scripts such as TMP never resolve),
  // to a tracked asset (not a folder, not built in, not the container itself); looked up in byGuid only, so the
  // unresolved and built-in counts stay as they are. Anything else (hashes, app IDs) is dropped silently.
  const ownScript = (scriptGuid) => {
    const s = scriptGuid ? byGuid.get(scriptGuid) : null;
    return !!s && s.endsWith(".cs") && tracked.has(s);
  };
  const guidTarget = (g, p) => {
    const t = byGuid.get(g);
    return t && t !== p && !folders.has(t) && !BUILTIN_GUIDS.has(g) ? t : null;
  };
  const parsed = new Map();
  const parse = (p) => {
    let c = parsed.get(p);
    if (c === undefined) {
      c = tracked.has(p) && CONTAINER_EXT.test(p) ? parseContainer(path.join(root, p)) : null;
      if (c?.docs) prepare(c);
      parsed.set(p, c);
    }
    return c;
  };
  const containerPaths = sorted(files.filter((f) => CONTAINER_EXT.test(f)));
  for (const p of containerPaths) parse(p);

  const scriptOf = (d) => (d.script ? (byGuid.get(d.script) ?? `unresolved script ${d.script}`) : undefined);
  const compName = (d) => {
    if (d.type !== "MonoBehaviour") return d.type ?? "?";
    const s = d.script ? byGuid.get(d.script) : null;
    return s ? stem(s) : (KNOWN_SCRIPTS[d.script] ?? "MonoBehaviour");
  };
  function prepare(c) {
    c.goTransform = new Map();
    for (const d of c.docs.values()) if (!d.stripped && d.go && (d.type === "Transform" || d.type === "RectTransform")) c.goTransform.set(d.go, d);
    c.memo = new Map();
  }
  // The path inside the container named by guid of the object fileId, relative to that container's root ("" = root),
  // or null when it is not a parsed container or the object is missing.
  // The object fileId of the container named by guid: { d, at } with its path relative to that container's root
  // ("" = root), or null when it is not a parsed container or the object is missing.
  const locate = (guid, fileId, depth = 0) => {
    const p = guid ? byGuid.get(guid) : null;
    const c = p ? parse(p) : null;
    if (!c?.docs || !fileId || depth > 16) return null;
    const d = c.docs.get(fileId);
    if (d) return { d, at: objPath(c, d, true) };
    // An object of a nested prefab has no document unless it is overridden: its fileID in this file is
    // (instance fileID XOR fileID in the nested prefab) & 0x7FFFFFFFFFFFFFFF.
    c.instances ??= [...c.docs.values()].filter((x) => x.inst?.source);
    if (!c.instances.length || !/^-?\d+$/.test(fileId)) return null;
    const id = BigInt(fileId);
    for (const pi of c.instances) {
      const found = locate(pi.inst.source, String((id ^ BigInt(pi.fileId)) & 0x7fffffffffffffffn), depth + 1);
      if (found) return { d: found.d, at: join(objPath(c, pi, true), found.at) };
    }
    return null;
  };
  const inPrefab = (guid, fileId) => locate(guid, fileId)?.at ?? null;
  const instName = (c, inst) => {
    const names = Object.keys(inst.inst.mods)
      .sort((a, b) => a - b)
      .map((k) => inst.inst.mods[k])
      .filter((m) => m.propertyPath?.trim() === "m_Name" && m.value !== undefined);
    if (names.length > 1) {
      const root = names.find((m) => inPrefab(guidOf(m.target ?? ""), fileIdOf(m.target ?? "")) === "");
      if (root) return unquote(root.value);
    }
    if (names.length) return unquote(names[0].value);
    const src = inst.inst.source ? byGuid.get(inst.inst.source) : null;
    return src ? stem(src) : "?";
  };
  function objPath(c, d, rel) {
    const key = `${rel ? 1 : 0}${d.fileId}`;
    const known = c.memo.get(key);
    if (known !== undefined) return known === null ? "?" : known;
    c.memo.set(key, null); // in progress: a cycle gives "?"
    let p;
    const parentPath = (parentId) => {
      const parent = parentId ? c.docs.get(parentId) : null;
      return parent ? objPath(c, parent, rel) : null;
    };
    if (d.inst) {
      const pp = parentPath(d.inst.parent);
      const name = instName(c, d);
      p = pp === null ? (rel ? "" : name) : join(pp, name);
    } else if (d.stripped) {
      const inst = d.prefabInstance ? c.docs.get(d.prefabInstance) : null;
      const at = inst?.inst ? objPath(c, inst, rel) : "?";
      const inner = d.source ? inPrefab(d.source.guid, d.source.fileId) : null;
      p = inner === null ? join(at, "?") : join(at, inner);
    } else if (d.type === "GameObject") {
      const t = c.goTransform.get(d.fileId);
      const pp = t ? parentPath(t.father) : null;
      p = pp === null ? (rel ? "" : (d.name ?? "")) : join(pp, d.name ?? "");
    } else if (d.go) {
      const go = c.docs.get(d.go);
      p = go ? objPath(c, go, rel) : "";
    } else p = rel ? "" : (d.name ?? "");
    c.memo.set(key, p);
    return p;
  }

  // Per container: objects, refs, localRefs (JSON) and internal details for the docs.
  const containers = {};
  const details = new Map();
  for (const p of containerPaths) {
    const c = parsed.get(p);
    const kind = KINDS[p.slice(p.lastIndexOf(".") + 1)];
    if (!c?.docs) {
      containers[p] = { kind, objects: [], refs: [], localRefs: [], unreadable: c?.unreadable ?? "not parsed" };
      details.set(p, { refs: [], particles: false, objects: [], scripts: new Set() });
      continue;
    }
    const refs = [];
    const localRefs = [];
    const byGo = new Map();
    let particles = false;
    // The resolved scripts of every MonoBehaviour document (GameObject components and ScriptableObjects alike).
    const scripts = new Set();
    // A .asset's main object: the ScriptableObject at 11400000, else its first MonoBehaviour (its script: the data set).
    let main = null;
    for (const d of c.docs.values()) {
      if (d.type === "MonoBehaviour" && !d.stripped && d.script && byGuid.has(d.script)) scripts.add(byGuid.get(d.script));
      if (kind === "asset" && d.type === "MonoBehaviour" && !d.stripped && !d.go && (!main || d.fileId === "11400000")) main = d;
      if (d.go && d.type !== "GameObject") {
        if (!byGo.has(d.go)) byGo.set(d.go, []);
        byGo.get(d.go).push(d);
      }
      if (d.type === "ParticleSystem" && !d.stripped) particles = true;
    }
    const objects = [];
    for (const d of c.docs.values()) {
      if (d.inst) {
        const instPath = objPath(c, d, false);
        const src = d.inst.source ? resolve(d.inst.source) : null;
        objects.push({ fileId: d.fileId, path: instPath, prefab: src ?? undefined, components: [] });
        if (src) refs.push({ objectPath: instPath, component: "PrefabInstance", field: "m_SourcePrefab", target: src, holder: "PrefabInstance" });
        for (const k of Object.keys(d.inst.mods).sort((a, b) => a - b)) {
          const m = d.inst.mods[k];
          // A GUID string set by an override (its objectReference is {fileID: 0}).
          if (m.propertyPath && m.value !== undefined && m.value.length <= 40) {
            const v = unquote(m.value);
            const target = v.length === 32 && hex32(v) ? guidTarget(v.toLowerCase(), p) : null;
            const found = target ? locate(guidOf(m.target ?? ""), fileIdOf(m.target ?? "")) : null;
            const src = found?.d;
            if (src?.type === "MonoBehaviour" && ownScript(src.script)) {
              counts.guidStrings++;
              refs.push({ objectPath: join(instPath, found.at), component: compName(src), field: fieldOf(m.propertyPath.trim()), target, by: "guid-string", holder: src.type, script: byGuid.get(src.script) });
            }
          }
          const ref = m.objectReference;
          if (!ref || !m.propertyPath) continue;
          const fid = fileIdOf(ref);
          if (!fid) continue;
          const found = locate(guidOf(m.target ?? ""), fileIdOf(m.target ?? ""));
          const objectPath = found ? join(instPath, found.at) : join(instPath, "?");
          const src = found?.d;
          const component = src ? compName(src) : "?";
          const holder = src?.type ?? "?";
          const script = src?.script ? byGuid.get(src.script) : undefined;
          const field = fieldOf(m.propertyPath.trim());
          const g = guidOf(ref);
          if (g) {
            const target = resolve(g);
            if (target) refs.push({ objectPath, component, field, target, holder, script });
          } else {
            const t = c.docs.get(fid);
            if (t) localRefs.push({ objectPath, component, field, targetObjectPath: objPath(c, t, false), targetComponent: t.type === "GameObject" ? "GameObject" : compName(t) });
          }
        }
        continue;
      }
      if (d.type === "GameObject") {
        const comps = (byGo.get(d.fileId) ?? []).map((x) => ({ fileId: x.fileId, type: x.type ?? "?", ...(x.type === "MonoBehaviour" && scriptOf(x) ? { script: scriptOf(x) } : {}) }));
        if (!d.stripped || comps.length) objects.push({ fileId: d.fileId, path: objPath(c, d, false), components: comps.sort((a, b) => cmp(a.fileId, b.fileId)) });
      }
      const byString = d.guidStrings.length && d.type === "MonoBehaviour" && ownScript(d.script);
      if (!d.refs.length && !byString) continue;
      const objectPath = objPath(c, d, false);
      const component = d.type === "GameObject" ? "GameObject" : compName(d);
      if (byString) {
        for (const r of d.guidStrings) {
          const target = guidTarget(r.guid, p);
          if (!target) continue;
          counts.guidStrings++;
          refs.push({ objectPath, component, field: r.field, target, by: "guid-string", holder: d.type, script: byGuid.get(d.script) });
        }
      }
      for (const r of d.refs) {
        if (r.guid) {
          const target = resolve(r.guid);
          if (target && target !== p) refs.push({ objectPath, component, field: r.field, target, holder: d.type, script: d.script ? byGuid.get(d.script) : undefined });
        } else if (LOCAL_TYPES.has(d.type)) {
          const t = c.docs.get(r.fileId);
          if (t) localRefs.push({ objectPath, component, field: r.field, targetObjectPath: objPath(c, t, false), targetComponent: t.type === "GameObject" ? "GameObject" : compName(t) });
        }
      }
    }
    const byRef = (a, b) => cmp(a.objectPath, b.objectPath) || cmp(a.component, b.component) || cmp(a.field, b.field) || cmp(a.target ?? a.targetObjectPath, b.target ?? b.targetObjectPath);
    refs.sort(byRef);
    localRefs.sort((a, b) => byRef(a, b) || cmp(a.targetComponent, b.targetComponent));
    objects.sort((a, b) => cmp(a.path, b.path) || cmp(a.fileId, b.fileId));
    containers[p] = { kind, objects, refs: refs.map(({ holder, script, ...r }) => r), localRefs };
    const mainScript = main?.script ? byGuid.get(main.script) : undefined;
    details.set(p, { refs, particles, objects, scripts, ...(mainScript?.endsWith(".cs") && tracked.has(mainScript) ? { mainScript } : {}) });
  }

  // Sprite atlases: texture -> atlas (m_PackedSprites, packables textures and folders).
  const atlasOf = new Map();
  const atlasFolders = [];
  for (const p of containerPaths) {
    if (!p.endsWith(".spriteatlas")) continue;
    for (const r of details.get(p).refs) {
      if (folders.has(r.target)) atlasFolders.push([`${r.target}/`, p]);
      else if (assetType(r.target) === "texture" && !atlasOf.has(r.target)) atlasOf.set(r.target, p);
    }
  }
  atlasFolders.sort((a, b) => cmp(a[0], b[0]) || cmp(a[1], b[1]));
  const atlasFor = (t) => atlasOf.get(t) ?? atlasFolders.find(([prefix]) => t.startsWith(prefix))?.[1] ?? null;

  // Scenes: closure over parsed containers, assets per type.
  const isContainer = (t) => details.has(t);
  const scenePaths = chooseScenes(root, cfg, files, byGuid);
  const addr = addressableGroups(root, files, byGuid);
  const lbn = loadedByName(root, files, addr);
  const metaB = metaBundles(byGuid, folders, bundleOf);
  const scenes = {};
  const sceneDetails = {};
  for (const s of scenePaths) {
    const seen = new Set([s]);
    const queue = [s];
    while (queue.length) {
      const cur = queue.pop();
      for (const r of details.get(cur)?.refs ?? []) {
        if (!seen.has(r.target) && isContainer(r.target) && !r.target.endsWith(".unity")) {
          seen.add(r.target);
          queue.push(r.target);
        }
      }
    }
    const reach = sorted([...seen].filter((x) => x !== s));
    const assets = {};
    const add = (type, p) => (assets[type] ??= new Set()).add(p);
    const scripts = new Set();
    for (const cp of [s, ...reach]) {
      const det = details.get(cp);
      for (const r of det.refs) {
        const type = assetType(r.target, folders);
        if (type === "folder") continue;
        add(type, r.target);
        if (type === "audio" && (r.holder === "AudioSource" || r.holder === "MonoBehaviour")) add("sfx", r.target);
      }
      if (det.particles && cp !== s) add("vfx", cp);
      for (const sc of det.scripts) scripts.add(sc);
    }
    scenes[s] = { reaches: reach, assets: Object.fromEntries(ASSET_TYPES.filter((t) => assets[t]).map((t) => [t, sorted(assets[t])])) };
    sceneDetails[s] = { scripts };
  }

  // Unreferenced prefabs, models, audio and ScriptableObjects (candidates).
  const referenced = new Set();
  for (const det of details.values()) for (const r of det.refs) referenced.add(r.target);
  const loadedTargets = new Set(lbn.entries.map((e) => e.target).filter(Boolean));
  const excluded = matcher(unitExcludes(root, cfg));
  const addressableDirs = [...lbn.addressable].filter((p) => folders.has(p)).map((p) => `${p}/`);
  const loadedDirs = [...loadedTargets].map((t) => `${t}/`);
  const unreferenced = [];
  for (const p of sorted(byGuid.values())) {
    const type = assetType(p, folders);
    if (!["prefab", "model", "audio", "scriptable"].includes(type) || referenced.has(p)) continue;
    if (/(^|\/)Resources\//.test(p) || lbn.addressable.has(p) || loadedTargets.has(p) || excluded(p)) continue;
    if (addressableDirs.some((d) => p.startsWith(d)) || loadedDirs.some((d) => p.startsWith(d))) continue;
    unreferenced.push({ path: p, type: type === "prefab" && details.get(p)?.particles ? "vfx" : type });
  }

  let refCount = 0;
  for (const c of Object.values(containers)) refCount += c.refs.length + c.localRefs.length;
  // bundles and addressables: optional keys (only when the project has any).
  const data = {
    version: 1,
    guids: { builtin: counts.builtin, unresolved: counts.unresolved },
    containers,
    scenes,
    loadedByName: lbn.entries,
    ...(Object.keys(metaB.bundles).length ? { bundles: metaB.bundles } : {}),
    ...(Object.keys(addr.groups).length ? { addressables: addr.groups } : {}),
  };
  const out = jsonPath ?? path.join(root, GRAPH_DIR, "assets.json");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const json = JSON.stringify(data);
  fs.writeFileSync(out, json + "\n");
  const stats = {
    scenes: scenePaths.length,
    containers: containerPaths.length,
    parsed: containerPaths.filter((p) => parsed.get(p)?.docs).length,
    references: refCount,
    builtin: counts.builtin,
    unresolved: counts.unresolved,
    guidStrings: counts.guidStrings,
    unreadable: containerPaths.filter((p) => containers[p].unreadable).length,
    jsonBytes: Buffer.byteLength(json) + 1,
    ms: Date.now() - t0,
  };
  const map = { ...data, unreferenced, stats };
  Object.defineProperty(map, "internal", { value: { details, folders, atlasFor, sceneDetails, excluded, bundleVia: metaB.via, resources: lbn.resources }, enumerable: false });
  return map;
}

// ---------- docs ----------

const header = (title, sha) => `${GENERATED_HEADER}\n<!-- source: ${sha} -->\n\n# ${title}\n`;

/** Scene path -> doc slug ("Assets/" and ".unity" dropped, "/" -> "-"; collisions get -2, -3, … in path order). */
export function sceneSlugs(scenes) {
  const bySlug = new Map();
  for (const s of sorted(scenes)) {
    const slug = s.replace(/^Assets\//, "").replace(/\.unity$/, "").replace(/\//g, "-");
    if (!bySlug.has(slug)) bySlug.set(slug, []);
    bySlug.get(slug).push(s);
  }
  const out = new Map();
  for (const [slug, list] of bySlug) list.forEach((s, i) => out.set(s, i ? `${slug}-${i + 1}` : slug));
  return out;
}

/**
 * Joins sections under a head, shrinking the largest sections ("- … N more") until the text fits in max lines. A section
 * with `fixed: true` is never shrunk.
 */
function capped(head, sections, max) {
  const keep = sections.map((s) => Math.max(1, s.lines.length));
  const size = () => head.length + keep.reduce((n, k) => n + k + 3, 0) + 1;
  for (let over = size() - max; over > 0; over = size() - max) {
    let big = -1;
    for (let i = 0; i < keep.length; i++) if (!sections[i].fixed && (big < 0 || keep[i] > keep[big])) big = i;
    if (big < 0 || keep[big] <= 1) break;
    const second = Math.max(1, ...keep.filter((_, i) => i !== big && !sections[i].fixed));
    keep[big] = Math.max(1, keep[big] - Math.min(over, Math.max(1, keep[big] - second)));
  }
  const out = [...head];
  sections.forEach((s, i) => {
    out.push("", `## ${s.title}`, "");
    if (!s.lines.length) out.push(s.empty ?? "None.");
    else if (s.lines.length <= keep[i]) out.push(...s.lines);
    else {
      const shown = s.lines.slice(0, keep[i] - 1);
      out.push(...shown, `- … ${s.lines.length - shown.length} more`);
    }
  });
  return out.join("\n") + "\n";
}

const listed = (items, n = 3) => (items.length > n ? `${items.slice(0, n).join(", ")} +${items.length - n} more` : items.join(", "));

/** Groups of textures: by atlas when packed, else by folder; "- group: a, b, … +N more". */
function textureGroups(textures, atlasFor) {
  const groups = new Map();
  for (const t of textures) {
    const atlas = atlasFor(t);
    const key = atlas ? `atlas ${code(atlas)}` : `${code(`${dirOf(t)}/`)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  return sorted(groups.keys()).map((k) => {
    const names = groups.get(k).map(base).sort(cmp);
    return { key: k, items: groups.get(k), line: `- ${k} (${names.length}): ${listed(names, GROUP_NAMES)}` };
  });
}

/** "<field>", with " (by GUID string)" for a GUID-string reference. */
const fieldText = (r) => (r.by === "guid-string" ? `${r.field} (by GUID string)` : r.field);

/** The where-used text of a reference seen from a scene: object path in the scene, or "<container> › <object path>". */
const whereOf = (scene, cp, r) => `${cp === scene ? code(r.objectPath || "(root)") : `${base(cp)} › ${code(r.objectPath || "(root)")}`} ${r.component}.${fieldText(r)}`;

/** " — used as …" for role entries ("" when there is nothing to add). */
const roleSuffix = (entries) => {
  const t = entries?.length ? roleText(entries) : "";
  return t ? ` — ${t}` : "";
};

/** The head line about the role trace: unavailable or timed out (none when it ran fully or is off). */
export function roleNote(roles) {
  if (!roles) return null;
  if (!roles.available) return `Roles: ${roles.reason ?? TRACE_UNAVAILABLE}.`;
  if (roles.failed) return `Roles: role trace failed: ${roles.failed}; ${roles.untraced} reference(s) untraced.`;
  if (roles.timedOut) return `Roles: trace timed out; ${roles.untraced} reference(s) untraced.`;
  return null;
}

/** Sub-lines "  - `a.png`: used as …" for the textures of a group that have code roles. */
function textureRoleLines(items, rolesFor) {
  const out = [];
  for (const t of [...items].sort(cmp)) {
    const s = roleSuffix(rolesFor(t));
    if (s) out.push(`  - ${code(base(t))}${s}`);
  }
  return out;
}

/** The Markdown of one scene (roles: the result of traceRoles, optional). */
export function renderSceneDoc(map, scene, sha, roles = null) {
  const { details, folders, atlasFor, sceneDetails, excluded } = map.internal;
  const s = map.scenes[scene];
  const cont = map.containers[scene];
  const all = [scene, ...s.reaches];
  const head = header(`Scene ${stem(scene)}`, sha).split("\n");
  head.pop();
  head.push(
    "",
    `Source: ${code(scene)}. Extracted from the text YAML of the scene and the ${s.reaches.length} prefab(s), ScriptableObject(s), material(s), controller(s) and atlas(es) it reaches, plus the \`.meta\` GUIDs. See [INDEX](INDEX.md).`,
  );
  if (cont.unreadable) head.push("", `The scene file is unreadable: ${cont.unreadable}.`);
  const note = roleNote(roles);
  if (note) head.push("", note);
  // Role entries of an asset made from this scene, the containers it reaches or the scripts it uses (loaded by name).
  const froms = new Set([...all, ...sceneDetails[scene].scripts]);
  const rolesFor = (a) => (roles?.available ? rolesOf(roles, a, froms) : []);
  const refRole = (cp, r) => (roles?.available ? roleSuffix(rolesOf(roles, r.target).filter((e) => e.from === cp && e.objectPath === r.objectPath && e.field === r.field)) : "");
  // Objects: top 2 levels plus every Camera, Canvas, Light and EventSystem.
  const SPECIAL = new Set(["Camera", "Canvas", "Light", "EventSystem"]);
  const det = details.get(scene);
  const objectLines = [];
  for (const o of det.objects) {
    const depth = o.path.split("/").length;
    const types = o.components.map((c) => (c.type === "MonoBehaviour" ? (c.script?.startsWith("unresolved") ? (KNOWN_SCRIPTS[c.script.slice(-32)] ?? "MonoBehaviour") : stem(c.script ?? "MonoBehaviour")) : c.type));
    const special = types.some((t) => SPECIAL.has(t)) || base(o.path) === "EventSystem";
    if (depth > 2 && !special) continue;
    const shown = types.filter((t) => t !== "Transform" && t !== "RectTransform" && t !== "CanvasRenderer");
    objectLines.push(`- ${code(o.path)}${o.prefab ? ` (prefab ${code(o.prefab)})` : ""}${shown.length ? `: ${shown.join(", ")}` : ""}`);
  }
  // Scripts with asset fields: fields of the project's own scripts (tracked, not in excluded folders) in the scene and the
  // prefabs it reaches; package and vendor components (Image, TextMeshPro, …) show up in the asset sections instead.
  const scriptLines = [];
  for (const cp of all) {
    if (map.containers[cp].kind !== "scene" && map.containers[cp].kind !== "prefab") continue;
    for (const r of details.get(cp).refs) if (r.holder === "MonoBehaviour" && r.script && !excluded(r.script) && assetType(r.target, folders) !== "folder") scriptLines.push(`- ${whereOf(scene, cp, r)} → ${code(r.target)}${refRole(cp, r)}`);
  }
  // Uses per asset: asset -> [where].
  const uses = new Map();
  for (const cp of all) {
    for (const r of details.get(cp).refs) {
      if (!uses.has(r.target)) uses.set(r.target, []);
      uses.get(r.target).push({ cp, r });
    }
  }
  const usedLines = (type) =>
    (s.assets[type] ?? []).map((a) => {
      const u = (uses.get(a) ?? []).map(({ cp, r }) => whereOf(scene, cp, r));
      return `- ${code(a)}${u.length ? `: ${listed(u)}` : ""}${roleSuffix(rolesFor(a))}`;
    });
  const audioLines = (s.assets.audio ?? []).map((a) => {
    const u = (uses.get(a) ?? []).map(({ cp, r }) => whereOf(scene, cp, r));
    return `- ${code(a)}${(s.assets.sfx ?? []).includes(a) ? " (SFX)" : ""}: ${listed(u, 5)}${roleSuffix(rolesFor(a))}`;
  });
  // VFX: objects with a ParticleSystemRenderer -> materials -> textures.
  const vfxLines = [];
  for (const cp of all) {
    const d = details.get(cp);
    if (!d.particles) continue;
    const byObj = new Map();
    for (const r of d.refs) if (r.holder === "ParticleSystemRenderer" && assetType(r.target) === "material") (byObj.get(r.objectPath) ?? byObj.set(r.objectPath, new Set()).get(r.objectPath)).add(r.target);
    const vfxRole = cp === scene ? "" : roleSuffix(rolesFor(cp));
    if (!byObj.size) vfxLines.push(`- ${cp === scene ? "scene" : code(cp)}: ParticleSystem, no particle material${vfxRole}`);
    for (const o of sorted(byObj.keys())) {
      const mats = sorted(byObj.get(o));
      const tex = sorted(new Set(mats.flatMap((m) => (details.get(m)?.refs ?? []).filter((r) => assetType(r.target) === "texture").map((r) => r.target))));
      vfxLines.push(`- ${cp === scene ? code(o) : `${base(cp)} › ${code(o)}`} → ${mats.map(code).join(", ")}${tex.length ? `; textures ${listed(tex.map(code), 5)}` : ""}${vfxRole}`);
    }
  }
  const refsOf = (cp) => {
    const byType = new Map();
    for (const r of details.get(cp)?.refs ?? []) {
      const t = assetType(r.target, folders);
      if (t === "folder") continue;
      if (!byType.has(t)) byType.set(t, new Set());
      byType.get(t).add(r.target);
    }
    return ASSET_TYPES.filter((t) => byType.has(t)).map((t) => `${t} ${listed(sorted(byType.get(t)).map((x) => code(base(x))), 4)}`);
  };
  const withRefs = (type) =>
    (s.assets[type] ?? []).map((a) => {
      const r = refsOf(a);
      return `- ${code(a)}${r.length ? `: ${r.join("; ")}` : ""}`;
    });
  const loaded = map.loadedByName.filter((e) => sceneDetails[scene].scripts.has(e.file)).map((e) => `- ${code(`${e.file}:${e.line}`)} ${code(JSON.stringify(e.literal))} → ${e.target ? code(e.target) : "no match"}`);
  const sections = [
    { title: "Objects", lines: objectLines },
    { title: "Scripts with asset fields", lines: scriptLines },
    { title: "Prefabs", lines: usedLines("prefab") },
    { title: "Models", lines: usedLines("model") },
    { title: "Sprites and textures", lines: textureGroups(s.assets.texture ?? [], atlasFor).flatMap((g) => [g.line, ...textureRoleLines(g.items, rolesFor)]) },
    { title: "Audio (SFX and music)", lines: audioLines },
    { title: "VFX", lines: vfxLines },
    { title: "Materials", lines: withRefs("material") },
    { title: "Animations", lines: withRefs("animation") },
    { title: "ScriptableObjects", lines: withRefs("scriptable") },
    { title: "Loaded by name", lines: loaded, empty: "None found in the scripts this scene uses." },
  ];
  return capped(head, sections, SCENE_MAX_LINES);
}

const LOST_MAX = 100;
const BY_STRING_MIN_ASSETS = 4;
const num = (n) => n.toLocaleString("en-US");

/**
 * The INDEX "Content linked by GUID string" section: per (ScriptableObject script, field without indexes) whose GUID-string
 * references to prefabs sit in more than 3 assets, the counts and the sprites/textures and materials the prefabs reach,
 * with a link to the script's data page (dataPageOf: script -> page name) when there is one.
 */
function byStringLines(map, dataPageOf = new Map()) {
  const { details, folders } = map.internal;
  const groups = new Map();
  for (const [cp, det] of details) {
    if (map.containers[cp].kind !== "asset") continue;
    for (const r of det.refs) {
      if (r.by !== "guid-string" || r.holder !== "MonoBehaviour" || !r.script || assetType(r.target, folders) !== "prefab") continue;
      const key = `${stem(r.script)}.${r.field.replace(/\[\d+\]/g, "")}`;
      if (!groups.has(key)) groups.set(key, { assets: new Set(), prefabs: new Set(), scripts: new Set() });
      const gr = groups.get(key);
      gr.assets.add(cp);
      gr.prefabs.add(r.target);
      gr.scripts.add(r.script);
    }
  }
  const lines = [];
  for (const key of sorted(groups.keys())) {
    const gr = groups.get(key);
    if (gr.assets.size < BY_STRING_MIN_ASSETS) continue;
    const seen = new Set(gr.prefabs);
    const queue = [...gr.prefabs];
    const textures = new Set();
    const materials = new Set();
    while (queue.length) {
      for (const r of details.get(queue.pop())?.refs ?? []) {
        const t = assetType(r.target, folders);
        if (t === "texture") textures.add(r.target);
        else if (t === "material") materials.add(r.target);
        if (!seen.has(r.target) && details.has(r.target) && !r.target.endsWith(".unity")) {
          seen.add(r.target);
          queue.push(r.target);
        }
      }
    }
    const pages = sorted(new Set([...gr.scripts].map((s) => dataPageOf.get(s)).filter(Boolean)));
    const link = pages.length ? `; every asset: ${pages.map((p) => `[${p}](content/${p})`).join(", ")}` : "";
    lines.push(`- ${code(key)}: ${num(gr.assets.size)} assets → ${num(gr.prefabs.size)} prefabs (${num(textures.size)} sprites/textures, ${num(materials.size)} materials reached)${link}`);
  }
  return lines;
}

/**
 * The reverse references of the map, built once per docs write: { scenesOf: Map<asset, Set<scene>> (from the scenes'
 * asset lists), usersOf: Map<target, Set<container>>, refsTo: Map<target, [{ cp, r }]> (not from the target itself) }.
 */
export function reverseRefs(map) {
  const { details } = map.internal;
  const scenesOf = new Map();
  for (const [s, v] of Object.entries(map.scenes)) for (const list of Object.values(v.assets)) for (const a of list) (scenesOf.get(a) ?? scenesOf.set(a, new Set()).get(a)).add(s);
  const usersOf = new Map();
  const refsTo = new Map();
  for (const [cp, d] of details) {
    for (const r of d.refs) {
      if (r.target === cp) continue;
      (usersOf.get(r.target) ?? usersOf.set(r.target, new Set()).get(r.target)).add(cp);
      (refsTo.get(r.target) ?? refsTo.set(r.target, []).get(r.target)).push({ cp, r });
    }
  }
  return { scenesOf, usersOf, refsTo };
}

// ---------- content pages (docs/assets/content/) ----------

export const CONTENT_DIR = "content";
const CONTENT_PAGE_LINES = 500;
const DATA_SET_MIN = 4;
const ITEM_LIST = 3;
const TRACE_UNFINISHED = "bundle loads not listed: the code trace did not finish";

/** "a; b; c; … N more" (at most n items). */
const moreList = (items, n = ITEM_LIST) => (items.length > n ? `${items.slice(0, n).join("; ")}; … ${num(items.length - n)} more` : items.join("; "));

/** Data page slugs: script path -> "data-<stem, lower case>" (collisions get -2, -3, … in path order). */
function dataSlugs(scripts) {
  const bySlug = new Map();
  for (const s of sorted(scripts)) {
    const slug = `data-${stem(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "script"}`;
    if (!bySlug.has(slug)) bySlug.set(slug, []);
    bySlug.get(slug).push(s);
  }
  const out = new Map();
  for (const [slug, list] of bySlug) list.forEach((s, i) => out.set(s, i ? `${slug}-${i + 1}` : slug));
  return out;
}

/**
 * One content set as one or more pages of at most max lines: <slug>.md, then <slug>-2.md, -3.md, … (each part links to
 * the next). sections: [{ title, items: [[line, ...sub-lines]] }]; an item is never split. Returns [[name, text]].
 */
function pagedSet(slug, title, sha, intro, sections, max) {
  const nameOf = (i) => (i ? `${slug}-${i + 1}.md` : `${slug}.md`);
  const start = (i) => {
    const h = header(i ? `${title} (part ${i + 1})` : title, sha).split("\n");
    h.pop();
    return [...h, "", ...intro];
  };
  const parts = [];
  let cur = start(0);
  let headLen = cur.length;
  for (const s of sections) {
    const items = s.items.length ? s.items : [[s.empty ?? "None."]];
    let headed = false;
    let started = false;
    for (const it of items) {
      // 2 lines stay free for the "Continued in" link.
      if (cur.length > headLen && cur.length + (headed ? 0 : 3) + it.length + 2 > max) {
        parts.push(cur);
        cur = start(parts.length);
        headLen = cur.length;
        headed = false;
      }
      if (!headed) {
        cur.push("", `## ${s.title}${started ? " (continued)" : ""}`, "");
        headed = true;
        started = true;
      }
      cur.push(...it);
    }
  }
  parts.push(cur);
  return parts.map((lines, i) => [nameOf(i), [...lines, ...(i < parts.length - 1 ? ["", `Continued in [${nameOf(i + 1)}](${nameOf(i + 1)}).`] : [])].join("\n") + "\n"]);
}

/**
 * The content inventory pages (docs/assets/content/): bundles.md (asset bundles named in .meta files, and the fields
 * whose GUID strings the code passes to an asset-bundle load), addressables.md, resources.md and data-<script>.md (every
 * ScriptableObject script with at least 4 assets). Sets are never truncated: a page past pageLines continues in numbered
 * parts. Returns { pages: Map<name, text>, index: [INDEX lines], dataPageOf: Map<script, first page name> }.
 */
export function renderContentPages(map, sha, roles = null, refs = reverseRefs(map), { pageLines = CONTENT_PAGE_LINES } = {}) {
  const { details, folders, excluded, bundleVia, resources } = map.internal;
  const { scenesOf, refsTo } = refs;
  const slugs = sceneSlugs(Object.keys(map.scenes));
  const sceneLink = (s) => `[${stem(s)}](../${slugs.get(s)}.md)`;
  const pages = new Map();
  const index = [];
  const dataPageOf = new Map();
  const typeOf = (p) => (details.get(p)?.particles && p.endsWith(".prefab") ? "vfx" : assetType(p, folders));
  // Reach counts per target, cached across the pages: the sprites/textures, materials and prefabs it reaches.
  const reachCache = new Map();
  const reachOf = (p) => {
    let c = reachCache.get(p);
    if (c) return c;
    const seen = new Set([p]);
    const queue = [p];
    const textures = new Set();
    const materials = new Set();
    const prefabs = new Set();
    while (queue.length) {
      for (const r of details.get(queue.pop())?.refs ?? []) {
        if (r.target === p) continue;
        const t = assetType(r.target, folders);
        if (t === "texture") textures.add(r.target);
        else if (t === "material") materials.add(r.target);
        else if (t === "prefab") prefabs.add(r.target);
        if (!seen.has(r.target) && details.has(r.target) && !r.target.endsWith(".unity")) {
          seen.add(r.target);
          queue.push(r.target);
        }
      }
    }
    c = `${num(textures.size)} sprites/textures, ${num(materials.size)} materials, ${num(prefabs.size)} prefabs`;
    reachCache.set(p, c);
    return c;
  };
  const traced = !!roles?.available && !roles.timedOut && !roles.failed;
  const rolesFor = (a) => (roles?.available ? rolesOf(roles, a) : []);
  // Resources and Addressables calls are kept apart: a Resources file can share its key with an Addressables address.
  const loadsBy = (keep) => {
    const m = new Map();
    for (const e of map.loadedByName) if (e.target && keep(e.kind)) (m.get(e.target) ?? m.set(e.target, []).get(e.target)).push(e);
    return m;
  };
  const resLoadsTo = loadsBy((k) => k !== "addressables");
  const addrLoadsTo = loadsBy((k) => k !== "resources");
  const at = (e) => code(`${e.file}:${e.line}`);
  const add = (slug, title, intro, sections, count) => {
    const parts = pagedSet(slug, title, sha, intro, sections, pageLines);
    for (const [name, text] of parts) pages.set(name, text);
    index.push(`- [${slug}.md](${CONTENT_DIR}/${slug}.md): ${count}${parts.length > 1 ? ` (${parts.length} parts)` : ""}`);
    return `${slug}.md`;
  };

  // bundles.md
  const bundles = map.bundles ?? {};
  const bundleSections = Object.keys(bundles).map((name) => ({
    title: `Bundle ${code(name)}`,
    items: bundles[name].map((p) => [`- ${code(p)} (${typeOf(p)})${bundleVia.has(p) ? ` (via folder ${code(bundleVia.get(p))})` : ""}`]),
  }));
  const loadGroups = new Map();
  if (traced) {
    for (const [cp, det] of details) {
      for (const r of det.refs) {
        if (r.by !== "guid-string" || !r.script) continue;
        const loaded = (roles.assets[r.target] ?? []).some((e) => e.from === cp && e.objectPath === r.objectPath && e.field === r.field && String(e.sink ?? "").split(",").includes("bundle load"));
        if (!loaded) continue;
        const key = `${stem(r.script)}.${r.field.replace(/\[\d+\]/g, "")}`;
        (loadGroups.get(key) ?? loadGroups.set(key, []).get(key)).push([cp, r.target]);
      }
    }
  }
  const loadSections = sorted(loadGroups.keys()).map((key) => {
    const pairs = loadGroups.get(key).sort((a, b) => cmp(a[0], b[0]) || cmp(a[1], b[1]));
    return { title: `Bundle loads by ${code(key)}`, items: pairs.map(([h, t]) => [`- ${code(h)} → ${code(t)} (${reachOf(t)})`]) };
  });
  if (bundleSections.length || loadSections.length) {
    const metaAssets = Object.values(bundles).reduce((n, l) => n + l.length, 0);
    const loadAssets = new Set([...loadGroups.values()].flatMap((l) => l.map(([h]) => h))).size;
    const intro = [
      `Asset bundles: the assets whose \`.meta\` (or a parent folder's) sets an \`assetBundleName\`, and the fields whose GUID strings the code passes to an asset-bundle load (\`LoadAsset*\`, found by the role trace). Bundles assigned by a build script show up only by how they are loaded.`,
      ...(traced ? [] : ["", `${TRACE_UNFINISHED[0].toUpperCase()}${TRACE_UNFINISHED.slice(1)}.`]),
    ];
    const counts = [
      ...(bundleSections.length ? [`${num(bundleSections.length)} bundle(s), ${num(metaAssets)} assets`] : []),
      ...(loadSections.length ? [`${num(loadSections.length)} bundle-load field(s), ${num(loadAssets)} assets`] : []),
    ];
    add("bundles", "Asset bundles", intro, [...bundleSections, ...loadSections], counts.join("; "));
  }

  // addressables.md
  const groups = map.addressables ?? {};
  if (Object.keys(groups).length) {
    let n = 0;
    const sections = Object.keys(groups).map((g) => ({
      title: `Group ${code(g)}`,
      items: groups[g].map((e) => {
        n++;
        const loads = (addrLoadsTo.get(e.path) ?? []).filter((x) => x.literal === e.address);
        const labels = e.labels.length ? `; labels ${e.labels.map(code).join(", ")}` : "";
        return [`- ${code(e.address)} → ${code(e.path)} (${typeOf(e.path)})${labels}${loads.length ? ` · loaded by ${listed(loads.map(at), 3)}` : ""}`];
      }),
    }));
    const intro = ["Addressables: every entry of the group assets under `AddressableAssetsData/AssetGroups/` (`m_GUID`, `m_Address`, `m_SerializedLabels`), with the `Addressables.Load*`/`InstantiateAsync` calls that name its address. A folder entry is listed as the folder (its contents are not expanded)."];
    add("addressables", "Addressables", intro, sections, `${num(sections.length)} group(s), ${num(n)} entries`);
  }

  // resources.md
  if (resources.length) {
    const items = resources.map(({ path: p, key }) => {
      const loads = [...(resLoadsTo.get(p) ?? [])].map((e) => at(e));
      for (let d = p.lastIndexOf("/"); d > 0; d = p.lastIndexOf("/", d - 1)) for (const e of resLoadsTo.get(p.slice(0, d)) ?? []) loads.push(`${at(e)} (LoadAll)`);
      return [`- ${code(p)} (${typeOf(p)}): key ${code(key)} · ${loads.length ? `loaded by ${listed(sorted(new Set(loads)), 3)}` : "no load by this name found"}`];
    });
    const intro = ["Resources: every tracked file under a `Resources/` folder, with its load key (the path after the last `Resources/`, without the extension) and the `Resources.Load*` calls with that key or a folder of it (`LoadAll`)."];
    add("resources", "Resources", intro, [{ title: "Files", items }], `${num(items.length)} files`);
  }

  // data-<script>.md: ScriptableObject scripts with at least DATA_SET_MIN assets (excluded folders only when a scene reaches them).
  const sets = new Map();
  for (const [cp, det] of details) {
    if (!det.mainScript || map.containers[cp].kind !== "asset") continue;
    if (excluded(cp) && !scenesOf.has(cp)) continue;
    (sets.get(det.mainScript) ?? sets.set(det.mainScript, []).get(det.mainScript)).push(cp);
  }
  const dataScripts = sorted([...sets.keys()].filter((s) => sets.get(s).length >= DATA_SET_MIN));
  const dslugs = dataSlugs(dataScripts);
  for (const script of dataScripts) {
    const assets = sorted(sets.get(script));
    const items = assets.map((a) => {
      const links = details.get(a).refs.filter((r) => assetType(r.target, folders) !== "folder").map((r) => `${code(r.field)}${r.by === "guid-string" ? " (by GUID string)" : ""} → ${code(r.target)}${assetType(r.target, folders) === "prefab" ? ` (${reachOf(r.target)})` : ""}`);
      const users = (refsTo.get(a) ?? []).map(({ cp, r }) => `${code(cp)} ${r.objectPath && r.objectPath !== stem(cp) ? `› ${code(r.objectPath)} ` : ""}${r.component}.${fieldText(r)}`);
      const sc = sorted(scenesOf.get(a) ?? []);
      const sub = [];
      if (links.length) sub.push(`  - links to: ${moreList(links)}`);
      if (users.length) sub.push(`  - used by: ${moreList(sorted(new Set(users)))}`);
      if (sc.length) sub.push(`  - scenes: ${moreList(sc.map(sceneLink))}`);
      if (!users.length && !sc.length) sub.push("  - not referenced by any scene or asset");
      return [`- ${code(a)}${roleSuffix(rolesFor(a))}`, ...sub];
    });
    const name = stem(script);
    const intro = [`${num(assets.length)} \`${name}\` assets: every tracked \`.asset\` whose main object is a ScriptableObject of \`${script}\` (from its \`m_Script\` GUID). Per asset: what it links to, where it is used and its role from the code trace.`];
    dataPageOf.set(script, add(dslugs.get(script), `Data set ${name}`, intro, [{ title: "Assets", items }], `${num(assets.length)} ${name} assets`));
  }
  return { pages, index, dataPageOf };
}

/**
 * The INDEX "Roles" section: counts per status, a timed-out line, and the `lost at` lines (grouped, the most frequent
 * first, at most 100) as the work list for agents.
 */
function rolesSummary(roles) {
  if (!roles.available) return [`- ${roles.reason ?? TRACE_UNAVAILABLE}`];
  const c = roles.counts;
  const lines = [`- ${c.placed} placed, ${c.traced} traced, ${c["traced, candidates"]} traced with candidates, ${c.lost} lost, ${c["no code use"]} no code use. Machine-readable: \`graphify-out/asset-roles.json\`.`];
  if (roles.failed) lines.push(`- role trace failed: ${roles.failed}; ${roles.untraced} reference(s) untraced`);
  if (roles.timedOut) lines.push(`- trace timed out: ${roles.untraced} reference(s) untraced`);
  const groups = new Map();
  for (const e of roles.lost) {
    if (!groups.has(e.status)) groups.set(e.status, []);
    groups.get(e.status).push(e);
  }
  const list = [...groups].sort((a, b) => b[1].length - a[1].length || cmp(a[0], b[0]));
  if (list.length) lines.push("- Lost (check the code from the given line; the most frequent first):");
  for (const [status, items] of list.slice(0, LOST_MAX)) {
    const e = items[0];
    lines.push(`  - ${status}: ${items.length} reference(s), e.g. ${code(e.asset)} from ${base(e.from)}${e.objectPath ? ` › ${code(e.objectPath)}` : ""} ${e.field}`);
  }
  if (list.length > LOST_MAX) lines.push(`  - … ${list.length - LOST_MAX} more lost lines in \`graphify-out/asset-roles.json\``);
  return lines;
}

/**
 * The Markdown of docs/assets/INDEX.md (roles: the result of traceRoles, optional; refs: reverseRefs(map); content: the
 * renderContentPages result, or null when the content pages are off).
 */
export function renderAssetsIndex(map, sha, roles = null, refs = reverseRefs(map), content = null) {
  const { details, folders, atlasFor, excluded } = map.internal;
  const slugs = sceneSlugs(Object.keys(map.scenes));
  const sceneLink = (s) => `[${stem(s)}](${slugs.get(s)}.md)`;
  const st = map.stats;
  const head = header("Assets map", sha).split("\n");
  head.pop();
  head.push(
    "",
    `Scenes and the assets they use, extracted from text YAML and \`.meta\` GUIDs: ${st.scenes} scene(s), ${st.parsed} of ${st.containers} container(s) parsed, ${st.references} reference(s) (${st.guidStrings ?? 0} by GUID string), ${st.unresolved} unresolved and ${st.builtin} built-in GUID reference(s), ${st.unreadable} unreadable. Machine-readable: \`graphify-out/assets.json\`.`,
    "",
  );
  const COLS = ["prefab", "model", "texture", "audio", "vfx", "material", "animation", "scriptable"];
  head.push(`| Scene | Objects | ${COLS.join(" | ")} |`, `|---|---|${COLS.map(() => "---").join("|")}|`);
  for (const s of sorted(Object.keys(map.scenes))) head.push(`| ${sceneLink(s)} | ${details.get(s).objects.length} | ${COLS.map((t) => map.scenes[s].assets[t]?.length ?? 0).join(" | ")} |`);
  if (!Object.keys(map.scenes).length) head.push("| (no scenes) | | | | | | | | |");
  const rolesFor = (a) => (roles?.available ? rolesOf(roles, a) : []);
  const { scenesOf, usersOf } = refs;
  // Assets used by a scene first; assets in excluded (vendor) folders only when a scene uses them.
  const reverse = (pred) =>
    sorted([...usersOf.keys()].filter((a) => pred(a) && (scenesOf.has(a) || !excluded(a))))
      .sort((a, b) => Number(scenesOf.has(b)) - Number(scenesOf.has(a)))
      .map((a) => {
      const sc = sorted(scenesOf.get(a) ?? []);
      const users = sorted(usersOf.get(a)).filter((u) => !u.endsWith(".unity"));
      const parts = [];
      if (sc.length) parts.push(`scenes ${listed(sc.map(sceneLink), 5)}`);
      if (users.length) parts.push(`used by ${listed(users.map((u) => code(base(u))), 3)}`);
      return `- ${code(a)}${parts.length ? `: ${parts.join("; ")}` : ""}${roleSuffix(rolesFor(a))}`;
    });
  const isVfx = (a) => !!details.get(a)?.particles;
  const textures = textureGroups(
    [...usersOf.keys()].filter((a) => assetType(a, folders) === "texture"),
    atlasFor,
  ).map((g) => {
    const sc = sorted(new Set(g.items.flatMap((t) => [...(scenesOf.get(t) ?? [])])));
    return [`${g.line}${sc.length ? ` · scenes ${listed(sc.map(sceneLink), 5)}` : ""}`, ...textureRoleLines(g.items, rolesFor)];
  }).flat();
  const sfx = new Set(Object.values(map.scenes).flatMap((v) => v.assets.sfx ?? []));
  const sfxLines = sorted(sfx).map((a) => {
    const holders = new Set();
    for (const [, d] of details) for (const r of d.refs) if (r.target === a && (r.holder === "AudioSource" || r.holder === "MonoBehaviour")) holders.add(`${r.component}.${fieldText(r)}`);
    return `- ${code(a)}: ${listed(sorted(holders).map(code), 4)}${roleSuffix(rolesFor(a))}`;
  });
  const vfxLines = sorted([...details.keys()].filter(isVfx)).map((p) => {
    const mats = sorted(new Set(details.get(p).refs.filter((r) => r.holder === "ParticleSystemRenderer" && assetType(r.target) === "material").map((r) => r.target)));
    const sc = sorted(scenesOf.get(p) ?? (map.scenes[p] ? [p] : []));
    return `- ${code(p)}${mats.length ? ` → ${listed(mats.map((m) => code(base(m))), 4)}` : ""}${sc.length ? ` · scenes ${listed(sc.map(sceneLink), 5)}` : ""}${roleSuffix(rolesFor(p))}`;
  });
  const byFolder = new Map();
  for (const u of map.unreferenced) (byFolder.get(dirOf(u.path)) ?? byFolder.set(dirOf(u.path), []).get(dirOf(u.path))).push(u);
  const unrefLines = sorted(byFolder.keys()).map((f) => {
    const items = byFolder.get(f);
    return `- ${code(`${f}/`)} (${items.length}): ${listed(items.map((u) => `${base(u.path)} (${u.type})`).sort(cmp), GROUP_NAMES)}`;
  });
  const unreadable = sorted(Object.keys(map.containers).filter((p) => map.containers[p].unreadable)).map((p) => `- ${code(p)}: ${map.containers[p].unreadable}`);
  const byString = byStringLines(map, content?.dataPageOf);
  const sections = [
    ...(roles ? [{ title: "Roles", lines: rolesSummary(roles) }] : []),
    ...(content?.index.length ? [{ title: "Content", lines: content.index, fixed: true }] : []),
    ...(byString.length ? [{ title: "Content linked by GUID string", lines: byString }] : []),
    { title: "Prefabs", lines: reverse((a) => assetType(a, folders) === "prefab" && !isVfx(a)) },
    { title: "Models", lines: reverse((a) => assetType(a, folders) === "model") },
    { title: "Audio", lines: reverse((a) => assetType(a, folders) === "audio") },
    { title: "VFX prefabs", lines: reverse((a) => isVfx(a) && a.endsWith(".prefab")) },
    { title: "ScriptableObjects", lines: reverse((a) => assetType(a, folders) === "scriptable") },
    { title: "Sprites and textures", lines: textures },
    { title: "SFX", lines: sfxLines },
    { title: "VFX", lines: vfxLines },
    { title: "Unreferenced (candidates; may be loaded in ways doc-keeper can't see)", lines: unrefLines },
    { title: "Unreadable containers", lines: unreadable },
  ];
  return capped(head, sections, INDEX_MAX_LINES);
}

/**
 * Writes docs/assets/<slug>.md per scene, the content pages docs/assets/content/*.md (unless cfg.assetsContent is false;
 * contentPageLines: the page size, for tests) and docs/assets/INDEX.md (a file is rewritten only when it changed beyond
 * the source line), and deletes the generated files no longer written (scenes no longer selected, vanished content sets
 * and parts). Returns { changed, removed } (paths relative to root, "/" separated).
 */
export function writeAssetDocs(root, cfg, sha, { map, outDir, roles = null, contentPageLines } = {}) {
  if (!map) throw new Error("writeAssetDocs needs the map (buildAssetMap)");
  const dir = outDir ?? path.join(root, cfg.docsDir, "assets");
  // A repo without Unity containers gets no docs/assets/ (an existing one is still maintained).
  if (map.stats.containers === 0 && !fs.existsSync(dir)) return { changed: [], removed: [] };
  const rel = (abs) => posix(path.relative(root, abs));
  const slugs = sceneSlugs(Object.keys(map.scenes));
  const texts = new Map();
  for (const [scene, slug] of slugs) texts.set(`${slug}.md`, renderSceneDoc(map, scene, sha, roles));
  const refs = reverseRefs(map);
  // assetsContent: false writes no content pages (and removes the generated ones below).
  const content = cfg.assetsContent === false ? null : renderContentPages(map, sha, roles, refs, { pageLines: contentPageLines });
  for (const [name, text] of content?.pages ?? []) texts.set(`${CONTENT_DIR}/${name}`, text);
  texts.set("INDEX.md", renderAssetsIndex(map, sha, roles, refs, content));
  const changed = [];
  const removed = [];
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, text] of [...texts].sort((a, b) => cmp(a[0], b[0]))) {
    const abs = path.join(dir, name);
    if (name.includes("/")) fs.mkdirSync(path.dirname(abs), { recursive: true });
    let old = null;
    try {
      old = fs.readFileSync(abs, "utf8");
    } catch {
      old = null;
    }
    if (old !== null && withoutSource(old) === withoutSource(text)) continue;
    fs.writeFileSync(abs, text);
    changed.push(rel(abs));
  }
  const contentDir = path.join(dir, CONTENT_DIR);
  const onDisk = [...fs.readdirSync(dir), ...(fs.existsSync(contentDir) ? fs.readdirSync(contentDir).map((n) => `${CONTENT_DIR}/${n}`) : [])];
  for (const name of sorted(onDisk)) {
    if (!name.endsWith(".md") || texts.has(name)) continue;
    const abs = path.join(dir, name);
    let first = "";
    try {
      first = fs.readFileSync(abs, "utf8").split(/\r?\n/, 1)[0];
    } catch {
      continue;
    }
    if (first !== GENERATED_HEADER) continue;
    fs.rmSync(abs, { force: true });
    removed.push(rel(abs));
  }
  try {
    if (fs.existsSync(contentDir) && !fs.readdirSync(contentDir).length) fs.rmdirSync(contentDir);
  } catch {
    /* left for the next run */
  }
  return { changed, removed };
}

/**
 * buildAssetMap -> traceRolesSafe -> writeAssetDocs for the repo at root. null when `cfg.assets` is false; never throws:
 * { map, roles, written } or { error } (the message).
 */
export function regenerateAssetDocs(root, cfg, sha, { log = () => {} } = {}) {
  if (!cfg.assets) return null;
  try {
    const map = buildAssetMap(root, cfg, [...listTracked(root).keys()]);
    const roles = traceRolesSafe(root, cfg, map, { log });
    const written = writeAssetDocs(root, cfg, sha, { map, roles });
    return { map, roles, written };
  } catch (e) {
    return { error: e?.message ?? String(e) };
  }
}
