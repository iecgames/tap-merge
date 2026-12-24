// Pure-Markdown Version Control tools. One file holds the latest version: `docs/features/0-overview/version-control.md`
// (older versions are git tags `docs/<build>-<docVer>`; see versions.mjs). Under `## Scope & Progress` it has one
// `### <Group>` / `### <Group> · <Sub>` heading per group, each with its own table
// `| Item | Change | Doc | Doc Ver | GD | Art | Dev | QA | Notes |`, and `### AB Test · <vN>` blocks last. A part cell is
// `status`, `status · PIC` or `status · PIC · dd/mm/yyyy` (`status · · dd/mm/yyyy` without a PIC).
// - `vc-new` (createVersionControl): rolls the file forward in place (Change -> `Giữ`, statuses -> `na`, AB blocks
//   removed), or renders it from the template; a 2.7.0 repo (files in `docs/version-control/`) keeps its old behaviour.
// - `vc-check`, `vc-status`, `vc-set` (+ `--batch`), `vc-confirm`, `vc-reject`, `vc-add`: work across all group tables.
// - The `## Feature Status` table (finished and in a build, per item) is kept by vc-feature.mjs; the edits here refresh it.
// Read old, write new: the 2.7.0 19-column table and older flat tables (with a Group column, a PO column, ...) are still
// read and edited in place; `restructure` converts them.
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.mjs";
import { parse } from "./frontmatter.mjs";
import { allGroupDirs, cleanSlug, docsRootFor, featureDirOf, groupDir, isSubGroupName, legacyGroupDir, listFeatureDocs, loadSchema, renderTemplate } from "./schema.mjs";
import { checkFeatureStatus, recomputeFeatureRows, resetFeatureStatus } from "./vc-feature.mjs";
import {
  ALIASES, COLUMN_LABEL, LEGACY_VC_DIR, PART_LABEL, VC_PARTS, cleanCell, cmpKey, findVcRow, formatLegacyRow, formatRow, formatVcRow, groupHeading,
  isAbRow, isBlank, isLegacyVcFile, legacyHeaderLines, listVcDocs, loadVc, normDate, normVer, parseVcTable, readVcTables, renderGroupTables,
  replaceTables, resolveVcFile, rowKey, setRowField, sortVcRows, toDmy, toPosix, upsertPartNote, vcFileOf, vcHeaderLines, vcVersionOf, withoutTable,
} from "./vc-table.mjs";

export {
  LEGACY_VC_COLUMNS, LEGACY_VC_DIR, PART_LABEL, VC_COLUMNS, VC_PARTS, cmpBuild, formatPartCell, formatVcRow, groupHeading, isAbRow, isLegacyVcFile,
  listLegacyVcDocs, listVcDocs, normDate, normVer, parsePartCell, parseVcName, parseVcTable, renderGroupTables, resolveVcFile, sortVcNames, sortVcRows,
  toDmy, vcFileOf, vcHeaderLines, vcVersionOf, verNum,
} from "./vc-table.mjs";

/** Normalizes `--ab v11,v12` (string or array) into a list of doc versions. */
const abList = (ab) =>
  (Array.isArray(ab) ? ab : String(ab ?? "").split(","))
    .map((v) => normVer(v))
    .filter(Boolean);

/**
 * Validates `vc-new <vN> --build <x.y.z> [--ab ...]` without changing anything: { ok, message, ver, build, variants,
 * abNote, vcFile, mode: "roll" | "legacy" | "template", current: { file, build, docVer } | null }.
 */
export function checkVcNew(root, cfg = loadConfig(root), rawVersion, { buildVersion = null, ab = [] } = {}) {
  const usage = "usage: vc-new <vN> --build <x.y.z> [--ab v11,v12] [--no-tag] [--push]";
  const ver = cleanSlug(normVer(rawVersion));
  if (!ver || !/^v[0-9a-z._-]+$/.test(ver)) return { ok: false, message: usage };
  const build = cleanSlug(buildVersion);
  if (!build || !/^\d[0-9a-z._]*$/.test(build)) return { ok: false, message: `${usage} (--build is required, e.g. 1.0.0)` };
  const variants = abList(ab);
  if (variants.some((v) => !/^v[0-9a-z._-]+$/i.test(v))) return { ok: false, message: `${usage} (invalid --ab list "${ab}")` };
  const schema = loadSchema(root, cfg);
  const vcFile = vcFileOf(cfg, schema);
  const files = listVcDocs(root, cfg);
  const currentFile = files[0] ?? null;
  const current = currentFile ? { file: currentFile, ...vcVersionOf(fs.readFileSync(path.join(root, currentFile), "utf8")) } : null;
  const base = { ver, build, variants, abNote: variants.length ? variants.join(", ") : "none", vcFile, current };
  if (currentFile === vcFile) {
    if (current.build === build && current.docVer === ver) return { ok: false, message: `${vcFile} is already at ${build} / ${ver}`, ...base };
    return { ok: true, mode: "roll", ...base };
  }
  if (currentFile) {
    const targetRel = `${cfg.docsDir}/${LEGACY_VC_DIR}/${build}-${ver}.md`;
    if (fs.existsSync(path.join(root, targetRel))) return { ok: false, message: `${targetRel} already exists`, ...base };
    return { ok: true, mode: "legacy", targetRel, ...base };
  }
  return { ok: true, mode: "template", ...base };
}

