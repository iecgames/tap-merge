// Schema-driven documentation structure loader & scaffolding (`kit/schema.json` + optional per-repo override in doc-keeper.json).
// Keeps doc-keeper's engine decoupled from any fixed folder layout so the doc structure can evolve without rewriting the engine.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.mjs";
import { parse } from "./frontmatter.mjs";

const KIT = fileURLToPath(new URL("..", import.meta.url));
const DEFAULT_SCHEMA_PATH = path.join(KIT, "schema.json");
const TEMPLATES_DIR = path.join(KIT, "templates", "docs");

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

function mergeSchema(base, over) {
  if (!isObj(over)) return base;
  const types = { ...base.types };
  if (isObj(over.types)) {
    for (const [k, v] of Object.entries(over.types)) {
      if (v === null || v === false) delete types[k];
      else types[k] = isObj(types[k]) && isObj(v) ? { ...types[k], ...v } : v;
    }
  }
  return {
    ...base,
    ...over,
    types,
    statuses: Array.isArray(over.statuses) ? over.statuses : base.statuses,
    checklistStatuses: Array.isArray(over.checklistStatuses) ? over.checklistStatuses : base.checklistStatuses,
    starters: Array.isArray(over.starters) ? over.starters : base.starters,
    groups: Array.isArray(over.groups) ? over.groups : base.groups,
  };
}

/** Loads the active doc schema: kit/schema.json merged with doc-keeper.json `schema` (a relative JSON path or inline object). */
export function loadSchema(root, cfg = loadConfig(root)) {
  const base = JSON.parse(fs.readFileSync(DEFAULT_SCHEMA_PATH, "utf8"));
  if (!cfg.schema) return base;
  if (typeof cfg.schema === "string") {
    try {
      const custom = JSON.parse(fs.readFileSync(path.join(root, cfg.schema), "utf8"));
      return mergeSchema(base, custom);
    } catch {
      return base;
    }
  }
  return mergeSchema(base, cfg.schema);
}

