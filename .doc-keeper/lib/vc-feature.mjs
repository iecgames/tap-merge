// The `## Feature Status` table of the Version Control file: per Scope item, is it finished and in a build?
// `| Item | Status | Build | Dev commit | Notes |`, one row per Scope item (auto-race's Vietnamese headers are read too).
// - A Status cell is `done (auto)` / `todo (auto)` / `na (auto)`, written by the tool from the item's GD / Art / Dev / QA
//   cells and its build (featureAutoStatus), or an override `<status> · <GD|PO> <name> · <dd/mm/yyyy>` with the reason in
//   Notes, which always wins until `--clear-override`. A bare status is read as not overridden.
// - Build `<ver> (<n>)` is the lowest `build-<platform>/<ver>/<n>` tag that contains every commit named in Dev commit.
// - Everything edits in-memory `lines` and touches only the changed cells; vc.mjs calls in before its own single write.
import fs from "node:fs";
import { loadConfig } from "./config.mjs";
import { cleanEnv, git } from "./git.mjs";
import {
  ALIASES, cleanCell, cmpBuild, columnsOf, featureSection, findVcRow, formatPartCell, formatRow, isBlank, listVcDocs, loadVc, normDate, readRawTable,
  readVcTables, resolveVcFile, toDmy, upsertPartNote,
} from "./vc-table.mjs";

const FEATURE_ALIASES = {
  item: ALIASES.item,
  status: ["status", "feature status", "qa ready"],
  build: ["build"],
  commit: ["dev commit", "commit dev mới nhất", "commit dev"],
  notes: [...ALIASES.notes, "ghi chú"],
};
const FEATURE_LABEL = { item: "Item", status: "Status", build: "Build", commit: "Dev commit", notes: "Notes" };
const STATUS_WORDS = { done: "done", có: "done", todo: "todo", chưa: "todo", na: "na" };
export const FEATURE_STATUSES = ["done", "todo", "na"];
export const FEATURE_ROLES = ["GD", "PO"];

/** The section as created by the tool (same text as kit/templates/docs/version-control.md), without rows. */
export const FEATURE_SECTION_LINES = [
  "## Feature Status",
  "",
  "Is each Scope item finished and in a build? Kept by `vc-feature` (`vc-feature sync` refreshes it); QA's own result stays in the QA column.",
  "- `done (auto)`: GD, Art and Dev are `done` / `verified` / `na` and a build has the Dev commit (no build needed when Dev is `na`); `na (auto)`: Art, Dev and QA are all `na`; else `todo (auto)`.",
  "- GD or PO may override a status: `<status> · <GD or PO> <name> · <dd/mm/yyyy>`, the reason in Notes. It wins until `vc-feature <item> --clear-override`.",
  "- Build `<ver> (<n>)` is the tag `build-<platform>/<ver>/<n>`; Dev commit names the commit(s) of the item.",
  "",
  `| ${Object.values(FEATURE_LABEL).join(" | ")} |`,
  `| ${Object.values(FEATURE_LABEL).map(() => "---").join(" | ")} |`,
];

// ---------- Cells & rule ----------

/**
 * `{ status, override: { role, name, date } | null, valid }` of a Status cell. `valid` is false for text that is neither a
 * known status (optionally `(auto)`) nor a complete override; an empty cell is valid with status "".
 */
export function parseFeatureStatus(cell) {
  const s = String(cell ?? "").replace(/`/g, "").normalize("NFC").trim();
  if (isBlank(s)) return { status: "", override: null, valid: true };
  const parts = s.split("·").map((x) => x.trim());
  const word = parts.length === 1 ? parts[0].replace(/\s*\(auto\)$/i, "") : parts[0];
  const status = Object.hasOwn(STATUS_WORDS, word.toLowerCase()) ? STATUS_WORDS[word.toLowerCase()] : "";
  if (parts.length === 1) return { status, override: null, valid: !!status };
  const who = /^(GD|PO)\s+(\S.*)$/i.exec(parts[1]);
  const date = normDate(parts[2]);
  if (parts.length !== 3 || !status || !who || !date) return { status, override: null, valid: false };
  return { status, override: { role: who[1].toUpperCase(), name: who[2], date }, valid: true };
}

const CLEARED = new Set(["done", "verified", "na"]);

/** The auto rule: status of an item from its part statuses and whether it has a valid build. */
export function featureAutoStatus({ gd, art, dev, qa }, hasBuild) {
  if (art === "na" && dev === "na" && qa === "na") return "na";
  return [gd, art, dev].every((s) => CLEARED.has(s)) && (dev === "na" || hasBuild) ? "done" : "todo";
}

/** `{ ver, n }` of a Build cell `<ver> (<n>)`, or null for any other text. */
export function parseBuildCell(cell) {
  const m = /^(\d[0-9a-z._-]*)\s*\((\d+)\)$/i.exec(String(cell ?? "").replace(/`/g, "").trim());
  return m ? { ver: m[1], n: Number(m[2]) } : null;
}

