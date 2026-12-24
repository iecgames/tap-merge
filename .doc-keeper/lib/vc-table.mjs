// Shared Version Control helpers: cells, dates, tables, group order, the Version Control file(s) and row lookup.
// Imported by vc.mjs (which re-exports its public names) and vc-feature.mjs, so neither has to import the other's helpers.
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.mjs";
import { parse } from "./frontmatter.mjs";
import { featureDirOf, groupDir, loadSchema, matchGroup } from "./schema.mjs";

export const toPosix = (p) => p.split(path.sep).join("/");
export const normVer = (v) => {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return /^v/i.test(s) ? `v${s.slice(1)}` : `v${s}`;
};
const DASHES = new Set(["", "-", "—"]);
export const isBlank = (v) => DASHES.has(String(v ?? "").trim());
export const cleanCell = (v) => String(v ?? "").replace(/\|/g, "/").replace(/\r?\n/g, " ").trim();

// ---------- Dates ----------

/** `yyyy-mm-dd` of a date written `yyyy-mm-dd` or `dd/mm/yyyy` (also `d/m/yyyy`), else null. */
export function normDate(raw) {
  const s = String(raw ?? "").trim();
  let y;
  let m;
  let d;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (r) [, y, m, d] = r;
  else {
    r = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (!r) return null;
    [, d, m, y] = r;
  }
  const iso = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const t = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== iso) return null;
  return iso;
}

/** `dd/mm/yyyy` of a `yyyy-mm-dd` date (other text unchanged). */
export const toDmy = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso ?? "");
};

// ---------- Columns & cells ----------

export const VC_PARTS = ["gd", "art", "dev", "qa"];
export const PART_LABEL = { gd: "GD", art: "Art", dev: "Dev", qa: "QA" };

/** The columns of a group table, in order: key on the row object + header label. */
export const VC_COLUMNS = [
  { key: "item", label: "Item" },
  { key: "change", label: "Change" },
  { key: "doc", label: "Doc" },
  { key: "docVer", label: "Doc Ver" },
  ...VC_PARTS.map((p) => ({ key: p, label: PART_LABEL[p] })),
  { key: "notes", label: "Notes" },
];

/** The 2.7.0 single-table columns (still written by `vc-new` in a repo that has not run `restructure`). */
export const LEGACY_VC_COLUMNS = [
  { key: "group", label: "Group" },
  { key: "subGroup", label: "Sub-group" },
  { key: "item", label: "Item" },
  { key: "change", label: "Change" },
  { key: "doc", label: "Doc" },
  { key: "docVer", label: "Doc Ver" },
  ...VC_PARTS.flatMap((p) => [
    { key: p, label: PART_LABEL[p] },
    { key: `${p}Pic`, label: `${PART_LABEL[p]} PIC` },
    { key: `${p}Deadline`, label: `${PART_LABEL[p]} Deadline` },
  ]),
  { key: "notes", label: "Notes" },
];
export const COLUMN_LABEL = Object.fromEntries(LEGACY_VC_COLUMNS.map((c) => [c.key, c.label]));

export const ALIASES = {
  group: ["group", "nhóm"],
  subGroup: ["sub-group", "sub group", "subgroup", "nhóm con"],
  item: ["item", "feature", "feature / task", "tính năng"],
  change: ["change", "thay đổi"],
  doc: ["doc", "spec"],
  docVer: ["doc ver", "doc version", "version"],
  gd: ["gd"],
  art: ["art"],
  dev: ["dev", "code"],
  qa: ["qa"],
  notes: ["notes", "note"],
  po: ["po"], // legacy column: read, never written
};
for (const p of VC_PARTS) {
  ALIASES[`${p}Pic`] = [`${p} pic`, ...(p === "dev" ? ["code pic"] : [])];
  ALIASES[`${p}Deadline`] = [`${p} deadline`, ...(p === "dev" ? ["code deadline"] : [])];
}

