// The game's identity in doc-keeper.json (`game`): its full name, short name, code and bundle id. General information any tool can
// read (qa-runner uses the code to find the game's bugs on Kanboard). The code is the first letter of each word of the full
// name ("Shiny Loop: Pixel Art" -> SLPA), with a number added when another game already has it (SLPA2). It is worked out
// once and stored, never recomputed, so renaming or adding games never changes it. The bundle id (`bundleId`, the store
// application id such as com.shiny.loop.pixel.art; `bundleIdIos` only when iOS uses another one) is optional: it is read
// from the Unity project's ProjectSettings.asset when not given.
import fs from "node:fs";
import path from "node:path";

// Same as CONFIG_FILE in config.mjs (not imported: config.mjs imports this module for its warnings).
const CONFIG_FILE = "doc-keeper.json";

export const CODE_PATTERN = /^[A-Z0-9]{2,12}$/;
const NAME_MAX = 100;
const SHORT_MAX = 60;
export const BUNDLE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_][A-Za-z0-9_-]*)+$/;
// Ids of a project that was never set up (Unity templates and defaults): not the game's own.
const PLACEHOLDER_ID = /(^com\.(Unity-?Technologies|DefaultCompany|Company)\.)|unity\.template/i;

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

/** The words of a name without accents or punctuation ("Maze Flow! – Color Puzzle" -> ["Maze", "Flow", "Color", "Puzzle"]). */
function words(name) {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u0111\u0110]/g, (c) => (c === "\u0111" ? "d" : "D"))
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
}

/**
 * The code for a full name: the first letter (or digit) of each word, upper case, then 2, 3, ... until it is not in
 * `taken` (codes other games already use, any case). A one-word name uses its first two letters. Null when the name has no
 * letters or digits.
 */