/** Text safe inside a `[tag: …]` note (so the note can be found again) and a cell. */
const noteText = (v) => cleanCell(v).replace(/\[/g, "(").replace(/\]/g, ")");
const OVERRIDE_NOTE = /(?:\s*;\s*)?\[override:[^\]]*\]/gi;
const withoutOverrideNote = (notes) => {
  const s = String(notes ?? "");
  const out = s.replace(OVERRIDE_NOTE, "");
  return out === s ? s : out.replace(/^\s*;\s*/, "").trim();
};
const whoText = (o) => `${o.role} ${o.name}`;

// ---------- Builds (git) ----------

const TAG_GLOB = "refs/tags/build-*/*/*"; // `*` does not match `/` in for-each-ref
const tokensOf = (text) => [...new Set(String(text ?? "").toLowerCase().match(/\b[0-9a-f]{7,40}\b/g) ?? [])];

/** Build tags and commits of a repo, each git answer read once: use one index per command run. */
export function buildIndex(root) {
  const run = (args, input) => git(root, args, { env: cleanEnv(), input });
  const commits = new Map(); // hex token -> full sha | null
  const containing = new Map(); // sha -> Set of ref names
  let tags = null;
  const allTags = () => {
    if (tags) return tags;
    const r = run(["for-each-ref", "--format=%(refname)", TAG_GLOB]);
    tags = (r.ok ? r.out.split(/\r?\n/) : []).flatMap((ref) => {
      const m = /^refs\/tags\/build-[^/]+\/([^/]+)\/(\d+)$/.exec(ref);
      return m ? [{ ref, ver: m[1], n: Number(m[2]) }] : [];
    });
    return tags;
  };
  /** Resolves the hex tokens of all `texts` in one git call. */
  const prime = (texts) => {
    const todo = [...new Set(texts.flatMap(tokensOf))].filter((t) => !commits.has(t));
    if (!todo.length || !allTags().length) return;
    const out = run(["cat-file", "--batch-check"], todo.map((t) => `${t}^{commit}\n`).join("")).stdout.split(/\r?\n/);
    todo.forEach((t, i) => commits.set(t, /^([0-9a-f]{40,64}) commit \d+$/.exec(out[i] ?? "")?.[1] ?? null));
  };
  const refsWith = (sha) => {
    if (!containing.has(sha)) {
      const r = run(["for-each-ref", "--contains", sha, "--format=%(refname)", TAG_GLOB]);
      containing.set(sha, new Set(r.ok ? r.out.split(/\r?\n/) : []));
    }
    return containing.get(sha);
  };
  /**
   * The build of a row: `{ build, valid, own, problem }`. `build` is the cell to write (the cell as is, or the looked-up
   * `<ver> (<n>)`), `valid` whether that counts as a build, `own` whether the cell itself already does, `problem` is
   * "no-tag" (kept, tag unknown here), "not-in-build" (the named build lacks a commit) or null.
   */
  const resolve = (cell, commitText) => {
    const named = parseBuildCell(cell);
    if (!named && !tokensOf(commitText).length) return { build: cell, valid: false, own: false, problem: null };
    const matching = named ? allTags().filter((t) => t.ver === named.ver && t.n === named.n) : [];
    if (named && !matching.length) return { build: cell, valid: true, own: true, problem: "no-tag" };
    prime([commitText]);
    const shas = [...new Set(tokensOf(commitText).map((t) => commits.get(t)).filter(Boolean))];
    if (named && !shas.length) return { build: cell, valid: true, own: true, problem: null };
    const hasAll = (t) => shas.every((sha) => refsWith(sha).has(t.ref));
    if (matching.some(hasAll)) return { build: cell, valid: true, own: true, problem: null };
    const problem = named ? "not-in-build" : null;
    const found = shas.length ? allTags().filter(hasAll).sort((a, b) => cmpBuild(a.ver, b.ver) || a.n - b.n)[0] : null;
    return found ? { build: `${found.ver} (${found.n})`, valid: true, own: false, problem } : { build: cell, valid: false, own: false, problem };
  };
  return { prime, resolve };
}

