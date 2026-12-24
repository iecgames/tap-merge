// doc-keeper.json at the repo root (committed): the defaults merged with what the repo sets.
import fs from "node:fs";
import path from "node:path";
import { gameProblems } from "./game-info.mjs";
import { ignoreLinesToGlobs } from "./glob.mjs";

export const CONFIG_FILE = "doc-keeper.json";
export const KIT_DIR = ".doc-keeper";
export const GENERATED = ["INDEX.md", "ARCHITECTURE.md"];
export const DEFAULT_UNITS_EXCLUDE = [
  "**/Plugins/**",
  "**/ThirdParty/**",
  "**/Packages/**",
  "**/Library/**",
  ".*/**",
  ...[
    "Spine",
    "Spine Examples",
    "PlayFabSDK",
    "NiceVibrations",
    "TextMesh Pro",
    "ExternalDependencyManager",
    "GoogleMobileAds",
    "MaxSdk",
    "Firebase",
    "AppsFlyer",
    "Adjust",
    "IronSource",
    "LevelPlay",
    "FacebookSDK",
    "Demigiant",
    "Sirenix",
    "Samples",
    "StreamingAssets",
    "Editor Default Resources",
    "Gizmos",
    "AddressableAssetsData",
  ].map((name) => `**/Assets/${name}/**`),
  "**/Samples~/**",
  "**/Assets/BuildReport/**",
  "**/Assets/Balaso Software/**",
  "**/Assets/EnhancedScroller*/**",
  "**/Assets/QuickOutline/**",
  "**/Sylves/**",
  "**/Demos/**",
  "**/Example/**",
  "**/Examples/**",
];

/** Loose scripts of a folder above this count are split into subfolders (config `unitMaxFiles`). */
export const DEFAULT_UNIT_MAX_FILES = 120;

/** Units per agent run of `draft all` (config `draftBatchSize`). */
export const DEFAULT_DRAFT_BATCH_SIZE = 10;

/** What runs on its own (config `auto`): upkeep after push jobs, its steps, the self-merging PRs and the limits. */
export const AUTO_DEFAULTS = Object.freeze({ upkeep: true, draft: true, summaries: true, refresh: true, mergePrs: true, stale: true, maxNewDocs: 10, maxSummaries: 30, maxStale: 20, everyHours: 6 });
const AUTO_BOOLEANS = ["upkeep", "stale", "draft", "summaries", "refresh", "mergePrs"];
const AUTO_COUNTS = ["maxNewDocs", "maxSummaries", "maxStale"];
const validHours = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;

/** What setup writes into a new doc-keeper.json. */
export const DEFAULT_CONFIG = {
  docsDir: "docs",
  docsBranch: "docs",
  units: null,
  agent: ["claude", "codex", "pi"],
  agents: {},
  job: { timeoutMinutes: 30, waitForPushMinutes: 5 },
  graph: { command: null },
};

export const DEFAULT_QA = Object.freeze({
  sharedRepo: "https://github.com/iecgames/qa-checklists.git",
  cacheDir: null,
  tripwires: [],
  ignore: [],
  concludeAfterDays: 14,
});

const DEFAULTS = {
  ...DEFAULT_CONFIG,
  schema: null,
  qa: { ...DEFAULT_QA },
  unitsExclude: null,
  unitsExcludeExtra: [],
  unitMaxFiles: DEFAULT_UNIT_MAX_FILES,
  draftBatchSize: DEFAULT_DRAFT_BATCH_SIZE,
  assets: true,
  assetsContent: true,
  assetsScenes: null,
  trace: { enabled: true, python: null },
  job: { timeoutMinutes: 30, waitForPushMinutes: 5, pollSeconds: 5 },
  auto: { ...AUTO_DEFAULTS },
};

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);

function deepMerge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over ?? {})) out[k] = isObj(v) && isObj(base[k]) ? deepMerge(base[k], v) : v;
  return out;
}

const validMaxFiles = (v) => Number.isInteger(v) && v >= 1;
export const validGlobList = (v) => Array.isArray(v) && v.every((g) => typeof g === "string");