/** A fresh row for the next version: Change `Giữ`, every part `na`, no PIC / deadline / notes. */
const freshRow = (r) => {
  const out = { group: r.group, subGroup: r.subGroup, item: r.item, change: "Giữ", docCell: isBlank(r.docCell) ? "—" : r.docCell, docVer: r.docVer, notes: "—" };
  for (const p of VC_PARTS) Object.assign(out, { [p]: "na", [`${p}Pic`]: "", [`${p}Deadline`]: "" });
  return out;
};
const keptForNext = (r) => !isAbRow(r) && !/a\/b/i.test(r.change);

/** Front matter line `key: value` replaced (or left as is when the key is missing) inside the first front matter block. */
function setFrontMatterLines(text, fields) {
  const m = /^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n|$))/.exec(text);
  if (!m) return text;
  let fm = m[2];
  for (const [k, v] of Object.entries(fields)) fm = fm.replace(new RegExp(`^${k}:.*$`, "m"), `${k}: ${v}`);
  return m[1] + fm + m[3] + text.slice(m[0].length);
}

/** The Version Control text rolled to the next version in place (see createVersionControl). */
function rollVcText(text, schema, { ver, build, abNote, date }) {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const old = vcVersionOf(text);
  const lines = text.split(/\r?\n/);
  const tables = readVcTables(lines);
  const oldRows = tables.flatMap((t) => t.rows);
  const fresh = oldRows.filter(keptForNext).map(freshRow);
  const reset = resetFeatureStatus(lines, oldRows, (r) => (keptForNext(r) ? freshRow(r) : null));
  let out = replaceTables(reset, readVcTables(reset), renderGroupTables(fresh, schema)).join(eol);
  const title = `${build} / ${ver}`;
  out = setFrontMatterLines(out, {
    title: `Version Control — ${title}`,
    doc_version: ver,
    build_version: build,
    summary: `Scope and per-discipline progress for build ${build}, doc ${ver}`,
    terms: `[${ver}, release, version-control]`,
  });
  const from = old.build || old.docVer ? `${old.build ?? "TBD"}-${old.docVer ?? "?"}` : "";
  let gate = false;
  out = out
    .split(/\r?\n/)
    .map((l) => {
      if (/^##\s/.test(l)) gate = /^## Release Gate\b/.test(l);
      if (/^# Version Control\b/.test(l)) return `# Version Control — ${title}`;
      if (/^- \*\*Doc Version:\*\* /.test(l)) return `- **Doc Version:** \`${ver}\`${from ? ` (rolled from \`${from}\` on ${toDmy(date)})` : ""}`;
      if (/^- \*\*Build Version:\*\* /.test(l)) return `- **Build Version:** ${build}`;
      if (/^- \*\*Target Date:\*\* /.test(l)) return `- **Target Date:** TBD`;
      if (/^Planned variants: /.test(l)) return l.replace(/^Planned variants: .*?\.(?=\s|$)/, `Planned variants: ${abNote}.`);
      if (gate && /^- \[[xX]\] /.test(l)) l = l.replace(/^- \[[xX]\] /, "- [ ] ");
      if (gate && /^- \[ \] Tagged /.test(l)) return `- [ ] Tagged \`docs/${build}-${ver}\` (the next \`vc-new <vN> --build <x.y.z> --push\` tags it)`;
      return l;
    })
    .join(eol);
  return out;
}

/**
 * `vc-new` without the tagging (versions.mjs `startVersion` tags first): rolls `version-control.md` forward in place
 * (front matter build / doc version, Change -> `Giữ`, statuses -> `na`, PIC / deadlines / notes cleared, AB blocks and
 * `A/B test` rows removed), or in a 2.7.0 repo clones the latest `version-control/*.md` into `<build>-<vN>.md` (old
 * format), or renders `version-control.md` from the template when there is none.
 */
export function createVersionControl(root, cfg = loadConfig(root), rawVersion, { buildVersion = null, ab = [], date = new Date().toISOString().slice(0, 10) } = {}) {
  const c = checkVcNew(root, cfg, rawVersion, { buildVersion, ab });
  if (!c.ok) return { ok: false, message: c.message };
  const schema = loadSchema(root, cfg);
  const { ver, build, abNote, vcFile } = c;
  const title = `${build} / ${ver}`;

  if (c.mode === "template") {
    const text = renderTemplate(root, schema, "version-control", { slug: "version-control", title, docsRoot: docsRootFor(cfg, vcFile), docVersion: ver, buildVersion: build, vars: { abVariants: abNote } });
    fs.mkdirSync(path.dirname(path.join(root, vcFile)), { recursive: true });
    fs.writeFileSync(path.join(root, vcFile), text);
    return { ok: true, file: vcFile, clonedFrom: null, mode: c.mode, message: `created ${vcFile} from template` };
  }

  if (c.mode === "roll") {
    const abs = path.join(root, vcFile);
    const text = fs.readFileSync(abs, "utf8");
    const next = rollVcText(text, schema, { ver, build, abNote, date });
    fs.writeFileSync(abs, next);
    const n = parseVcTable(parse(next).body).length;
    return { ok: true, file: vcFile, clonedFrom: vcFile, mode: c.mode, message: `rolled ${vcFile} forward to ${title} (${n} item(s) reset to Giữ / na)` };
  }

  // 2.7.0 repo: clone the latest legacy file into version-control/<build>-<vN>.md (old single-table format)
  const baseRel = c.current.file;
  const targetRel = c.targetRel;
  const baseRows = parseVcTable(parse(fs.readFileSync(path.join(root, baseRel), "utf8")).body);
  const fresh = sortVcRows(baseRows.filter(keptForNext), schema).map((r) => {
    const out = freshRow(r);
    out.docCell = r.docLink ? `[${path.basename(r.docLink, ".md")}](${r.docLink})` : "—";
    return out;
  });
  const slug = `${build}-${ver}`;
  const content = [
    "---",
    `title: Version Control — ${title}`,
    "type: version-control",
    "status: current",
    "owner: gd",
    `doc_version: ${ver}`,
    `build_version: ${build}`,
    `summary: Scope and per-discipline progress for build ${build}, doc ${ver}`,
    `terms: [${ver}, release, version-control]`,
    'code_commit: ""',
    "---",
    "",
    `# Version Control — ${title}`,
    "",
    `- **Doc Version:** \`${ver}\` (cloned from \`${path.basename(baseRel, ".md")}\`)`,
    `- **Build Version:** ${build}`,
    `- **Target Date:** ${date}`,
    "",
    "## Scope & Progress",
    "",
    ...legacyHeaderLines(),
    ...fresh.map(formatLegacyRow),
    "",
    "## AB Test",
    "",
    `Planned variants: ${abNote}. Add a variant row with \`new-version <slug> <vN> --ab\`.`,
    "",
    "## Release Gate",
    "- [ ] All active items `done` across GD, Art, Dev, QA",
    "- [ ] `.doc-keeper/doc-keeper.bat lint` and `vc-check` pass with 0 errors",
    "- [ ] QA impact & smoke check passed ([areas](../qa/areas.md))",
    `- [ ] Tagged \`docs/${slug}\` (the next \`vc-new <vN> --build <x.y.z> --push\` tags it)`,
    "",
  ].join("\n");
  fs.mkdirSync(path.dirname(path.join(root, targetRel)), { recursive: true });
  fs.writeFileSync(path.join(root, targetRel), content);
  return {
    ok: true,
    file: targetRel,
    clonedFrom: baseRel,
    mode: c.mode,
    hint: `this repo still uses ${cfg.docsDir}/${LEGACY_VC_DIR}/: run restructure to move to one ${vcFile}`,
    message: `created ${targetRel} (cloned ${fresh.length} item(s) from ${baseRel})`,
  };
}

/**
 * Converts the Version Control tables of a file's text to the grouped layout (used by `restructure`): one `### <Group>`
 * table per group (`Item | Change | Doc | Doc Ver | GD | Art | Dev | QA | Notes`, part cells `status · PIC · dd/mm/yyyy`),
 * PO dropped, extra columns folded into Notes, `A/B test` rows in `AB Test` blocks, schema order, PO wording removed and
 * a `## AB Test` note after the tables. Idempotent. `fixRow(row)` may change a row (group / sub-group) before it is sorted.
 */
export function convertVcText(text, schema, { fixRow = null } = {}) {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const tables = readVcTables(lines);
  if (!tables.length) return text;
  const known = new Set(Object.keys(ALIASES));
  const rows = [];
  for (const t of tables) {
    const extra = t.headers.map((h, i) => i).filter((i) => !Object.entries(t.col).some(([k, idx]) => known.has(k) && idx === i));
    for (const r of t.rows) {
      const row = withoutTable(r);
      for (const i of extra) {
        const v = cleanCell(r.cells[i]);
        if (!isBlank(v)) row.notes = isBlank(row.notes) ? `[${t.headers[i]}: ${v}]` : `${row.notes}; [${t.headers[i]}: ${v}]`;
      }
      if (/a\/b/i.test(row.change) && !isAbRow(row)) {
        row.group = "AB Test";
        row.subGroup = /^v[0-9]/i.test(String(row.docVer)) ? row.docVer : "";
      } else if (fixRow) fixRow(row);
      rows.push(row);
    }
  }
  let next = replaceTables(lines, tables, renderGroupTables(rows, schema)).join(eol);
  next = next
    .replace(/\bGD, PO, /g, "GD, ")
    .replace(/`GD` and `PO` are/g, "`GD` is")
    .replace(/ PIC = person in charge; Deadline = `YYYY-MM-DD`\./g, " A part cell is `status`, `status · PIC` or `status · PIC · dd/mm/yyyy`.")
    .replace(/^Rows are ordered by Group \/ Sub-group .*$/m, "One table per group (schema order); `AB Test · vN` blocks come last.");
  if (!/^## AB Test\b/m.test(next)) {
    const all = next.split(/\r?\n/);
    const end = readVcTables(all).at(-1).endLine;
    all.splice(end, 0, "", "## AB Test", "", "Planned variants: none. Add a variant block with `new-version <slug> <vN> --ab`.");
    next = all.join(eol);
  }
  return next;
}

// ---------- vc-check ----------

const isGateActive = (s) => s === "in_progress" || s === "done" || s === "verified";
const isGateCleared = (s) => s === "done" || s === "verified" || s === "na" || isBlank(s);
const DONE_STATES = new Set(["done", "verified", "na"]);

/**
 * Checks Version Control consistency against feature docs: missing/empty, version mismatch, gate, groups (numbered or
 * 2.7.0 folders, item folders, AB docs), deadlines, orphans. A 2.7.0 layout gives one `legacy-layout` warning.
 */
export function checkVersionControl(root, cfg = loadConfig(root), { file = null, today = new Date().toISOString().slice(0, 10) } = {}) {
  const vcFile = file ? toPosix(file) : listVcDocs(root, cfg)[0];
  if (!vcFile) return { ok: true, vcFile: null, issues: [], warnings: [{ kind: "no-vc", message: "no version-control doc found" }] };
  const vcAbs = path.join(root, vcFile);
  if (!fs.existsSync(vcAbs)) return { ok: false, vcFile, issues: [{ kind: "missing-vc", file: vcFile, message: `${vcFile} does not exist` }], warnings: [] };

  const schema = loadSchema(root, cfg);
  const featRoot = `${cfg.docsDir}/${featureDirOf(schema)}`;
  const groupDirs = new Set(allGroupDirs(schema).map((d) => `${cfg.docsDir}/${d}`));
  const text = fs.readFileSync(vcAbs, "utf8");
  const { body } = parse(text);
  const rows = parseVcTable(body);
  const vcDirAbs = path.dirname(vcAbs);
  const issues = [];
  const warnings = [];
  const linkedPaths = new Set();
  let legacy = isLegacyVcFile(cfg, vcFile);
  const isFile = (rel) => {
    try {
      return fs.statSync(path.join(root, rel)).isFile();
    } catch {
      return false;
    }
  };
  /** True when `docDir` is `dir` or an item folder directly in `dir` (not a sub-group folder). */
  const inGroup = (docDir, dir) => docDir === dir || (path.posix.dirname(docDir) === dir && !isSubGroupName(schema, path.posix.basename(docDir)));

  for (const r of rows) {
    // 1. GD gate
    if ((isGateActive(r.dev) || isGateActive(r.art) || isGateActive(r.qa)) && !isGateCleared(r.gd)) {
      issues.push({ kind: "gate-violation", file: vcFile, item: r.item, message: `line ${r.line} (${r.item}): Dev/Art/QA is active while GD (${r.gd || "?"}) is not done` });
    }

    // 2. Overdue deadlines
    for (const p of VC_PARTS) {
      const d = normDate(r[`${p}Deadline`]);
      if (d && d < today && !DONE_STATES.has(r[p])) {
        warnings.push({ kind: "overdue", file: vcFile, item: r.item, message: `line ${r.line} (${r.item}): ${PART_LABEL[p]} deadline ${toDmy(d)} has passed (${PART_LABEL[p]} is ${r[p] || "empty"})` });
      }
    }

    if (!r.docLink || /^https?:\/\//i.test(r.docLink)) continue;
    const targetAbs = path.resolve(vcDirAbs, r.docLink);
    const targetRel = toPosix(path.relative(root, targetAbs));
    linkedPaths.add(targetRel);

    // 3. Missing / Empty doc
    if (!fs.existsSync(targetAbs)) {
      issues.push({ kind: "missing-doc", file: vcFile, item: r.item, message: `line ${r.line} (${r.item}): linked doc does not exist (${r.docLink})` });
      continue;
    }
    const stat = fs.statSync(targetAbs);
    if (stat.isFile() && stat.size < 40) {
      issues.push({ kind: "empty-doc", file: targetRel, item: r.item, message: `line ${r.line} (${r.item}): linked doc is nearly empty (${stat.size} bytes)` });
      continue;
    }

    // 4. Doc Ver mismatch
    if (stat.isFile() && targetRel.endsWith(".md") && r.docVer && !isBlank(r.docVer)) {
      const actualVer = String(parse(fs.readFileSync(targetAbs, "utf8")).data?.doc_version ?? "").trim();
      if (actualVer && actualVer !== r.docVer) {
        issues.push({ kind: "version-mismatch", file: vcFile, item: r.item, message: `line ${r.line} (${r.item}): Version Control says ${r.docVer} but ${targetRel} has doc_version: ${actualVer}` });
      }
    }

    // 5. Group folders (feature docs only)
    if (!stat.isFile() || !targetRel.startsWith(`${featRoot}/`)) continue;
    const docDir = path.posix.dirname(targetRel);
    if (isAbRow(r)) {
      const m = /^(.+)-(v[0-9a-z._-]+)$/i.exec(path.posix.basename(targetRel, ".md"));
      const parent = path.posix.dirname(docDir);
      const okAb =
        path.posix.basename(docDir) === "ab" &&
        m &&
        isFile(`${parent}/${m[1]}.md`) &&
        (groupDirs.has(parent) || (groupDirs.has(path.posix.dirname(parent)) && !isSubGroupName(schema, path.posix.basename(parent))));
      if (!okAb) {
        issues.push({
          kind: "group-mismatch",
          file: vcFile,
          item: r.item,
          message: `line ${r.line} (${r.item}): AB Test doc must be ${featRoot}/<group>[/<item>]/ab/<slug>-<vN>.md next to an existing <group>[/<item>]/<slug>.md (got ${targetRel})`,
        });
      }
      continue;
    }
    if (docDir === featRoot) {
      warnings.push({ kind: "ungrouped-feature", file: targetRel, item: r.item, message: `${targetRel} is not in a group folder (run restructure)` });
      continue;
    }
    const gd = groupDir(schema, r.group, r.subGroup || "");
    if (!gd) {
      warnings.push({ kind: "unknown-group", file: vcFile, item: r.item, message: `line ${r.line} (${r.item}): group "${r.group}${isBlank(r.subGroup) ? "" : ` / ${r.subGroup}`}" is not in the schema` });
      continue;
    }
    if (inGroup(docDir, `${cfg.docsDir}/${gd}`)) continue;
    if (inGroup(docDir, `${cfg.docsDir}/${legacyGroupDir(schema, r.group, r.subGroup || "")}`)) {
      legacy = true;
      continue;
    }
    issues.push({ kind: "group-mismatch", file: vcFile, item: r.item, message: `line ${r.line} (${r.item}): ${targetRel} is not in ${cfg.docsDir}/${gd}/ (Group ${r.group}${isBlank(r.subGroup) ? "" : ` / ${r.subGroup}`})` });
  }

  // 6. Feature Status table
  const feature = checkFeatureStatus(root, body.split(/\r?\n/));
  issues.push(...feature.issues.map((i) => ({ ...i, file: vcFile })));
  warnings.push(...feature.warnings.map((w) => ({ ...w, file: vcFile })));

  // 7. Orphan feature docs (recursive, excluding history/ and ab/ and non-feature docs)
  for (const rel of listFeatureDocs(root, cfg, schema)) {
    if (!linkedPaths.has(rel)) warnings.push({ kind: "orphan-feature", file: rel, message: `${rel} is not linked from ${vcFile}` });
  }
  if (legacy) warnings.push({ kind: "legacy-layout", file: vcFile, message: `the docs use the 2.7.0 layout (features/<id>/ folders or ${cfg.docsDir}/${LEGACY_VC_DIR}/): run restructure` });

  return { ok: issues.length === 0, vcFile, checkedRows: rows.length, issues, warnings };
}

// ---------- Pure-Markdown Task & Progress Tracking (vc-status / vc-set / vc-confirm / vc-reject / vc-add) ----------

const EVIDENCE_REQUIRED = new Set(["done", "verified", "blocked", "recheck"]);
const missingColumn = (vcFile, key) => `${vcFile} has no "${COLUMN_LABEL[key]}" column; run restructure`;
const DATE_HELP = "expected dd/mm/yyyy or yyyy-mm-dd";

const validStatusesOf = (schema) => new Set((schema.checklistStatuses ?? ["todo", "in_progress", "done", "verified", "blocked", "na", "recheck"]).map((s) => s.toLowerCase()));

/** Summarizes progress across disciplines (all group tables) and lists matching items. */
export function getVcStatus(root, cfg = loadConfig(root), { file = null, part = null, status = null, item = null, pic = null } = {}) {
  const res = resolveVcFile(root, cfg, file);
  if (!res.ok) return { ok: false, error: res.error };
  const vc = loadVc(res);
  if (!vc.tables.length) return { ok: false, vcFile: res.vcFile, error: `no Version Control progress table found in ${res.vcFile}` };

  const schema = loadSchema(root, cfg);
  const validStatuses = schema.checklistStatuses ?? ["todo", "in_progress", "done", "verified", "blocked", "na", "recheck"];
  const partFilter = part ? String(part).trim().toLowerCase() : null;
  if (partFilter && !VC_PARTS.includes(partFilter)) {
    return { ok: false, vcFile: res.vcFile, error: `unknown part "${part}" (expected: ${VC_PARTS.join(", ")})` };
  }
  const statusFilter = status
    ? String(status)
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : null;
  const itemFilter = item ? String(item).trim().toLowerCase() : null;
  const picFilter = pic ? String(pic).trim().toLowerCase() : null;

  const counts = {};
  for (const p of VC_PARTS) counts[p] = { todo: 0, in_progress: 0, done: 0, verified: 0, blocked: 0, recheck: 0, na: 0, other: 0 };

  const waitingConfirmation = [];
  const needsAttention = [];
  const filtered = [];

  for (const r of vc.rows) {
    for (const p of VC_PARTS) {
      const s = r[p] || "na";
      if (Object.hasOwn(counts[p], s)) counts[p][s]++;
      else counts[p].other++;
      if (s === "done") waitingConfirmation.push({ item: r.item, part: p, line: r.line, docLink: r.docLink, notes: r.notes });
      if (s === "blocked" || s === "recheck") needsAttention.push({ item: r.item, part: p, status: s, line: r.line, notes: r.notes });
    }

    if (itemFilter && !r.item.toLowerCase().includes(itemFilter) && !r.docSlug.toLowerCase().includes(itemFilter)) continue;
    if (picFilter && !(partFilter ? [partFilter] : VC_PARTS).some((p) => r[`${p}Pic`].toLowerCase().includes(picFilter))) continue;
    if (partFilter && statusFilter) {
      if (!statusFilter.includes(r[partFilter])) continue;
    } else if (partFilter) {
      if (r[partFilter] === "na" || isBlank(r[partFilter])) continue;
    } else if (statusFilter) {
      if (!VC_PARTS.some((p) => statusFilter.includes(r[p]))) continue;
    }

    const out = { line: r.line, group: r.group, subGroup: r.subGroup, item: r.item, change: r.change, docLink: r.docLink, docVer: r.docVer };
    for (const p of VC_PARTS) Object.assign(out, { [p]: r[p], [`${p}Pic`]: r[`${p}Pic`], [`${p}Deadline`]: r[`${p}Deadline`] });
    out.notes = r.notes;
    filtered.push(out);
  }

  return { ok: true, vcFile: res.vcFile, totalItems: vc.rows.length, validStatuses, counts, waitingConfirmation, needsAttention, items: filtered };
}

/**
 * Validates and applies a batch of updates atomically. Entry: { item, part, status?, evidence?, pic?, deadline? };
 * `status` may be omitted when `pic` or `deadline` is given (then only those change). Deadlines: dd/mm/yyyy or yyyy-mm-dd.
 */
export function setVcStatusBatch(root, cfg = loadConfig(root), entries = [], { file = null } = {}) {
  if (!Array.isArray(entries) || !entries.length) return { ok: false, error: "no status updates provided" };
  const res = resolveVcFile(root, cfg, file);
  if (!res.ok) return { ok: false, error: res.error };
  const vc = loadVc(res);
  if (!vc.tables.length) return { ok: false, error: `no Version Control progress table found in ${res.vcFile}` };

  const validStatuses = validStatusesOf(loadSchema(root, cfg));
  const errors = [];
  const planned = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i] ?? {};
    const prefix = entries.length > 1 ? `entry ${i + 1}: ` : "";
    const match = findVcRow(vc.rows, e.item);
    if (!match.ok) {
      errors.push(`${prefix}${match.error}`);
      continue;
    }
    const t = match.row.table;
    const part = String(e.part ?? "").trim().toLowerCase();
    if (!VC_PARTS.includes(part) || t.col[part] < 0) {
      errors.push(`${prefix}invalid part "${e.part ?? ""}" (expected: ${VC_PARTS.join(", ")})`);
      continue;
    }
    const hasPic = e.pic !== undefined && e.pic !== null;
    const hasDeadline = e.deadline !== undefined && e.deadline !== null;
    const pic = hasPic ? cleanCell(e.pic) : null;
    let deadline = hasDeadline ? cleanCell(e.deadline) : null;
    const rawStatus = String(e.status ?? "").trim().toLowerCase();
    if (!rawStatus && (hasPic || hasDeadline)) {
      // only PIC / Deadline change
    } else if (!validStatuses.has(rawStatus)) {
      errors.push(`${prefix}invalid status "${e.status ?? ""}" (expected: ${[...validStatuses].join(", ")})`);
      continue;
    }
    if (hasPic && !t.grouped && t.col[`${part}Pic`] < 0) {
      errors.push(`${prefix}${missingColumn(res.vcFile, `${part}Pic`)}`);
      continue;
    }
    if (hasDeadline && !t.grouped && t.col[`${part}Deadline`] < 0) {
      errors.push(`${prefix}${missingColumn(res.vcFile, `${part}Deadline`)}`);
      continue;
    }
    if (hasDeadline && !isBlank(deadline)) {
      const d = normDate(deadline);
      if (!d) {
        errors.push(`${prefix}invalid deadline "${e.deadline}" (${DATE_HELP})`);
        continue;
      }
      deadline = d;
    }
    const evidence = String(e.evidence ?? e.note ?? "").trim();
    if (rawStatus && EVIDENCE_REQUIRED.has(rawStatus) && !evidence) {
      errors.push(`${prefix}status "${rawStatus}" requires --evidence "<text>"`);
      continue;
    }
    planned.push({ row: match.row, part, status: rawStatus || null, evidence, pic, deadline });
  }
  if (errors.length) return { ok: false, vcFile: res.vcFile, errors, error: errors.join("\n") };

  const warnings = [];
  const updated = [];
  for (const p of planned) {
    const prev = p.row[p.part];
    const t = p.row.table;
    if (p.status) {
      setRowField(p.row, p.part, p.status);
      if (p.evidence && t.col.notes >= 0) setRowField(p.row, "notes", upsertPartNote(p.row.notes, p.part, `${p.status} — ${p.evidence}`));
      if (p.part !== "gd" && isGateActive(p.status) && !isGateCleared(p.row.gd)) {
        warnings.push(`${p.row.item}: ${p.part} set to ${p.status} while GD (${p.row.gd || "?"}) is not done/verified`);
      }
    }
    if (p.pic !== null) setRowField(p.row, `${p.part}Pic`, isBlank(p.pic) ? "" : p.pic);
    if (p.deadline !== null) setRowField(p.row, `${p.part}Deadline`, isBlank(p.deadline) ? "" : p.deadline);
    vc.lines[p.row.lineIndex] = formatRow(p.row.cells);
    updated.push({ item: p.row.item, part: p.part, from: prev, to: p.status ?? prev, evidence: p.evidence || null, pic: p.pic, deadline: p.deadline });
  }

  recomputeFeatureRows(root, vc.lines, vc.rows, new Set(planned.map((p) => p.row)));
  fs.writeFileSync(res.vcAbs, vc.lines.join(vc.eol));
  return { ok: true, vcFile: res.vcFile, updated, warnings, message: `updated ${updated.length} row cell(s) in ${res.vcFile}` };
}

/** Updates one discipline's status (and/or PIC / Deadline) in the Version Control file. */
export function setVcStatus(root, cfg = loadConfig(root), { file = null, item, part, status, evidence = "", pic = undefined, deadline = undefined } = {}) {
  return setVcStatusBatch(root, cfg, [{ item, part, status, evidence, pic, deadline }], { file });
}

/** Promotes `done` part(s) of an item to `verified` (human confirmation). */
export function confirmVcItem(root, cfg = loadConfig(root), { file = null, item, part = null, note = "", date = new Date().toISOString().slice(0, 10) } = {}) {
  const res = resolveVcFile(root, cfg, file);
  if (!res.ok) return { ok: false, error: res.error };
  const vc = loadVc(res);
  if (!vc.tables.length) return { ok: false, error: `no Version Control progress table found in ${res.vcFile}` };
  const match = findVcRow(vc.rows, item);
  if (!match.ok) return { ok: false, error: match.error };

  const targetParts = part ? [String(part).trim().toLowerCase()] : VC_PARTS.filter((p) => match.row[p] === "done");
  if (!targetParts.length) return { ok: false, error: `"${match.row.item}" has no part in "done" waiting for confirmation` };
  for (const p of targetParts) {
    if (!VC_PARTS.includes(p)) return { ok: false, error: `invalid part "${p}" (expected: ${VC_PARTS.join(", ")})` };
    if (match.row[p] !== "done") return { ok: false, error: `"${match.row.item}" (${p}) is "${match.row[p] || "empty"}", expected "done"` };
  }

  const evidence = note ? `confirmed ${date}: ${note}` : `confirmed ${date}`;
  return setVcStatusBatch(root, cfg, targetParts.map((p) => ({ item: match.row.item, part: p, status: "verified", evidence })), { file: res.vcFile });
}

/** Sends `done`/`verified` part(s) back to `in_progress` with a rejection reason. */
export function rejectVcItem(root, cfg = loadConfig(root), { file = null, item, part = null, note = "", date = new Date().toISOString().slice(0, 10) } = {}) {
  if (!String(note ?? "").trim()) return { ok: false, error: 'vc-reject requires --note "<why>"' };
  const res = resolveVcFile(root, cfg, file);
  if (!res.ok) return { ok: false, error: res.error };
  const vc = loadVc(res);
  if (!vc.tables.length) return { ok: false, error: `no Version Control progress table found in ${res.vcFile}` };
  const match = findVcRow(vc.rows, item);
  if (!match.ok) return { ok: false, error: match.error };

  const targetParts = part ? [String(part).trim().toLowerCase()] : VC_PARTS.filter((p) => match.row[p] === "done" || match.row[p] === "verified");
  if (!targetParts.length) return { ok: false, error: `"${match.row.item}" has no "done" or "verified" part to reject` };
  for (const p of targetParts) {
    if (!VC_PARTS.includes(p)) return { ok: false, error: `invalid part "${p}" (expected: ${VC_PARTS.join(", ")})` };
  }

  const evidence = `rejected ${date}: ${String(note).trim()}`;
  return setVcStatusBatch(root, cfg, targetParts.map((p) => ({ item: match.row.item, part: p, status: "in_progress", evidence })), { file: res.vcFile });
}

/** Index of the line that ends the `## Scope & Progress` section (the next `## ` heading or EOF), or -1 without one. */
function scopeEnd(lines) {
  const start = lines.findIndex((l) => /^## Scope & Progress\b/.test(l));
  if (start < 0) return -1;
  for (let i = start + 1; i < lines.length; i++) if (/^#{1,2}\s/.test(lines[i])) return i;
  return lines.length;
}

/** Adds the Feature Status row of the Scope row just written at line `at` (in place); returns the Scope row's line. */
function addFeatureRowOf(root, lines, at) {
  const text = lines[at];
  const rows = readVcTables(lines).flatMap((t) => t.rows);
  recomputeFeatureRows(root, lines, rows, new Set(rows.filter((r) => r.lineIndex === at)), { add: true });
  return lines.indexOf(text, at);
}

/**
 * Adds an item row. Grouped file: appended to its `### <Group>[ · <Sub>]` table, the heading + table created in schema
 * order when missing (`group` may be `monet/iaa`). Legacy single-table file: inserted at the end of its Group / Sub-group
 * block. Options: group, subGroup, item, change, doc, docVer, gd/art/dev/qa (status), <part>Pic, <part>Deadline, notes;
 * `lenient`: a missing Sub-group/PIC/Deadline column on a legacy table is a warning instead of an error.
 */
export function addVcItem(root, cfg = loadConfig(root), opts = {}) {
  const { file = null, change = "Mới", doc = "—", docVer = "—", notes = "—", lenient = false } = opts;
  let group = String(opts.group ?? "Main Gameplay").trim();
  let subGroup = String(opts.subGroup ?? "").trim();
  if (isBlank(subGroup) && group.includes("/")) {
    subGroup = group.slice(group.indexOf("/") + 1).trim();
    group = group.slice(0, group.indexOf("/")).trim();
  }
  const cleanItem = cleanCell(opts.item ?? "");
  if (!cleanItem) return { ok: false, error: 'usage: vc-add --item "<name>" [--group <g>[/<sub>]] [--change ...] [--doc ...]' };
  const res = resolveVcFile(root, cfg, file);
  if (!res.ok) return { ok: false, error: res.error };
  const vc = loadVc(res);
  const { lines } = vc;

  if (vc.rows.some((r) => r.item.toLowerCase() === cleanItem.toLowerCase())) {
    return { ok: false, vcFile: res.vcFile, error: `item "${cleanItem}" already exists in ${res.vcFile}` };
  }

  const schema = loadSchema(root, cfg);
  const validStatuses = validStatusesOf(schema);
  const defaults = { gd: "todo", art: "na", dev: "todo", qa: "todo" };
  const values = { group, subGroup, item: cleanItem, change, docVer, notes };
  for (const p of VC_PARTS) {
    const val = String(opts[p] ?? defaults[p]).trim().toLowerCase();
    if (!validStatuses.has(val)) return { ok: false, error: `invalid ${p} status "${opts[p]}" (expected: ${[...validStatuses].join(", ")})` };
    values[p] = val;
    values[`${p}Pic`] = cleanCell(opts[`${p}Pic`] ?? "");
    const d = cleanCell(opts[`${p}Deadline`] ?? "");
    if (!isBlank(d) && !normDate(d)) return { ok: false, error: `invalid ${p} deadline "${d}" (${DATE_HELP})` };
    values[`${p}Deadline`] = isBlank(d) ? "" : normDate(d);
  }
  let docCell = cleanCell(doc) || "—";
  if (docCell !== "—" && !docCell.startsWith("[")) docCell = `[${path.basename(docCell, ".md")}](${docCell})`;
  values.docCell = docCell;
  const key = rowKey(schema, values);

  const flat = vc.tables.find((t) => !t.grouped);
  if (flat) {
    const warnings = [];
    for (const k of ["subGroup", ...VC_PARTS.flatMap((p) => [`${p}Pic`, `${p}Deadline`])]) {
      if (isBlank(cleanCell(values[k])) || flat.col[k] >= 0) continue;
      if (!lenient) return { ok: false, vcFile: res.vcFile, error: missingColumn(res.vcFile, k) };
      warnings.push(missingColumn(res.vcFile, k));
    }
    const cells = new Array(flat.headers.length).fill("—");
    const row = { ...values, cells, table: flat };
    for (const k of ["group", "subGroup", "item", "change", "docVer", "notes", ...VC_PARTS, ...VC_PARTS.flatMap((p) => [`${p}Pic`, `${p}Deadline`])]) setRowField(row, k, values[k]);
    if (flat.col.doc >= 0) cells[flat.col.doc] = docCell;
    // End of its Group / Sub-group block: after the last row whose order key is <= the new row's key.
    let at = flat.headerLine + 2;
    for (const r of flat.rows) if (cmpKey(rowKey(schema, r), key) <= 0) at = r.lineIndex + 1;
    lines.splice(at, 0, formatRow(cells));
    at = addFeatureRowOf(root, lines, at);
    fs.writeFileSync(res.vcAbs, lines.join(vc.eol));
    return { ok: true, vcFile: res.vcFile, item: cleanItem, line: at + 1, warnings, message: `added "${cleanItem}" to ${res.vcFile} (line ${at + 1})` };
  }

  const heading = groupHeading(schema, group, subGroup);
  const target = vc.tables.find((t) => groupHeading(schema, t.group, t.sub) === heading);
  let at;
  let created = false;
  if (target) {
    const cells = new Array(target.headers.length).fill("—");
    const row = { ...values, cells, table: target };
    for (const k of ["item", "change", "docVer", "notes", ...VC_PARTS]) setRowField(row, k, values[k]);
    if (target.col.doc >= 0) cells[target.col.doc] = docCell;
    at = target.endLine;
    lines.splice(at, 0, formatRow(cells));
  } else {
    const block = [`### ${heading}`, "", ...vcHeaderLines(), formatVcRow(values)];
    const next = vc.tables.find((t) => cmpKey(rowKey(schema, { group: t.group, subGroup: t.sub }), key) > 0);
    if (next) {
      const insertAt = next.headingLine ?? next.headerLine;
      lines.splice(insertAt, 0, ...block, "");
      at = insertAt + block.length - 1;
    } else if (vc.tables.length) {
      const insertAt = vc.tables.at(-1).endLine;
      lines.splice(insertAt, 0, "", ...block);
      at = insertAt + block.length;
    } else {
      const end = scopeEnd(lines);
      if (end < 0) return { ok: false, vcFile: res.vcFile, error: `no "## Scope & Progress" section in ${res.vcFile}` };
      let insertAt = end;
      while (insertAt > 0 && !String(lines[insertAt - 1]).trim()) insertAt--;
      const tail = end < lines.length ? [""] : [];
      lines.splice(insertAt, end - insertAt, "", ...block, ...tail);
      at = insertAt + block.length;
    }
    created = true;
  }
  at = addFeatureRowOf(root, lines, at);
  fs.writeFileSync(res.vcAbs, lines.join(vc.eol));
  return {
    ok: true,
    vcFile: res.vcFile,
    item: cleanItem,
    line: at + 1,
    heading,
    created,
    warnings: [],
    message: `added "${cleanItem}" to ${res.vcFile} under ### ${heading}${created ? " (new table)" : ""} (line ${at + 1})`,
  };
}
