// Pure-Markdown feature doc version bumper (`cli.mjs new-version <slug> <vN> [--build <x.y.z>] [--ab]`):
// - Finds the doc by slug anywhere under `docs/features/` (group or item folders) and bumps it in place: strips old
//   `==...==` highlights, bumps `doc_version` (and optional `build_version`), sets `status: draft`, and resets the summary
//   heading. No `history/` copy is written (old versions live in the `docs/<build>-<docVer>` git tags; existing
//   `history/` files are left alone).
// - `--ab`: creates the A/B variant `<that doc's folder>/ab/<slug>-<vN>.md` (inside the item folder when the doc is in one) (`doc_version: vN`, `ab_of: <baseline version>`),
//   leaves the baseline untouched and appends an `AB Test` row to the latest Version Control file.
// AB copies go through the shared link rewriter so their relative links still resolve.
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.mjs";
import { parse, update } from "./frontmatter.mjs";
import { rewriteContent } from "./links.mjs";
import { cleanSlug, findFeatureDoc, titleFromSlug } from "./schema.mjs";
import { addVcItem, listVcDocs } from "./vc.mjs";

const normVer = (v) => {
  const s = String(v ?? "").trim();
  if (!s) return "";
  return /^v/i.test(s) ? `v${s.slice(1)}` : `v${s}`;
};

/** Writes a copy of `rel`'s text at `copyRel` with its relative links rewritten for the new folder. */
function writeCopy(root, rel, copyRel, text) {
  const out = rewriteContent(root, { from: rel, to: copyRel, content: text }, new Map(), { dirLinks: true });
  fs.mkdirSync(path.dirname(path.join(root, copyRel)), { recursive: true });
  fs.writeFileSync(path.join(root, copyRel), out);
}

/** Recombines updated front matter text `next` with a new body. */
function withBody(next, body) {
  const fmEnd = next.indexOf("\n---", 3);
  const head = fmEnd >= 0 ? next.slice(0, next.indexOf("\n", fmEnd + 1) + 1) : "";
  return head ? `${head}\n${body.replace(/^\n+/, "")}` : body;
}

/**
 * Bumps a Markdown feature doc to a new `doc_version` (e.g. `v10` -> `v20`), or with `ab` creates an A/B variant.
 * Returns { ok, file, archived | variant, fromVersion, toVersion, warnings, message }.
 */
export function bumpFeatureVersion(root, cfg = loadConfig(root), rawSlug, rawVersion, { buildVersion = null, ab = false, date = new Date().toISOString().slice(0, 10) } = {}) {
  const slug = cleanSlug(rawSlug);
  const nextVer = normVer(rawVersion);
  if (!slug || !nextVer || !/^v[0-9A-Za-z._-]+$/.test(nextVer)) {
    return { ok: false, message: "usage: new-version <slug> <vN> [--build <x.y.z>] [--ab]" };
  }
  const found = findFeatureDoc(root, cfg, slug);
  if (!found.ok) return { ok: false, message: found.error };
  const rel = found.rel;
  const abs = found.abs;
  const dir = path.posix.dirname(rel);

  const raw = fs.readFileSync(abs, "utf8");
  const { data, hasFrontMatter } = parse(raw);
  if (!hasFrontMatter) return { ok: false, message: `${rel} has no YAML front matter` };

  const oldVer = normVer(data.doc_version || "v0");
  if (oldVer === nextVer) return { ok: false, message: `${rel} is already at ${nextVer}` };

  if (ab) return createAbVariant(root, cfg, { slug, rel, dir, raw, data, oldVer, nextVer, buildVersion, date });

  // Strip old ==highlight== markers from body and update headings/metadata line
  const updates = { doc_version: nextVer, status: "draft" };
  if (buildVersion) updates.build_version = String(buildVersion);
  const next = update(raw, updates);
  const body = parse(next)
    .body.replace(/==([^=\n]+)==/g, "$1")
    .replace(/^## Summary of Changes\b.*$/m, `## Summary of Changes (${nextVer})`)
    .replace(/^- \*\*Doc version:\*\* .*$/m, `- **Doc version:** \`${nextVer}\` (cloned from \`${oldVer}\` on ${date}${buildVersion ? `; build \`${buildVersion}\`` : ""})`);
  fs.writeFileSync(abs, withBody(next, body));

  return {
    ok: true,
    file: rel,
    archived: null,
    fromVersion: oldVer,
    toVersion: nextVer,
    warnings: [],
    message: `${rel}: ${oldVer} -> ${nextVer} (bumped in place; old ==highlights== cleared; the previous version stays in its docs/<build>-<docVer> tag)`,
  };
}

/** `new-version --ab`: the A/B variant file next to the baseline (in `ab/`) plus an `AB Test · <vN>` block row in the VC file. */
function createAbVariant(root, cfg, { slug, rel, dir, raw, data, oldVer, nextVer, buildVersion, date }) {
  const variantRel = `${dir}/ab/${slug}-${nextVer}.md`;
  if (fs.existsSync(path.join(root, variantRel))) return { ok: false, message: `${variantRel} already exists` };

  const updates = { doc_version: nextVer, ab_of: oldVer, status: "draft" };
  if (buildVersion) updates.build_version = String(buildVersion);
  const next = update(raw, updates);
  const body = parse(next)
    .body.replace(/^- \*\*Doc version:\*\* .*$/m, `- **Doc version:** \`${nextVer}\` (A/B variant of \`${oldVer}\`, created ${date})`)
    .replace(/^## Summary of Changes\b.*$/m, `## Summary of Changes (${nextVer})`);
  writeCopy(root, rel, variantRel, withBody(next, body));

  const warnings = [];
  const vcFile = listVcDocs(root, cfg)[0];
  let row = null;
  if (!vcFile) {
    warnings.push("no Version Control file found: add the AB Test row yourself (vc-new <vN> --build <x.y.z>)");
  } else {
    const vcDir = path.posix.dirname(vcFile);
    const title = String(data.title || titleFromSlug(slug)).trim();
    const r = addVcItem(root, cfg, {
      file: vcFile,
      group: "AB Test",
      subGroup: nextVer,
      item: `${title} ${nextVer}`,
      change: "A/B test",
      doc: path.posix.relative(vcDir, variantRel),
      docVer: nextVer,
      notes: `A/B of ${oldVer}`,
      lenient: true,
    });
    if (r.ok) {
      row = { vcFile, line: r.line };
      warnings.push(...(r.warnings ?? []));
    } else warnings.push(`AB Test row not added: ${r.error}`);
  }

  return {
    ok: true,
    file: rel,
    variant: variantRel,
    vcRow: row,
    fromVersion: oldVer,
    toVersion: nextVer,
    warnings,
    message: `${variantRel}: A/B variant ${nextVer} of ${rel} (${oldVer}, untouched)${row ? `; AB Test row added to ${row.vcFile}` : ""}`,
  };
}
