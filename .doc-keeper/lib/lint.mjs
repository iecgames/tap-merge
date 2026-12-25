// Schema-driven documentation linter (`cli.mjs lint [--json]`):
// Checks every non-generated .md file under docs/ against kit/schema.json (plus repo overrides):
// - YAML front matter presence & required fields per `type`
// - Valid `type` and `status` values
// - Valid `code:` globs (and non-empty for `codeBound` types)
// - `superseded_by` when `status: obsolete`
// - Broken relative Markdown links and `links:` front matter entries
// - Relative Markdown links that leave docs/ (warning in worktree mode: they do not resolve on the docs branch on GitHub)
// - Valid discipline status cells in `version-control` progress tables, and their Feature Status table (vc-feature.mjs)
import fs from "node:fs";
import path from "node:path";
import { isGenerated, loadConfig } from "./config.mjs";
import { parse } from "./frontmatter.mjs";
import { globError } from "./glob.mjs";
import { loadSchema } from "./schema.mjs";
import { VC_PARTS } from "./vc.mjs";
import { buildIndex, checkFeatureStatus } from "./vc-feature.mjs";

const toPosix = (p) => p.split(path.sep).join("/");

/** True when `target` lies outside `docsRoot` (resolved absolute paths; no string-prefix checks). */
function isOutside(docsRoot, target) {
  const r = path.relative(docsRoot, target);
  return r === ".." || r.startsWith(".." + path.sep) || path.isAbsolute(r);
}
const asList = (v) => (Array.isArray(v) ? v : typeof v === "string" && v ? [v] : []).map(String);

function walkMd(root, dir) {
  const out = [];
  const visit = (abs) => {
    let entries = [];
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === ".git") continue;
      const p = path.join(abs, e.name);
      if (e.isDirectory()) visit(p);
      else if (e.isFile() && e.name.endsWith(".md")) out.push(toPosix(path.relative(root, p)));
    }
  };
  visit(path.join(root, dir));
  return out.sort();
}