/** The parsed doc-keeper.json ({} when it is missing, broken or not an object). */
export function readRawConfig(root) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(root, CONFIG_FILE), "utf8"));
    return isObj(raw) ? raw : {};
  } catch {
    return {};
  }
}

/** One message per key of raw whose value is unusable (loadConfig then uses the default). */
export function configWarnings(raw) {
  const out = [];
  if (!isObj(raw)) return out;
  if (raw.docsBranch !== undefined && raw.docsBranch !== null && typeof raw.docsBranch !== "string") out.push(`${CONFIG_FILE}: docsBranch must be a branch name string or null; using "docs"`);
  if (raw.unitMaxFiles !== undefined && !validMaxFiles(raw.unitMaxFiles)) out.push(`${CONFIG_FILE}: unitMaxFiles must be an integer of at least 1; using the default`);
  if (raw.draftBatchSize !== undefined && !validMaxFiles(raw.draftBatchSize)) out.push(`${CONFIG_FILE}: draftBatchSize must be an integer of at least 1; using the default`);
  if (raw.unitsExcludeExtra !== undefined && !validGlobList(raw.unitsExcludeExtra)) out.push(`${CONFIG_FILE}: unitsExcludeExtra must be an array of strings; using the default`);
  if (raw.assets !== undefined && typeof raw.assets !== "boolean") out.push(`${CONFIG_FILE}: assets must be true or false; using true`);
  if (raw.assetsContent !== undefined && typeof raw.assetsContent !== "boolean") out.push(`${CONFIG_FILE}: assetsContent must be true or false; using true`);
  if (raw.assetsScenes !== undefined && raw.assetsScenes !== null && !validGlobList(raw.assetsScenes)) out.push(`${CONFIG_FILE}: assetsScenes must be null or an array of glob strings; using null`);
  if (raw.trace !== undefined && typeof raw.trace !== "boolean" && !isObj(raw.trace)) out.push(`${CONFIG_FILE}: trace must be true, false or { "enabled": …, "python": … }; using the default`);
  if (isObj(raw.trace) && raw.trace.enabled !== undefined && typeof raw.trace.enabled !== "boolean") out.push(`${CONFIG_FILE}: trace.enabled must be true or false; using true`);
  if (isObj(raw.trace) && raw.trace.python !== undefined && raw.trace.python !== null && typeof raw.trace.python !== "string") out.push(`${CONFIG_FILE}: trace.python must be a path string or null; using null`);
  if (raw.auto !== undefined && !isObj(raw.auto)) out.push(`${CONFIG_FILE}: auto must be an object; using the defaults`);
  if (isObj(raw.auto)) {
    for (const k of AUTO_BOOLEANS) if (raw.auto[k] !== undefined && typeof raw.auto[k] !== "boolean") out.push(`${CONFIG_FILE}: auto.${k} must be true or false; using ${AUTO_DEFAULTS[k]}`);
    for (const k of AUTO_COUNTS) if (raw.auto[k] !== undefined && !validMaxFiles(raw.auto[k])) out.push(`${CONFIG_FILE}: auto.${k} must be an integer of at least 1; using ${AUTO_DEFAULTS[k]}`);
    if (raw.auto.everyHours !== undefined && !validHours(raw.auto.everyHours)) out.push(`${CONFIG_FILE}: auto.everyHours must be a number of at least 0; using ${AUTO_DEFAULTS.everyHours}`);
  }
  if (raw.game !== undefined && raw.game !== null) for (const p of gameProblems(raw.game)) out.push(`${p} (fix it with: node .doc-keeper/cli.mjs game-info)`);
  return out;
}