const blankToEmpty = (v) => (isBlank(v) ? "" : String(v).trim());
/** A deadline as stored on a row: `yyyy-mm-dd` when it is a valid date, else the text as written ("" when blank). */
const deadlineValue = (v) => {
  const s = blankToEmpty(v);
  return s ? normDate(s) ?? s : "";
};

/** `{ status, pic, deadline }` of a part cell `status[ · PIC[ · dd/mm/yyyy]]` (status lower-cased, deadline `yyyy-mm-dd`). */
export function parsePartCell(cell) {
  const s = String(cell ?? "").replace(/`/g, "").trim();
  const parts = s.split("·").map((x) => x.trim());
  const status = blankToEmpty(parts[0]).toLowerCase();
  let pic = blankToEmpty(parts[1]);
  let deadline = deadlineValue(parts[2]);
  if (parts.length === 2 && pic && normDate(pic)) {
    deadline = normDate(pic);
    pic = "";
  }
  return { status, pic, deadline };
}

/** A part cell: `status`, `status · PIC`, `status · PIC · dd/mm/yyyy` or `status · · dd/mm/yyyy`. */
export function formatPartCell(status, pic = "", deadline = "") {
  const st = blankToEmpty(status) || "—";
  const p = blankToEmpty(cleanCell(pic)).replace(/·/g, "-");
  const d = blankToEmpty(deadline);
  const dd = d ? (normDate(d) ? toDmy(normDate(d)) : d) : "";
  if (dd) return p ? `${st} · ${p} · ${dd}` : `${st} · · ${dd}`;
  return p ? `${st} · ${p}` : st;
}

/** One parsed row from table cells (statuses lower-cased, PIC as written, deadlines `yyyy-mm-dd`). */
function rowFromCells(cells, col) {
  const get = (k) => (col[k] >= 0 ? cells[col[k]] ?? "" : "");
  const plain = (k) => get(k).replace(/`/g, "").trim();
  const docCell = get("doc");
  const linkMatch = /\[[^\]]*\]\(([^)\s]+)\)/.exec(docCell);
  const docLink = linkMatch ? linkMatch[1].split("#")[0] : null;
  const row = {
    group: get("group"),
    subGroup: get("subGroup"),
    item: get("item"),
    change: get("change"),
    docCell,
    docLink,
    docSlug: docLink ? path.basename(docLink, ".md") : "",
    docVer: plain("docVer"),
    notes: get("notes"),
  };
  for (const p of VC_PARTS) {
    const c = parsePartCell(get(p));
    row[p] = c.status;
    row[`${p}Pic`] = col[`${p}Pic`] >= 0 ? blankToEmpty(plain(`${p}Pic`)) : c.pic;
    row[`${p}Deadline`] = col[`${p}Deadline`] >= 0 ? deadlineValue(plain(`${p}Deadline`)) : c.deadline;
  }
  return row;
}

/** Any Markdown table starting at line `i` (header + separator): { headerLine, endLine, headers, rows: [{ lineIndex, line, cells }] }, or null. */
export function readRawTable(lines, i) {
  const line = String(lines[i] ?? "").trim();
  const next = String(lines[i + 1] ?? "").trim();
  if (!line.startsWith("|") || !next.startsWith("|")) return null;
  if (!/^\|[\s:|-]+\|$/.test(next)) return null;
  const headers = line.slice(1, -1).split("|").map((h) => h.trim().toLowerCase());
  const rows = [];
  let endLine = i + 2;
  for (let r = i + 2; r < lines.length; r++) {
    const rowLine = lines[r].trim();
    if (!rowLine.startsWith("|")) break;
    endLine = r + 1;
    const cells = rowLine.slice(1, -1).split("|").map((c) => c.trim());
    while (cells.length < headers.length) cells.push("");
    rows.push({ lineIndex: r, line: r + 1, cells });
  }
  return { headerLine: i, endLine, headers, rows };
}