// ---------- Table ----------

/**
 * The Feature Status table: `{ section, table }`, both null when missing; `table` = { endLine, headers, col, rows } with
 * rows `{ lineIndex, line, cells, item, status, build, commit, notes }` (cells as written). It needs Item + Status columns.
 */
export function readFeatureTable(lines) {
  const section = featureSection(lines);
  if (!section) return { section: null, table: null };
  for (let i = section.start; i < section.end - 1; i++) {
    const t = readRawTable(lines, i);
    if (!t) continue;
    const col = columnsOf(t.headers, FEATURE_ALIASES);
    if (col.item < 0 || col.status < 0) {
      i = t.endLine - 1;
      continue;
    }
    const rows = t.rows.map((r) => ({ ...r, ...Object.fromEntries(Object.entries(col).map(([k, c]) => [k, c >= 0 ? r.cells[c] ?? "" : ""])) }));
    return { section, table: { ...t, col, rows } };
  }
  return { section, table: null };
}

/** Sets one cell of a row, in the row object and in `lines` (the rest of the line stays as written). */
function setCell(lines, table, row, key, value) {
  const c = table.col[key];
  if (c < 0 || row[key] === value) return;
  const text = value === "" ? "—" : value;
  if (row[key] === text) return;
  row[key] = text;
  row.cells[c] = text;
  const segs = lines[row.lineIndex].split("|");
  if (c + 1 < segs.length - 1) {
    segs[c + 1] = ` ${text} `;
    lines[row.lineIndex] = segs.join("|");
  } else lines[row.lineIndex] = formatRow(row.cells);
}