/** Converts a slug like "daily-rewards" or "v10" into a readable title ("Daily Rewards", "v10"). */
export function titleFromSlug(slug) {
  if (/^v\d/i.test(slug)) return slug;
  return String(slug)
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

/** Sanitizes a slug to safe lowercase filename characters. */
export function cleanSlug(raw) {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/\.md$/i, "")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const normName = (s) => String(s ?? "").replace(/`/g, "").trim().toLowerCase();
const isEmptyCell = (s) => ["", "-", "—"].includes(normName(s));

/** The feature docs folder inside `cfg.docsDir` (default `features`). */
export const featureDirOf = (schema) => String(schema.types?.feature?.dir ?? "features").replace(/^\/+|\/+$/g, "");

/** The folder name of a schema group or sub-group: its `dir` (e.g. `1-main-gameplay`), else its `id`. */
export const groupDirName = (g) => String(g?.dir ?? g?.id ?? "").replace(/^\/+|\/+$/g, "");

/** A schema group (or sub-group) of `list` whose id, label or dir matches `name` (case-insensitive), else null. */
export function matchGroup(list, name) {
  if (isEmptyCell(name)) return null;
  const q = normName(name);
  return (Array.isArray(list) ? list : []).find((g) => normName(g.id) === q || normName(g.label) === q || (g.dir && normName(g.dir) === q)) ?? null;
}

/** `{ top, child }` schema groups of a group name (+ optional sub-group, or `<group>/<sub>` in `group`); null when unknown. */
function resolveGroup(schema, group, sub) {
  let g = String(group ?? "").trim();
  let s = sub;
  if ((s === null || s === undefined) && g.includes("/")) {
    s = g.slice(g.indexOf("/") + 1);
    g = g.slice(0, g.indexOf("/"));
  }
  const top = matchGroup(schema.groups, g);
  if (!top) return null;
  if (isEmptyCell(s)) return { top, child: null };
  const child = matchGroup(top.groups, s);
  return child ? { top, child } : null;
}

/**
 * Feature folder (inside `cfg.docsDir`) of a group and optional sub-group: `features/<dir>[/<subDir>]` (dir falls back to
 * id), or null when the group or sub-group is not in the schema. Groups match by label, id or dir (case-insensitive).
 * `group` may also be `<group>/<sub>` (e.g. `monet/iaa`) when `sub` is not given.
 */
export function groupDir(schema, group, sub = null) {
  const r = resolveGroup(schema, group, sub);
  if (!r) return null;
  const base = `${featureDirOf(schema)}/${groupDirName(r.top)}`;
  return r.child ? `${base}/${groupDirName(r.child)}` : base;
}

/** The 2.7.0 folder of a group: `features/<id>[/<subId>]` (null when unknown). */
export function legacyGroupDir(schema, group, sub = null) {
  const r = resolveGroup(schema, group, sub);
  if (!r) return null;
  const base = `${featureDirOf(schema)}/${r.top.id}`;
  return r.child ? `${base}/${r.child.id}` : base;
}

/**
 * The group folder to use on disk: the legacy `features/<id>[/<subId>]` when that folder exists and the numbered one
 * does not (a 2.7.0 repo before `restructure`), else `groupDir`.
 */
export function groupDirOnDisk(root, cfg, schema, group, sub = null) {
  const gd = groupDir(schema, group, sub);
  if (!gd) return null;
  const legacy = legacyGroupDir(schema, group, sub);
  if (legacy !== gd && fs.existsSync(path.join(root, cfg.docsDir, legacy)) && !fs.existsSync(path.join(root, cfg.docsDir, gd))) return legacy;
  return gd;
}

/** Every group and sub-group folder of the schema, numbered (`features/<dir>[/<subDir>]`) and legacy (`features/<id>[/<subId>]`). */
export function allGroupDirs(schema) {
  const out = new Set();
  const f = featureDirOf(schema);
  for (const g of schema.groups ?? []) {
    out.add(`${f}/${groupDirName(g)}`);
    out.add(`${f}/${g.id}`);
    for (const s of g.groups ?? []) {
      for (const top of [groupDirName(g), g.id]) {
        out.add(`${f}/${top}/${groupDirName(s)}`);
        out.add(`${f}/${top}/${s.id}`);
      }
    }
  }
  return [...out];
}

/** True when `name` is the id or dir of any schema sub-group (such a folder is never an item folder). */
export function isSubGroupName(schema, name) {
  const q = normName(name);
  return (schema.groups ?? []).some((g) => (g.groups ?? []).some((s) => normName(s.id) === q || normName(groupDirName(s)) === q));
}

/**
 * Resolves a `--group` spec left to right: the group, then the sub-group when the next segment matches one, then the
 * rest is an item folder (e.g. `1-main-gameplay/race-cards`, `monet/iaa/rewarded`). Returns { top, child, item } or null.
 */
export function resolveGroupSpec(schema, spec) {
  const parts = String(spec ?? "").split("/").map((s) => s.trim()).filter(Boolean);
  const top = matchGroup(schema.groups, parts[0]);
  if (!top) return null;
  let i = 1;
  let child = null;
  if (parts[i] && matchGroup(top.groups, parts[i])) child = matchGroup(top.groups, parts[i++]);
  const rest = parts.slice(i);
  if (rest.length > 1) return null;
  return { top, child, item: rest[0] ? cleanSlug(rest[0]) : null };
}

/** The front matter `type` of a Markdown file ("" when none or unreadable). */
function docType(abs) {
  try {
    return String(parse(fs.readFileSync(abs, "utf8")).data?.type ?? "").trim();
  } catch {
    return "";
  }
}

/**
 * Repo-relative paths of all feature docs under `features/` (recursive; `history/` and `ab/` folders skipped; a doc whose
 * front matter `type` is set and is not `feature`, e.g. the Version Control file or the backlog, is skipped).
 */
export function listFeatureDocs(root, cfg = loadConfig(root), schema = loadSchema(root, cfg)) {
  const base = `${cfg.docsDir}/${featureDirOf(schema)}`;
  const out = [];
  const visit = (rel) => {
    let entries = [];
    try {
      entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (e.name !== "history" && e.name !== "ab" && e.name !== ".git" && e.name !== "version-control-archive") visit(`${rel}/${e.name}`);
      } else if (e.isFile() && e.name.endsWith(".md")) {
        const type = docType(path.join(root, rel, e.name));
        if (!type || type === "feature") out.push(`${rel}/${e.name}`);
      }
    }
  };
  visit(base);
  return out.sort();
}

/**
 * Finds a feature doc by slug anywhere under `features/` (excluding `history/` and `ab/`).
 * Returns { ok, slug, rel, abs, matches, error }: ok false when it is missing or the slug is in two places.
 */
export function findFeatureDoc(root, cfg, rawSlug) {
  const schema = loadSchema(root, cfg);
  const slug = cleanSlug(rawSlug);
  const matches = listFeatureDocs(root, cfg, schema).filter((rel) => path.posix.basename(rel, ".md").toLowerCase() === slug);
  if (matches.length > 1) return { ok: false, slug, rel: null, abs: null, matches, error: `feature slug "${slug}" is in ${matches.length} places: ${matches.join(", ")}` };
  if (!matches.length) return { ok: false, slug, rel: null, abs: null, matches, error: `no feature doc "${slug}" under ${cfg.docsDir}/${featureDirOf(schema)}/` };
  return { ok: true, slug, rel: matches[0], abs: path.join(root, matches[0]), matches };
}

/** Posix path from a doc's folder to `cfg.docsDir` (the `{{docsRoot}}` template placeholder), e.g. `../..`. */
export const docsRootFor = (cfg, rel) => path.posix.relative(path.posix.dirname(rel), cfg.docsDir) || ".";

/**
 * Loads and fills a template for `type` (checks repo custom templates in `.doc-keeper/templates/docs/` first).
 * Placeholders: {{title}} {{type}} {{slug}} {{date}} {{docsRoot}} {{docVersion}} {{buildVersion}} and any key of `vars`.
 */
export function renderTemplate(root, schema, type, { slug, title, date = new Date().toISOString().slice(0, 10), docsRoot = "..", docVersion = null, buildVersion = null, vars = {}, template = null } = {}) {
  const spec = schema.types[type];
  if (!spec) throw new Error(`unknown doc type "${type}" (available: ${Object.keys(schema.types).join(", ")})`);
  const tplName = template || spec.template || `${type}.md`;
  const repoTpl = path.join(root, ".doc-keeper", "templates", "docs", tplName);
  const kitTpl = path.join(TEMPLATES_DIR, tplName);
  const file = fs.existsSync(repoTpl) ? repoTpl : kitTpl;
  const raw = fs.existsSync(file)
    ? fs.readFileSync(file, "utf8")
    : `---\ntitle: {{title}}\ntype: {{type}}\nstatus: draft\nowner: team\nsummary: Short one-line summary of {{title}}\nterms: [{{slug}}]\n---\n\n# {{title}}\n\n- TBD\n`;
  const values = {
    docsRoot,
    docVersion: docVersion || /(?:^|-)(v\d[0-9a-z._]*)$/i.exec(String(slug))?.[1] || "v10",
    buildVersion: buildVersion || /^(\d[0-9a-z._]*)-v\d/i.exec(String(slug))?.[1] || "TBD",
    abVariants: "none",
    ...vars,
  };
  let out = raw
    .replace(/\{\{title\}\}/g, title || titleFromSlug(slug))
    .replace(/\{\{type\}\}/g, type)
    .replace(/\{\{slug\}\}/g, slug)
    .replace(/\{\{date\}\}/g, date);
  for (const [k, v] of Object.entries(values)) out = out.split(`{{${k}}}`).join(String(v));
  return out;
}

/**
 * Target repo-relative path for a new doc of `type` and `slug`. `group`: a feature group like `monet/iaa`, optionally
 * followed by an item folder (`1-main-gameplay/race-cards` -> `features/1-main-gameplay/race-cards/<slug>.md`). With
 * `root`, a 2.7.0 group folder (`features/<id>`) is used while the numbered one does not exist yet.
 */
export function docPathFor(cfg, schema, type, slug, group = null, root = null) {
  const spec = schema.types[type];
  if (!spec) throw new Error(`unknown doc type "${type}" (available: ${Object.keys(schema.types).join(", ")})`);
  if (group) {
    if (type !== "feature") throw new Error(`--group only applies to feature docs (got "${type}")`);
    const r = resolveGroupSpec(schema, group);
    if (!r) {
      const names = (schema.groups ?? []).flatMap((g) => [groupDirName(g), ...(g.groups ?? []).map((s) => `${groupDirName(g)}/${groupDirName(s)}`)]);
      throw new Error(`unknown group "${group}" (available: ${names.join(", ")}; add /<item> for an item folder)`);
    }
    const gd = root ? groupDirOnDisk(root, cfg, schema, r.top.id, r.child?.id ?? null) : groupDir(schema, r.top.id, r.child?.id ?? null);
    if (!r.item) return `${cfg.docsDir}/${gd}/${slug}.md`;
    if (root && r.item !== slug) {
      const folder = `${cfg.docsDir}/${gd}/${r.item}`;
      if (fs.existsSync(path.join(root, `${folder}.md`)) && !fs.existsSync(path.join(root, folder))) {
        throw new Error(`${folder}.md is a single-file item: run feature-folder ${r.item} first to turn it into a folder`);
      }
      if (!fs.existsSync(path.join(root, folder, `${r.item}.md`))) throw new Error(`no item folder ${folder}/ (with ${r.item}.md): create it with new feature ${r.item} --group ${group}`);
    }
    return `${cfg.docsDir}/${gd}/${r.item}/${slug}.md`;
  }
  const dir = spec.dir ? `${cfg.docsDir}/${spec.dir.replace(/^\/+|\/+$/g, "")}` : cfg.docsDir;
  return `${dir}/${slug}.md`;
}

/** Creates one new doc from template. Refuses to overwrite an existing file (or a feature slug used elsewhere). Returns { rel, abs }. */
export function createDoc(root, cfg, type, rawSlug, { title = null, overwrite = false, group = null, vars = {}, docVersion = null, buildVersion = null } = {}) {
  const schema = loadSchema(root, cfg);
  const slug = cleanSlug(rawSlug);
  if (!slug) throw new Error("a doc slug is required (e.g. daily-rewards, v10, iap)");
  const rel = docPathFor(cfg, schema, type, slug, group, root);
  const abs = path.join(root, rel);
  if (!overwrite && fs.existsSync(abs)) throw new Error(`${rel} already exists`);
  if (!overwrite && type === "feature") {
    const found = findFeatureDoc(root, cfg, slug);
    if (found.matches.length) throw new Error(`feature "${slug}" already exists at ${found.matches.join(", ")}`);
  }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, renderTemplate(root, schema, type, { slug, title: title || titleFromSlug(slug), docsRoot: docsRootFor(cfg, rel), docVersion, buildVersion, vars }));
  return { rel, abs };
}

/** Scaffolds the standard folders and starter docs from schema.json without overwriting existing files. Returns { created: [rel] }. */
export function initDocs(root, cfg = loadConfig(root)) {
  const schema = loadSchema(root, cfg);
  const created = [];
  for (const s of schema.starters ?? []) {
    const rel = `${cfg.docsDir}/${s.path.replace(/^\/+/, "")}`;
    const abs = path.join(root, rel);
    if (fs.existsSync(abs)) continue;
    const slug = s.slug || path.basename(rel, ".md");
    // A feature starter already present anywhere under features/ (e.g. a flat repo not yet restructured) is kept as is.
    if (s.type === "feature" && findFeatureDoc(root, cfg, slug).matches.length) continue;
    // A starter still at its 2.7.0 place (e.g. version-control/backlog.md) is kept there until `restructure`.
    if (s.legacyPath && fs.existsSync(path.join(root, cfg.docsDir, s.legacyPath))) continue;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, renderTemplate(root, schema, s.type, { slug, title: s.title, docsRoot: docsRootFor(cfg, rel), template: s.template ?? null }));
    created.push(rel);
  }
  return { created };
}