/** The config of the repo at root (defaults when doc-keeper.json is missing or broken). */
export function loadConfig(root) {
  const cfg = deepMerge(DEFAULTS, readRawConfig(root));
  cfg.docsDir = String(cfg.docsDir || "docs").replace(/^\.?\/+|\/+$/g, "") || "docs";
  if (cfg.docsBranch !== null) cfg.docsBranch = typeof cfg.docsBranch === "string" && cfg.docsBranch.trim() ? cfg.docsBranch.trim() : "docs";
  if (typeof cfg.agent === "string") cfg.agent = [cfg.agent];
  if (!validMaxFiles(cfg.unitMaxFiles)) cfg.unitMaxFiles = DEFAULT_UNIT_MAX_FILES;
  if (!validMaxFiles(cfg.draftBatchSize)) cfg.draftBatchSize = DEFAULT_DRAFT_BATCH_SIZE;
  if (!validGlobList(cfg.unitsExcludeExtra)) cfg.unitsExcludeExtra = [];
  if (typeof cfg.assets !== "boolean") cfg.assets = true;
  if (typeof cfg.assetsContent !== "boolean") cfg.assetsContent = true;
  if (cfg.assetsScenes !== null && !validGlobList(cfg.assetsScenes)) cfg.assetsScenes = null;
  if (typeof cfg.trace === "boolean") cfg.trace = { enabled: cfg.trace, python: null };
  else cfg.trace = isObj(cfg.trace) ? { ...cfg.trace } : { ...DEFAULTS.trace };
  if (typeof cfg.trace.enabled !== "boolean") cfg.trace.enabled = true;
  if (cfg.trace.python !== null && typeof cfg.trace.python !== "string") cfg.trace.python = null;
  cfg.auto = isObj(cfg.auto) ? { ...cfg.auto } : { ...AUTO_DEFAULTS };
  for (const k of AUTO_BOOLEANS) if (typeof cfg.auto[k] !== "boolean") cfg.auto[k] = AUTO_DEFAULTS[k];
  for (const k of AUTO_COUNTS) if (!validMaxFiles(cfg.auto[k])) cfg.auto[k] = AUTO_DEFAULTS[k];
  if (!validHours(cfg.auto.everyHours)) cfg.auto.everyHours = AUTO_DEFAULTS.everyHours;
  if (cfg.qa === false) cfg.qa = { sharedRepo: null, cacheDir: null, tripwires: [], ignore: [], concludeAfterDays: DEFAULT_QA.concludeAfterDays };
  else {
    const q = isObj(cfg.qa) ? cfg.qa : {};
    cfg.qa = {
      sharedRepo: q.sharedRepo === null || q.sharedRepo === false ? null : typeof q.sharedRepo === "string" ? q.sharedRepo : DEFAULT_QA.sharedRepo,
      cacheDir: typeof q.cacheDir === "string" && q.cacheDir.trim() ? q.cacheDir.trim() : null,
      tripwires: validGlobList(q.tripwires) ? q.tripwires : [],
      ignore: validGlobList(q.ignore) ? q.ignore : [],
      concludeAfterDays: typeof q.concludeAfterDays === "number" && Number.isFinite(q.concludeAfterDays) && q.concludeAfterDays > 0 ? q.concludeAfterDays : DEFAULT_QA.concludeAfterDays,
    };
  }
  return cfg;
}

/** unitsExclude (or its default), unitsExcludeExtra, plus the paths in .graphifyignore. */
export function unitExcludes(root, cfg) {
  let ignore = "";
  try {
    ignore = fs.readFileSync(path.join(root, ".graphifyignore"), "utf8");
  } catch {
    ignore = "";
  }
  const extra = Array.isArray(cfg.unitsExcludeExtra) ? cfg.unitsExcludeExtra : [];
  return [...(cfg.unitsExclude ?? DEFAULT_UNITS_EXCLUDE), ...extra, ...ignoreLinesToGlobs(ignore)];
}

/** Paths of the generated files ("docs/INDEX.md", "docs/ARCHITECTURE.md"). */
export const generatedPaths = (cfg) => GENERATED.map((f) => `${cfg.docsDir}/${f}`);

/** Is p (repo-relative) a generated file: INDEX.md, ARCHITECTURE.md or anything under docs/assets/? */
export const isGenerated = (cfg, p) => generatedPaths(cfg).includes(p) || p.startsWith(`${cfg.docsDir}/assets/`);