const itemKey = (v) => String(v ?? "").replace(/`|\*\*/g, "").normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

/** Pairs Scope rows with Feature Status rows by item name (the n-th with the n-th when a name repeats). */
function pairRows(scopeRows, featureRows) {
  const left = new Map();
  for (const r of featureRows) {
    const k = itemKey(r.item);
    if (!left.has(k)) left.set(k, []);
    left.get(k).push(r);
  }
  const byScope = new Map();
  const byFeature = new Map();
  for (const s of scopeRows) {
    const f = itemKey(s.item) ? left.get(itemKey(s.item))?.shift() : null;
    if (!f) continue;
    byScope.set(s, f);
    byFeature.set(f, s);
  }
  return { byScope, byFeature };
}

const autoCell = (status) => `${status} (auto)`;

/** Rewrites the auto Status and Build of one row; an overridden or unreadable Status cell leaves the row alone. */
function recomputeRow(lines, table, row, scopeRow, builds) {
  const st = parseFeatureStatus(row.status);
  if (st.override || !st.valid) return;
  const b = builds.resolve(row.build, row.commit);
  setCell(lines, table, row, "build", b.build);
  setCell(lines, table, row, "status", autoCell(featureAutoStatus(scopeRow, b.valid)));
}

/** Appends a row for a Scope item (no build, commit or notes yet). */
function addRow(lines, table, scopeRow) {
  if (!itemKey(scopeRow.item)) return;
  const cells = new Array(table.headers.length).fill("—");
  cells[table.col.item] = cleanCell(scopeRow.item);
  cells[table.col.status] = autoCell(featureAutoStatus(scopeRow, false));
  lines.splice(table.endLine, 0, formatRow(cells));
}

/** Creates the section (after Release Gate, else at the end) or its missing table, with a row per Scope item. */
function createTable(lines, scopeRows, section) {
  const header = section ? FEATURE_SECTION_LINES.slice(-2) : FEATURE_SECTION_LINES;
  let at = section?.end ?? lines.length;
  if (!section) {
    const gate = lines.findIndex((l) => /^## Release Gate\b/.test(l));
    if (gate >= 0) {
      const next = lines.findIndex((l, i) => i > gate && /^#{1,2}\s/.test(l));
      if (next >= 0) at = next;
    }
    while (at > 0 && !String(lines[at - 1]).trim()) at--;
  }
  const tail = at < lines.length && String(lines[at]).trim() ? [""] : [];
  lines.splice(at, 0, "", ...header, ...tail);
  const { table } = readFeatureTable(lines);
  for (const s of [...scopeRows].reverse()) addRow(lines, table, s);
}

/**
 * Recomputes (in place) the Feature Status rows of the Scope rows in `targets`; with `add` a target without a row gets
 * one. Does nothing when the file has no Feature Status section.
 */
export function recomputeFeatureRows(root, lines, scopeRows, targets, { add = false, builds = buildIndex(root) } = {}) {
  const { section, table } = readFeatureTable(lines);
  if (!section) return;
  if (!table) {
    if (add) createTable(lines, scopeRows, section);
    return;
  }
  const { byScope } = pairRows(scopeRows, table.rows);
  const rows = scopeRows.filter((s) => targets.has(s));
  builds.prime(rows.map((s) => byScope.get(s)?.commit));
  for (const s of rows) if (byScope.has(s)) recomputeRow(lines, table, byScope.get(s), s, builds);
  if (add) for (const s of rows.filter((r) => !byScope.has(r)).reverse()) addRow(lines, table, s);
}

/**
 * Lines with the table reset for the next version: `next(scopeRow)` is the item's fresh Scope row, or null when the roll
 * removes it (its row is dropped). Status from the rule, Build / Dev commit emptied, overrides and their notes dropped.
 */
export function resetFeatureStatus(lines, scopeRows, next) {
  const { table } = readFeatureTable(lines);
  if (!table) return lines;
  const out = [...lines];
  const { byFeature } = pairRows(scopeRows, table.rows);
  const dropped = new Set();
  for (const row of table.rows) {
    const scope = byFeature.get(row);
    const fresh = scope ? next(scope) : { gd: "na", art: "na", dev: "na", qa: "na" };
    if (!fresh) {
      dropped.add(row.lineIndex);
      continue;
    }
    setCell(out, table, row, "build", "");
    setCell(out, table, row, "commit", "");
    setCell(out, table, row, "notes", withoutOverrideNote(row.notes));
    setCell(out, table, row, "status", autoCell(featureAutoStatus(fresh, false)));
  }
  return out.filter((_, i) => !dropped.has(i));
}

// ---------- Commands ----------

function load(root, cfg, file) {
  const res = resolveVcFile(root, cfg, file);
  if (!res.ok) return res;
  const vc = loadVc(res);
  if (!vc.tables.length) return { ok: false, error: `no Version Control progress table found in ${res.vcFile}` };
  return { ok: true, ...res, ...vc };
}

/** Writes the file when `lines` changed; returns whether it did. */
function save(vc, before) {
  const next = vc.lines.join(vc.eol);
  if (next === before) return false;
  fs.writeFileSync(vc.vcAbs, next);
  return true;
}

/** `vc-feature sync`: every row recomputed, missing Scope items added, the section created when absent. Rows are never removed. */
export function syncFeatureStatus(root, cfg = loadConfig(root), { file = null } = {}) {
  const vc = load(root, cfg, file);
  if (!vc.ok) return vc;
  const before = vc.lines.join(vc.eol);
  const old = readFeatureTable(vc.lines);
  const created = !old.table;
  if (created) createTable(vc.lines, vc.rows, old.section);
  const { byScope, byFeature } = pairRows(vc.rows, old.table?.rows ?? []);
  const added = vc.rows.filter((s) => itemKey(s.item) && !byScope.has(s)).map((s) => s.item);
  const was = new Map((old.table?.rows ?? []).map((r) => [r, vc.lines[r.lineIndex]]));
  if (!created) recomputeFeatureRows(root, vc.lines, vc.rows, new Set(vc.rows), { add: true });
  const updated = [...was].filter(([r, line]) => vc.lines[r.lineIndex] !== line).map(([r]) => r.item);
  const states = (old.table?.rows ?? []).map((r) => ({ r, st: parseFeatureStatus(r.status) }));
  const overridden = states.filter((x) => x.st.override).map((x) => x.r.item);
  const warnings = [
    ...states.filter((x) => !x.st.valid).map(({ r }) => `${r.item}: invalid status "${r.status}" left as is (${STATUS_HELP})`),
    ...states.filter((x) => !byFeature.has(x.r)).map(({ r }) => `${r.item || "(empty item)"}: not in Scope, row kept`),
  ];
  const changed = save(vc, before);
  const what = `${added.length} row(s) added, ${updated.length} updated, ${overridden.length} override(s) kept`;
  return { ok: true, vcFile: vc.vcFile, created, changed, added, updated, overridden, warnings, message: `vc-feature sync (${vc.vcFile}): ${created ? "table created, " : ""}${what}` };
}

const STATUS_HELP = "expected done, todo or na, or `<status> · <GD|PO> <name> · <dd/mm/yyyy>`";

/**
 * Changes one item's row, creating the section / row first when missing. Exactly one of:
 * - `commit` (+ `build`, `note`): Dev commit and Build (looked up again without `build`), then the auto status;
 * - `status` + `by`, `role`, `reason`: the GD / PO override;
 * - `clearOverride`: back to auto.
 */
export function setFeature(root, cfg = loadConfig(root), { file = null, item, commit, build, note, status, by, role, reason, clearOverride = false, date = new Date().toISOString().slice(0, 10) } = {}) {
  const fail = (error) => ({ ok: false, error });
  const given = [commit !== undefined, status !== undefined, clearOverride].filter(Boolean).length;
  if (given !== 1) return fail("vc-feature <item> needs exactly one of --commit, --status or --clear-override");
  if (commit === undefined && (build !== undefined || note !== undefined)) return fail("--build and --note go with --commit");
  let override = null;
  if (commit !== undefined) {
    if (isBlank(cleanCell(commit))) return fail("--commit needs a commit sha or text");
    if (build !== undefined && !parseBuildCell(build)) return fail(`invalid build "${build}" (expected "<ver> (<n>)", e.g. "1.0.0 (16)")`);
  } else if (status !== undefined) {
    const st = String(status).trim().toLowerCase();
    if (!FEATURE_STATUSES.includes(st)) return fail(`invalid status "${status}" (expected: ${FEATURE_STATUSES.join(", ")})`);
    const r = String(role ?? "").trim().toUpperCase();
    if (!FEATURE_ROLES.includes(r)) return fail("an override needs --role gd or --role po (only GD and PO may override)");
    const name = noteText(by ?? git(root, ["config", "user.name"], { env: cleanEnv() }).out).replace(/[·`]/g, "-");
    if (isBlank(name)) return fail("an override needs --by <name> (git config user.name is empty)");
    if (isBlank(noteText(reason))) return fail('an override needs --reason "<text>"');
    override = { status: st, role: r, name, reason: noteText(reason) };
  }

  const vc = load(root, cfg, file);
  if (!vc.ok) return vc;
  const match = findVcRow(vc.rows, item);
  if (!match.ok) return fail(`${match.error} (${vc.vcFile})`);
  const before = vc.lines.join(vc.eol);
  const builds = buildIndex(root);

  let { section, table } = readFeatureTable(vc.lines);
  if (!table) createTable(vc.lines, vc.rows, section);
  else if (!pairRows(vc.rows, table.rows).byScope.has(match.row)) addRow(vc.lines, table, match.row);
  ({ table } = readFeatureTable(vc.lines));
  const row = pairRows(vc.rows, table.rows).byScope.get(match.row);
  const needs = commit !== undefined ? ["commit", "build", ...(note ? ["notes"] : [])] : override ? ["notes"] : [];
  for (const k of needs) if (table.col[k] < 0) return fail(`the Feature Status table of ${vc.vcFile} has no "${FEATURE_LABEL[k]}" column`);

  const set = (k, v) => setCell(vc.lines, table, row, k, v);
  if (override) {
    const who = whoText(override);
    set("status", formatPartCell(override.status, who, date));
    set("notes", upsertPartNote(withoutOverrideNote(row.notes), "override", `${who} ${toDmy(normDate(date) ?? date)} — ${override.reason}`));
  } else if (clearOverride) {
    set("notes", withoutOverrideNote(row.notes));
    set("status", "");
    recomputeRow(vc.lines, table, row, match.row, builds);
  } else {
    set("commit", cleanCell(commit));
    set("build", builds.resolve(build === undefined ? "" : cleanCell(build), row.commit).build);
    if (note) set("notes", upsertPartNote(row.notes, "dev", noteText(note)));
    recomputeRow(vc.lines, table, row, match.row, builds);
  }
  save(vc, before);
  const warnings = parseFeatureStatus(row.status).valid ? [] : [`${row.item}: invalid status "${row.status}" left as is (${STATUS_HELP})`];
  return { ok: true, vcFile: vc.vcFile, item: row.item, status: row.status, build: row.build, warnings, message: `Feature Status of "${row.item}": ${row.status}, build ${isBlank(row.build) ? "none" : row.build} (${vc.vcFile})` };
}