export function suggestCode(name, taken = []) {
  const w = words(name);
  if (!w.length) return null;
  let base = (w.length === 1 ? w[0].slice(0, 2) : w.map((x) => x[0]).join("")).toUpperCase().slice(0, 10);
  if (base.length < 2) base = `${base}G`;
  const used = new Set(taken.map((t) => String(t).trim().toUpperCase()));
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}${n}`)) return `${base}${n}`;
}

/** The short name suggested for a full name: the part before ":" or " - " ("Shiny Loop: Pixel Art" -> "Shiny Loop"). */
export function suggestShortName(name) {
  const n = clean(name);
  const cut = n.split(/\s*:\s*|\s+[-–—]\s+/)[0];
  return clean(cut) || n;
}

/** The ProjectSettings.asset files of the repo: at the root or one folder down (e.g. unity/ProjectSettings/). */
export function projectSettingsFiles(root) {
  const out = [];
  const at = (dir) => path.join(dir, "ProjectSettings", "ProjectSettings.asset");
  if (fs.existsSync(at(root))) out.push(at(root));
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules" && fs.existsSync(at(path.join(root, e.name)))) out.push(at(path.join(root, e.name)));
  return out;
}

/**
 * The bundle ids in the Unity project (`applicationIdentifier` of ProjectSettings.asset): { bundleId, bundleIdIos } with
 * bundleIdIos only when iOS differs from Android; null when there is no Unity project or the ids are template defaults.
 */
export function detectBundleIds(root) {
  for (const file of projectSettingsFiles(root)) {
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    const start = lines.findIndex((l) => /^ {2}applicationIdentifier:\s*$/.test(l));
    if (start < 0) continue;
    const ids = {};
    for (const l of lines.slice(start + 1)) {
      const m = /^ {4}([A-Za-z]+):\s*(\S+)\s*$/.exec(l);
      if (!m) break;
      ids[m[1]] = m[2];
    }
    const own = (id) => (id && BUNDLE_ID_PATTERN.test(id) && !PLACEHOLDER_ID.test(id) ? id : null);
    const android = own(ids.Android);
    const ios = own(ids.iPhone);
    const main = android ?? ios;
    if (!main) continue;
    return { bundleId: main, ...(ios && ios !== main ? { bundleIdIos: ios } : {}) };
  }
  return null;
}

/** The problems of a game object (empty when it is valid). */
export function gameProblems(g) {
  if (!isObj(g)) return [`${CONFIG_FILE}: game must be { "name": …, "shortName": …, "code": … }`];
  const out = [];
  if (typeof g.name !== "string" || !clean(g.name)) out.push(`${CONFIG_FILE}: game.name (the full game name, e.g. "Shiny Loop: Pixel Art") is missing`);
  else if (clean(g.name).length > NAME_MAX) out.push(`${CONFIG_FILE}: game.name is longer than ${NAME_MAX} characters`);
  if (typeof g.shortName !== "string" || !clean(g.shortName)) out.push(`${CONFIG_FILE}: game.shortName (e.g. "Shiny Loop") is missing`);
  else if (clean(g.shortName).length > SHORT_MAX) out.push(`${CONFIG_FILE}: game.shortName is longer than ${SHORT_MAX} characters`);
  if (typeof g.code !== "string" || !CODE_PATTERN.test(g.code)) out.push(`${CONFIG_FILE}: game.code must be 2-12 capital letters or digits (e.g. SLPA)`);
  for (const k of ["bundleId", "bundleIdIos"]) {
    if (g[k] !== undefined && (typeof g[k] !== "string" || !BUNDLE_ID_PATTERN.test(g[k]))) out.push(`${CONFIG_FILE}: game.${k} must be an application id such as com.shiny.loop.pixel.art`);
  }
  if (g.bundleIdIos !== undefined && g.bundleId === undefined) out.push(`${CONFIG_FILE}: game.bundleIdIos is only for an iOS id that differs from game.bundleId; set game.bundleId first`);
  return out;
}

/** The game object of the repo's doc-keeper.json: { game, problems } (game null when it is not set). */
export function readGameInfo(root) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(root, CONFIG_FILE), "utf8"));
  } catch {
    return { game: null, problems: [`${CONFIG_FILE} is missing or not valid JSON`] };
  }
  if (!isObj(raw) || raw.game === undefined || raw.game === null) return { game: null, problems: [`${CONFIG_FILE}: game is not set`] };
  return { game: raw.game, problems: gameProblems(raw.game) };
}

/** Is the game info of the repo set and valid? */
export const hasGameInfo = (root) => readGameInfo(root).problems.length === 0;

/**
 * Writes `game` into doc-keeper.json, keeping every other key (the file is created when missing). A bundle id left out
 * (undefined) keeps the stored one; "" or null removes it. Throws with the problems when the game is not valid. Returns the
 * written object.
 */
export function writeGameInfo(root, g) {
  const stored = readGameInfo(root).game;
  const game = { name: clean(g.name), shortName: clean(g.shortName), code: String(g.code ?? "").trim().toUpperCase() };
  for (const k of ["bundleId", "bundleIdIos"]) {
    const v = g[k] === undefined ? (isObj(stored) ? stored[k] : undefined) : g[k];
    if (v !== undefined && v !== null && String(v).trim()) game[k] = String(v).trim();
  }
  if (game.bundleIdIos && game.bundleIdIos === game.bundleId) delete game.bundleIdIos;
  const problems = gameProblems(game);
  if (problems.length) throw new Error(problems.join("; "));
  const file = path.join(root, CONFIG_FILE);
  let raw = {};
  if (fs.existsSync(file)) {
    try {
      raw = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      throw new Error(`${CONFIG_FILE} is not valid JSON (${e.message}); fix it first`);
    }
    if (!isObj(raw)) throw new Error(`${CONFIG_FILE} must hold a JSON object; fix it first`);
  }
  raw.game = game;
  fs.writeFileSync(file, `${JSON.stringify(raw, null, 2)}\n`);
  return game;
}

/**
 * Asks for the game info with `ask(question, default)` (resolves to the answer, the default on Enter, or null when input
 * ended). `current` fills the defaults; `taken` are codes other games use; `detected` is detectBundleIds() (the default
 * bundle id when none is stored). Returns the game object, or null when input ended before every answer.
 */
export async function promptGameInfo(ask, { current = null, taken = [], detected = null, say = () => {} } = {}) {
  const cur = isObj(current) ? current : {};
  say("Game info (stored in doc-keeper.json; tools such as qa-runner use the code to find this game on Kanboard):");
  let name = "";
  while (!name) {
    const a = await ask(`  Full game name${cur.name ? ` [${cur.name}]` : ""} (e.g. Shiny Loop: Pixel Art): `, cur.name ?? "");
    if (a === null) return null;
    name = clean(a);
    if (!name) say("  the full name is needed");
    else if (name.length > NAME_MAX) {
      say(`  the full name can have at most ${NAME_MAX} characters`);
      name = "";
    }
  }
  const shortDef = (name === cur.name && cur.shortName ? cur.shortName : suggestShortName(name)).slice(0, SHORT_MAX).trim();
  let shortName = "";
  while (!shortName) {
    const a = await ask(`  Short name [${shortDef}]: `, shortDef);
    if (a === null) return null;
    shortName = clean(a) || shortDef;
    if (shortName.length > SHORT_MAX) {
      say(`  the short name can have at most ${SHORT_MAX} characters`);
      shortName = "";
    }
  }
  const codeDef = name === cur.name && cur.code ? cur.code : suggestCode(name, taken);
  let code = "";
  while (!code) {
    const a = await ask(`  Code [${codeDef}] (first letters of the full name; add a number when another game already has it, e.g. ${codeDef}2): `, codeDef);
    if (a === null) return null;
    code = String(a).trim().toUpperCase();
    if (!CODE_PATTERN.test(code)) {
      say("  the code must be 2-12 capital letters or digits");
      code = "";
    }
  }
  const idDef = cur.bundleId ?? detected?.bundleId ?? "";
  const iosDef = cur.bundleId ? (cur.bundleIdIos ?? "") : (detected?.bundleIdIos ?? "");
  const askId = async (label, def) => {
    for (;;) {
      const a = await ask(`  ${label}${def ? ` [${def}]` : ""} (e.g. com.shiny.loop.pixel.art; "-" for none): `, def);
      if (a === null) return null;
      const v = String(a).trim();
      if (!v || v === "-") return "";
      if (BUNDLE_ID_PATTERN.test(v)) return v;
      say("  a bundle id is words with dots, e.g. com.shiny.loop.pixel.art");
    }
  };
  const bundleId = await askId("Bundle id", idDef);
  if (bundleId === null) return null;
  // "" = none (writeGameInfo removes a stored one).
  let bundleIdIos = "";
  if (bundleId && iosDef && iosDef !== bundleId) {
    const ios = await askId("iOS bundle id (when it differs)", iosDef);
    if (ios === null) return null;
    if (ios !== bundleId) bundleIdIos = ios;
  }
  return { name, shortName, code, bundleId, bundleIdIos };
}