/** Column index per key (-1 when missing) of lower-cased `headers`, by alias. */
export const columnsOf = (headers, aliases) => Object.fromEntries(Object.entries(aliases).map(([k, names]) => [k, headers.findIndex((h) => names.includes(h))]));

/** The table starting at line `i` with an Item or Doc column, its rows parsed (rowFromCells), or null. */
function readTable(lines, i) {
  const t = readRawTable(lines, i);
  if (!t || (!t.headers.includes("item") && !t.headers.includes("doc"))) return null;
  const col = columnsOf(t.headers, ALIASES);
  return { ...t, col, rows: t.rows.map((r) => ({ ...r, ...rowFromCells(r.cells, col) })) };
}

const hasPartColumn = (t) => VC_PARTS.some((p) => t.col[p] >= 0) || t.col.po >= 0;

/** `{ group, sub }` of a group heading `Monet · IAA` (or `AB Test · v11`). */
function splitHeading(text) {
  const parts = String(text ?? "").replace(/`/g, "").split("·").map((s) => s.trim());
  return { group: parts[0] ?? "", sub: parts.slice(1).join(" · ") };
}

/**
 * All Version Control tables of raw lines (an Item/Doc column and at least one discipline column). A table without a
 * Group column is a group table: its rows get `group` / `subGroup` from the `### <Group>[ · <Sub>]` heading above it.
 * Each table: { headerLine, endLine, headers, col, rows, grouped, group, sub, headingLine }; each row has `table`.
 */
export function readVcTables(lines) {
  const out = [];
  let heading = null;
  for (let i = 0; i < lines.length - 1; i++) {
    const l = String(lines[i]).trim();
    const h3 = /^###\s+(.+?)\s*#*\s*$/.exec(l);
    if (h3) {
      heading = { line: i, text: h3[1] };
      continue;
    }
    if (/^#{1,2}\s/.test(l)) {
      heading = null;
      continue;
    }
    const t = readTable(lines, i);
    if (!t) continue;
    i = t.endLine - 1;
    if (!hasPartColumn(t)) continue;
    t.grouped = t.col.group < 0;
    t.headingLine = null;
    if (t.grouped) {
      const h = splitHeading(heading?.text ?? "");
      Object.assign(t, { group: h.group, sub: h.sub, headingLine: heading?.line ?? null });
      for (const r of t.rows) Object.assign(r, { group: h.group, subGroup: h.sub });
      heading = null;
    }
    for (const r of t.rows) r.table = t;
    out.push(t);
  }
  return out;
}

export const withoutTable = ({ table, ...rest }) => rest;

/** Parses the rows of all Version Control tables of a body (group / sub-group from the column or the group heading). */
export function parseVcTable(body) {
  return readVcTables(String(body ?? "").split(/\r?\n/)).flatMap((t) => t.rows.map(withoutTable));
}

/** Formats a table row's cells back into a Markdown pipe row. */
export const formatRow = (cells) => `| ${cells.map((c) => (c === "" ? "—" : c)).join(" | ")} |`;

/** Header + separator lines of a group table. */
export const vcHeaderLines = () => [`| ${VC_COLUMNS.map((c) => c.label).join(" | ")} |`, `| ${VC_COLUMNS.map(() => "---").join(" | ")} |`];
export const legacyHeaderLines = () => [`| ${LEGACY_VC_COLUMNS.map((c) => c.label).join(" | ")} |`, `| ${LEGACY_VC_COLUMNS.map(() => "---").join(" | ")} |`];

const docCellOf = (row) => row.docCell ?? (row.docLink ? `[${path.basename(row.docLink, ".md")}](${row.docLink})` : "");
const cellText = (v) => {
  const s = cleanCell(v);
  return isBlank(s) ? "—" : s;
};

/** One row object as a pipe row of a group table (VC_COLUMNS). */
export function formatVcRow(row) {
  return formatRow(
    VC_COLUMNS.map((c) => {
      if (c.key === "doc") return cellText(docCellOf(row));
      if (VC_PARTS.includes(c.key)) return formatPartCell(row[c.key], row[`${c.key}Pic`], row[`${c.key}Deadline`]);
      return cellText(row[c.key]);
    }),
  );
}

/** One row object as a pipe row in the 2.7.0 layout (LEGACY_VC_COLUMNS). */
export function formatLegacyRow(row) {
  return formatRow(LEGACY_VC_COLUMNS.map((c) => cellText(c.key === "doc" ? docCellOf(row) : row[c.key])));
}

/**
 * Sets one field of a parsed row and its cells (in place): a part status / PIC / deadline goes into the combined part
 * cell of a group table, or into its own column of a legacy table. Returns false when the table has no such column.
 */
export function setRowField(row, key, value) {
  const t = row.table;
  const part = VC_PARTS.find((p) => key === p || key === `${p}Pic` || key === `${p}Deadline`);
  row[key] = value;
  if (part && (t.grouped || (t.col[key] < 0 && key === part))) {
    if (t.col[part] < 0) return false;
    row.cells[t.col[part]] = formatPartCell(row[part], row[`${part}Pic`], row[`${part}Deadline`]);
    return true;
  }
  if (t.col[key] < 0) return false;
  row.cells[t.col[key]] = isBlank(value) ? "—" : key.endsWith("Deadline") ? String(value) : cleanCell(value);
  return true;
}

// ---------- Groups & order ----------

export const isAbRow = (row) => /^ab test$/i.test(String(row.group ?? "").replace(/`/g, "").trim());

/** Sort key [group rank, sub-group rank] of a row: schema order, then unknown groups, then `AB Test`. */
export function rowKey(schema, row) {
  const groups = schema.groups ?? [];
  if (isAbRow(row)) return [groups.length + 1, 0];
  const top = matchGroup(groups, row.group);
  if (!top) return [groups.length, 0];
  const gi = groups.indexOf(top);
  if (isBlank(row.subGroup)) return [gi, -1];
  const subs = top.groups ?? [];
  const child = matchGroup(subs, row.subGroup);
  return [gi, child ? subs.indexOf(child) : subs.length];
}
export const cmpKey = (a, b) => a[0] - b[0] || a[1] - b[1];

/** Rows ordered by Group then Sub-group in schema order, then unknown groups (original order), then `AB Test` rows. */
export function sortVcRows(rows, schema) {
  return rows
    .map((r, i) => ({ r, i, k: rowKey(schema, r) }))
    .sort((a, b) => cmpKey(a.k, b.k) || a.i - b.i)
    .map((x) => x.r);
}

/** The `### ` heading text of a group: schema labels (`Monet · IAA`), `AB Test · v11`, or the names as written. */
export function groupHeading(schema, group, sub = "") {
  const g = String(group ?? "").replace(/`/g, "").trim();
  const s = isBlank(sub) ? "" : String(sub).replace(/`/g, "").trim();
  if (/^ab test$/i.test(g)) return s ? `AB Test · ${s}` : "AB Test";
  const top = matchGroup(schema.groups, g);
  const label = top ? top.label : isBlank(g) ? "Ungrouped" : g;
  if (!s) return label;
  const child = top ? matchGroup(top.groups, s) : null;
  return `${label} · ${child ? child.label : s}`;
}

/** The `### <Group>` blocks (heading, table) of rows, in schema order then unknown groups then AB Test blocks. */
export function renderGroupTables(rows, schema) {
  const blocks = new Map();
  for (const r of sortVcRows(rows, schema)) {
    const h = groupHeading(schema, r.group, r.subGroup);
    if (!blocks.has(h)) blocks.set(h, []);
    blocks.get(h).push(r);
  }
  const out = [];
  for (const [h, list] of blocks) {
    if (out.length) out.push("");
    out.push(`### ${h}`, "", ...vcHeaderLines(), ...list.map(formatVcRow));
  }
  return out;
}

/**
 * `{ start, end }` line range of the `## Feature Status` section (end exclusive, trailing blank lines left out), or null.
 * It ends at the next `#` / `##` heading or at a Version Control table (with its group heading) placed after it.
 */
export function featureSection(lines, tables = readVcTables(lines)) {
  const start = lines.findIndex((l) => /^##\s+Feature Status\b/i.test(l));
  if (start < 0) return null;
  const starts = new Set(tables.map((t) => t.headingLine ?? t.headerLine));
  let end = start + 1;
  while (end < lines.length && !/^#{1,2}\s/.test(lines[end]) && !starts.has(end)) end++;
  while (end > start + 1 && !String(lines[end - 1]).trim()) end--;
  return { start, end };
}

/**
 * Lines with the Version Control tables (and their group headings) replaced by `block`, placed where the first table
 * was. Between the tables, a Feature Status section is kept whole right after the block, then other non-blank lines.
 */
export function replaceTables(lines, tables, block) {
  if (!tables.length) return lines;
  const start = tables[0].headingLine ?? tables[0].headerLine;
  const end = tables.at(-1).endLine;
  const inTables = new Set();
  for (const t of tables) for (let i = t.headingLine ?? t.headerLine; i < t.endLine; i++) inTables.add(i);
  const f = featureSection(lines, tables);
  const feature = f && f.start >= start && f.start < end ? lines.slice(f.start, f.end) : [];
  const inFeature = (i) => feature.length > 0 && i >= f.start && i < f.end;
  const between = [];
  for (let i = start; i < end; i++) if (!inTables.has(i) && !inFeature(i) && String(lines[i]).trim()) between.push(lines[i]);
  return [...lines.slice(0, start), ...block, ...(feature.length ? ["", ...feature] : []), ...(between.length ? ["", ...between] : []), ...lines.slice(end)];
}

// ---------- Files ----------

/** The 2.7.0 Version Control folder (inside `cfg.docsDir`): `version-control/<build>-<vN>.md` files. */
export const LEGACY_VC_DIR = "version-control";

/** The Version Control file: `<docsDir>/features/0-overview/version-control.md` (the overview group's folder). */
export function vcFileOf(cfg, schema) {
  return `${cfg.docsDir}/${groupDir(schema, "overview") ?? `${featureDirOf(schema)}/0-overview`}/version-control.md`;
}

/** True when `rel` is a 2.7.0 Version Control file (`<docsDir>/version-control/…`). */
export const isLegacyVcFile = (cfg, rel) => String(rel).startsWith(`${cfg.docsDir}/${LEGACY_VC_DIR}/`);

/** `{ build, docVer }` from a Version Control file name (`1.0.0-v10.md`; legacy `v10.md` has build null). */
export function parseVcName(file) {
  const base = path.basename(String(file), ".md");
  const m = /^(\d[0-9a-z._]*)-(v[0-9a-z._-]*)$/i.exec(base);
  if (m) return { build: m[1], docVer: m[2] };
  return { build: null, docVer: /^v/i.test(base) ? base : null };
}

/** Compares two build versions (`1.0.10` > `1.0.9`): negative, 0 or positive. */
export function cmpBuild(a, b) {
  const pa = String(a).split(/[.]/);
  const pb = String(b).split(/[.]/);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? "0";
    const y = pb[i] ?? "0";
    const nx = /^\d+$/.test(x) ? Number(x) : NaN;
    const ny = /^\d+$/.test(y) ? Number(y) : NaN;
    const d = !Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : x.localeCompare(y);
    if (d) return d;
  }
  return 0;
}

/** The number of a doc version (`v20` -> 20), -1 when none. */
export const verNum = (v) => {
  const m = /v(\d+)/i.exec(String(v ?? ""));
  return m ? Number(m[1]) : -1;
};

/** Version Control file names sorted newest first: build (semver), then doc version; legacy `vN.md` last. */
export function sortVcNames(files) {
  return [...files].sort((a, b) => {
    const na = parseVcName(a);
    const nb = parseVcName(b);
    if (na.build && !nb.build) return -1;
    if (!na.build && nb.build) return 1;
    return (na.build && nb.build ? cmpBuild(nb.build, na.build) : 0) || verNum(nb.docVer) - verNum(na.docVer) || b.localeCompare(a);
  });
}

/** The 2.7.0 Version Control files (`version-control/*.md` except backlog.md), newest first. */
export function listLegacyVcDocs(root, cfg = loadConfig(root)) {
  const absDir = path.join(root, cfg.docsDir, LEGACY_VC_DIR);
  if (!fs.existsSync(absDir)) return [];
  const files = fs
    .readdirSync(absDir)
    .filter((f) => f.endsWith(".md") && f.toLowerCase() !== "backlog.md")
    .map((f) => `${cfg.docsDir}/${LEGACY_VC_DIR}/${f}`);
  return sortVcNames(files);
}

/** The Version Control file(s): `[vcFileOf]` when it exists, else the legacy `version-control/*.md` files newest first. */
export function listVcDocs(root, cfg = loadConfig(root)) {
  const file = vcFileOf(cfg, loadSchema(root, cfg));
  if (fs.existsSync(path.join(root, file))) return [file];
  return listLegacyVcDocs(root, cfg);
}

/** `{ build, docVer }` from a Version Control text's front matter (build null when TBD / empty). */
export function vcVersionOf(text) {
  const { data } = parse(text);
  const build = String(data?.build_version ?? "").trim();
  const docVer = String(data?.doc_version ?? "").trim();
  return { build: build && !/^tbd$/i.test(build) ? build : null, docVer: docVer || null };
}

// ---------- Loading & lookup ----------

/** Resolves the target Version Control file (explicit --file or the current one). */
export function resolveVcFile(root, cfg, file) {
  const vcFile = file ? toPosix(file) : listVcDocs(root, cfg)[0];
  if (!vcFile) return { ok: false, error: "no version-control doc found (run vc-new <vN> --build <x.y.z> first)" };
  const vcAbs = path.join(root, vcFile);
  if (!fs.existsSync(vcAbs)) return { ok: false, error: `${vcFile} does not exist` };
  return { ok: true, vcFile, vcAbs };
}

/** { text, eol, lines, tables, rows } of a Version Control file, or { error }. */
export function loadVc(res) {
  const text = fs.readFileSync(res.vcAbs, "utf8");
  const lines = text.split(/\r?\n/);
  const tables = readVcTables(lines);
  return { text, eol: text.includes("\r\n") ? "\r\n" : "\n", lines, tables, rows: tables.flatMap((t) => t.rows) };
}

/** Matches an item query by exact item name, exact doc slug, or unambiguous case-insensitive substring. */
export function findVcRow(rows, query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return { ok: false, error: "item name is required" };
  const exact = rows.filter((r) => r.item.toLowerCase() === q || (r.docSlug && r.docSlug.toLowerCase() === q));
  if (exact.length === 1) return { ok: true, row: exact[0] };
  const sub = rows.filter((r) => r.item.toLowerCase().includes(q) || (r.docSlug && r.docSlug.toLowerCase().includes(q)));
  if (sub.length === 1) return { ok: true, row: sub[0] };
  if (sub.length > 1) return { ok: false, error: `ambiguous item "${query}" matches: ${sub.map((r) => r.item).join(", ")}` };
  return { ok: false, error: `item "${query}" not found in Version Control table` };
}

/** Updates or appends a `[part: tag]` note inside the Notes cell without clobbering unrelated human notes. */
export function upsertPartNote(existingNotes, part, entryText) {
  const raw = String(existingNotes ?? "").trim();
  const base = isBlank(raw) ? "" : raw;
  const tag = `[${part}: ${cleanCell(entryText)}]`;
  const re = new RegExp(`\\[${part}:[^\\]]*\\]`, "i");
  if (re.test(base)) return base.replace(re, () => tag);
  return base ? `${base}; ${tag}` : tag;
}