/** `vc-feature status`: the rows as `{ line, item, status, valid, auto, override, build, commit, notes }`. */
export function getFeatureStatus(root, cfg = loadConfig(root), { file = null } = {}) {
  const res = resolveVcFile(root, cfg, file);
  if (!res.ok) return res;
  const { table } = readFeatureTable(loadVc(res).lines);
  if (!table) return { ok: false, vcFile: res.vcFile, error: `no Feature Status table in ${res.vcFile} (run vc-feature sync)` };
  const text = (v) => (isBlank(v) ? "" : v);
  const items = table.rows.map((r) => {
    const st = parseFeatureStatus(r.status);
    return { line: r.line, item: r.item, status: st.status, valid: st.valid, auto: st.valid && !st.override, override: st.override, build: text(r.build), commit: text(r.commit), notes: text(r.notes) };
  });
  return { ok: true, vcFile: res.vcFile, items };
}

/** The `qa-run` bullets of the features that are done (no checkboxes: those count as open QA cases), or null without a table. */
export function readyFeatures(root, cfg = loadConfig(root)) {
  if (!listVcDocs(root, cfg).length) return null;
  const r = getFeatureStatus(root, cfg);
  if (!r.ok) return null;
  const plain = (s) => s.replace(/\[([^\]]*)\]\((?!https?:)[^)]*\)/g, "$1"); // relative links do not resolve from qa/runs/
  return r.items
    .filter((i) => i.status === "done")
    .map((i) => {
      const facts = [parseBuildCell(i.build) ? `build ${i.build}` : "no build", ...(i.commit ? [`commit ${plain(i.commit)}`] : [])];
      return `- **${plain(i.item)}** — ${facts.join(", ")}${i.override ? ` (override: ${whoText(i.override)})` : ""}`;
    });
}