/** Extracts relative file links from Markdown body (skipping fenced code blocks and URLs/anchors). */
export function extractRelativeLinks(body) {
  const stripped = body.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
  const links = [];
  const re = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  for (const m of stripped.matchAll(re)) {
    const raw = m[1].trim();
    if (!raw || /^(?:https?:|mailto:|tel:|data:|#)/i.test(raw)) continue;
    const clean = raw.split("#")[0].split("?")[0];
    if (clean) links.push(clean);
  }
  return links;
}

/** Validates discipline status columns (VC_PARTS: GD, Art, Dev, QA) in Markdown tables of version-control docs; a legacy PO column is ignored. */
function checkVersionControlTables(body, validStatuses, rel, errors) {
  const allowed = new Set(validStatuses.map((s) => s.toLowerCase()));
  const lines = body.split(/\r?\n/);
  const DISCIPLINES = new Set(VC_PARTS);
  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i].trim();
    if (!line.startsWith("|") || !lines[i + 1].trim().startsWith("|")) continue;
    const sep = lines[i + 1].trim();
    if (!/^\|[\s:|-]+\|$/.test(sep)) continue;
    const headers = line.slice(1, -1).split("|").map((h) => h.trim().toLowerCase());
    const cols = headers.map((h, idx) => (DISCIPLINES.has(h) ? { idx, name: h.toUpperCase() } : null)).filter(Boolean);
    if (!cols.length) continue;
    for (let r = i + 2; r < lines.length; r++) {
      const row = lines[r].trim();
      if (!row.startsWith("|")) break;
      const cells = row.slice(1, -1).split("|").map((c) => c.trim());
      for (const col of cols) {
        // A part cell is `status[ · PIC[ · dd/mm/yyyy]]`: the status is the first part
        const val = (cells[col.idx] ?? "").replace(/`/g, "").split("·")[0].trim().toLowerCase();
        if (!val || val === "-" || val === "—") continue;
        if (!allowed.has(val)) {
          errors.push({ file: rel, message: `line ${r + 1}: invalid ${col.name} status "${val}" (expected one of: ${validStatuses.join(", ")})` });
        }
      }
    }
  }
}

/** Lints all docs under `cfg.docsDir`. Returns { ok, checked, errors, warnings }. */
export function lintDocs(root, cfg = loadConfig(root)) {
  const schema = loadSchema(root, cfg);
  const files = walkMd(root, cfg.docsDir).filter((rel) => !isGenerated(cfg, rel));
  const errors = [];
  const warnings = [];
  const docsRoot = path.resolve(root, cfg.docsDir);
  const builds = buildIndex(root);

  for (const rel of files) {
    const abs = path.join(root, rel);
    const text = fs.readFileSync(abs, "utf8");
    const { data, body, hasFrontMatter } = parse(text);
    if (!hasFrontMatter) {
      errors.push({ file: rel, message: "missing YAML front matter" });
      continue;
    }

    const type = String(data.type ?? "").trim();
    const spec = schema.types[type];
    if (!type) {
      errors.push({ file: rel, message: `missing front matter "type" (available: ${Object.keys(schema.types).join(", ")})` });
    } else if (!spec) {
      errors.push({ file: rel, message: `unknown doc type "${type}" (available: ${Object.keys(schema.types).join(", ")})` });
    }

    const status = String(data.status ?? "").trim();
    if (!status) {
      errors.push({ file: rel, message: `missing front matter "status" (expected: ${schema.statuses.join(", ")})` });
    } else if (!schema.statuses.includes(status)) {
      errors.push({ file: rel, message: `invalid status "${status}" (expected: ${schema.statuses.join(", ")})` });
    }

    if (spec) {
      for (const req of spec.required ?? []) {
        const val = data[req];
        const empty = val === undefined || val === null || val === "" || (Array.isArray(val) && val.length === 0);
        if (empty) {
          if (req === "code" && status === "obsolete") continue;
          errors.push({ file: rel, message: `missing required front matter "${req}" for type "${type}"` });
        }
      }
    }

    const globs = asList(data.code);
    for (const g of globs) {
      const err = globError(g);
      if (err) errors.push({ file: rel, message: `invalid code glob "${g}": ${err}` });
    }

    for (const g of asList(data.source_code)) {
      const err = globError(g);
      if (err) warnings.push({ file: rel, message: `invalid source_code glob "${g}": ${err}` });
    }

    if (status === "obsolete" && !data.superseded_by) {
      warnings.push({ file: rel, message: 'status is "obsolete" without superseded_by' });
    }

    // Check front matter links
    for (const link of asList(data.links)) {
      const target = path.resolve(root, link);
      if (!fs.existsSync(target)) errors.push({ file: rel, message: `broken front matter link: ${link}` });
    }

    // Check relative Markdown links
    const dir = path.dirname(abs);
    for (const link of extractRelativeLinks(body)) {
      let p = link;
      try {
        p = decodeURI(link);
      } catch {}
      const target = path.resolve(dir, p);
      if (!fs.existsSync(target)) errors.push({ file: rel, message: `broken relative link: ${link}` });
      if (cfg.docsBranch && isOutside(docsRoot, target)) {
        warnings.push({ file: rel, message: `link leaves ${cfg.docsDir}/ and will not resolve on the "${cfg.docsBranch}" branch (GitHub): ${link}` });
      }
    }

    if (type === "version-control" && schema.checklistStatuses?.length) {
      checkVersionControlTables(body, schema.checklistStatuses, rel, errors);
    }
    if (type === "version-control") {
      const feature = checkFeatureStatus(root, body.split(/\r?\n/), { builds });
      errors.push(...feature.issues.map((i) => ({ file: rel, message: i.message })));
      warnings.push(...feature.warnings.map((w) => ({ file: rel, message: w.message })));
    }
  }

  return { ok: errors.length === 0, checked: files.length, errors, warnings };
}
