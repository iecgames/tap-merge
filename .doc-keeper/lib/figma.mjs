// Pure-Markdown Figma frame exporter (`FIGMA_TOKEN=... cli.mjs export-figma [<slug>] [--scale 2]`):
// Scans Markdown docs under docs/features/ (recursive: group folders, ab/; not history/) and docs/art/ for:
//   <!-- figma: https://www.figma.com/design/<fileKey>/...?node-id=12-34 -->
//   ![caption](../img/<slug>/name.png)
// Calls Figma REST API (/v1/images/<fileKey>) and writes PNGs to the referenced relative paths.
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.mjs";
import { loadSchema } from "./schema.mjs";

const FIGMA_KEY = /figma\.com\/(?:design|file)\/([0-9a-zA-Z]+)/;
const FIGMA_NODE = /node-id=([0-9]+[-:][0-9]+)/;
const PAIR_RE = /<!--\s*figma:\s*(https?:\/\/[^\s]+)\s*-->\s*\r?\n\s*!\[[^\]]*\]\(([^)\s]+)\)/g;

/** Markdown files under `dir` (recursive; `history/` folders skipped), as repo-relative posix paths. */
function walkMd(root, rel) {
  const out = [];
  let entries = [];
  try {
    entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.isDirectory() && e.name !== "history" && e.name !== ".git") out.push(...walkMd(root, `${rel}/${e.name}`));
    else if (e.isFile() && e.name.endsWith(".md")) out.push(`${rel}/${e.name}`);
  }
  return out.sort();
}

/** Finds all Figma image declarations across feature (group folders and A/B variants included) and art Markdown docs. */
export function findFigmaImages(root, cfg = loadConfig(root), { slug = null } = {}) {
  const schema = loadSchema(root, cfg);
  const dirs = [schema.types?.feature?.dir ?? "features", schema.types?.art?.dir ?? "art"];
  const items = [];
  for (const d of dirs) {
    for (const fileRel of walkMd(root, `${cfg.docsDir}/${d}`)) {
      if (slug && path.posix.basename(fileRel) !== `${slug.replace(/\.md$/, "")}.md`) continue;
      const absDir = path.dirname(path.join(root, fileRel));
      const text = fs.readFileSync(path.join(root, fileRel), "utf8");
      for (const m of text.matchAll(PAIR_RE)) {
        const url = m[1];
        const imgRel = m[2].split("#")[0].split("?")[0];
        const key = FIGMA_KEY.exec(url)?.[1];
        const nodeRaw = FIGMA_NODE.exec(decodeURIComponent(url))?.[1];
        if (!key || !nodeRaw) continue;
        const node = nodeRaw.replace("-", ":");
        const outAbs = path.resolve(absDir, imgRel);
        items.push({ doc: fileRel, url, key, node, outAbs, outRel: path.relative(root, outAbs).split(path.sep).join("/") });
      }
    }
  }
  return items;
}

/** Downloads all matched Figma frames via Figma REST API. */
export async function exportFigmaImages(root, cfg = loadConfig(root), { slug = null, scale = 2, token = process.env.FIGMA_TOKEN, fetchImpl = fetch } = {}) {
  const items = findFigmaImages(root, cfg, { slug });
  if (!items.length) return { ok: true, exported: [], errors: [], message: "no <!-- figma: ... --> image pairs found" };
  if (!token) return { ok: false, exported: [], errors: ["FIGMA_TOKEN is not set (Figma > Settings > Security > Personal access tokens)"], message: "missing FIGMA_TOKEN" };

  const byFile = new Map();
  for (const it of items) {
    if (!byFile.has(it.key)) byFile.set(it.key, []);
    byFile.get(it.key).push(it);
  }

  const exported = [];
  const errors = [];
  for (const [key, list] of byFile) {
    const ids = [...new Set(list.map((i) => i.node))].join(",");
    const api = `https://api.figma.com/v1/images/${key}?ids=${encodeURIComponent(ids)}&format=png&scale=${scale}`;
    const res = await fetchImpl(api, { headers: { "X-Figma-Token": token } });
    if (!res.ok) {
      errors.push(`Figma API ${res.status} for file ${key}`);
      continue;
    }
    const json = await res.json();
    if (json.err) {
      errors.push(`Figma error for file ${key}: ${json.err}`);
      continue;
    }
    for (const it of list) {
      const imgUrl = json.images?.[it.node];
      if (!imgUrl) {
        errors.push(`${it.doc}: node ${it.node} could not be rendered`);
        continue;
      }
      const imgRes = await fetchImpl(imgUrl);
      if (!imgRes.ok) {
        errors.push(`${it.doc}: failed to download PNG for node ${it.node} (${imgRes.status})`);
        continue;
      }
      const buf = Buffer.from(await imgRes.arrayBuffer());
      fs.mkdirSync(path.dirname(it.outAbs), { recursive: true });
      fs.writeFileSync(it.outAbs, buf);
      exported.push({ doc: it.doc, node: it.node, file: it.outRel, bytes: buf.length });
    }
  }
  return {
    ok: errors.length === 0,
    exported,
    errors,
    message: `exported ${exported.length} Figma image(s)${errors.length ? ` (${errors.length} error(s))` : ""}`,
  };
}