// ---------- Check (vc-check, lint) ----------

/** `{ issues, warnings }` (each `{ kind, item, message }`) of the Feature Status table in body `lines`; both empty without a section. */
export function checkFeatureStatus(root, lines, { builds = buildIndex(root) } = {}) {
  const issues = [];
  const warnings = [];
  const { section, table } = readFeatureTable(lines);
  if (!section) return { issues, warnings };
  if (!table) {
    warnings.push({ kind: "feature-missing", item: null, message: `line ${section.start + 1}: Feature Status has no table with Item and Status columns: run vc-feature sync` });
    return { issues, warnings };
  }
  const scopeRows = readVcTables(lines).flatMap((t) => t.rows);
  const { byScope, byFeature } = pairRows(scopeRows, table.rows);
  builds.prime(table.rows.map((r) => r.commit));
  for (const r of table.rows) {
    const at = `line ${r.line} (${r.item || "empty item"})`;
    const warn = (kind, message) => warnings.push({ kind, item: r.item, message: `${at}: ${message}` });
    const st = parseFeatureStatus(r.status);
    if (!st.valid) issues.push({ kind: "feature-invalid-status", item: r.item, message: `${at}: invalid Feature Status "${r.status}" (${STATUS_HELP})` });
    const b = builds.resolve(r.build, r.commit);
    if (b.problem === "no-tag") warn("feature-build-tag", `Build ${r.build}: tag not found locally, run git fetch --tags`);
    if (b.problem === "not-in-build") warn("feature-build", `Build ${r.build} does not contain all commits of "Dev commit"`);
    const scope = byFeature.get(r);
    if (!scope) {
      warn("feature-unknown", "the item is not in Scope");
      continue;
    }
    if (!st.valid) continue;
    const auto = featureAutoStatus(scope, b.valid);
    if (st.status !== auto) {
      if (st.override) warn("feature-override", `Feature Status is ${st.status}, set by ${whoText(st.override)} on ${toDmy(st.override.date)}; the auto value is ${auto}`);
      else warn("feature-stale", `Feature Status is ${st.status || "empty"} but the auto value is ${auto}: run vc-feature sync`);
    }
    if (st.status === "done" && !b.own && scope.dev !== "na") warn("feature-no-build", "Feature Status is done without a build");
  }
  for (const s of scopeRows) {
    if (itemKey(s.item) && !byScope.has(s)) warnings.push({ kind: "feature-missing", item: s.item, message: `line ${s.line} (${s.item}): not in the Feature Status table: run vc-feature sync` });
  }
  return { issues, warnings };
}
