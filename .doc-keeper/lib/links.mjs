// Shared relative-link rewriter for files that move (migrate, restructure, new-version history/AB copies).
// Rewrites the URL part of relative Markdown links (outside fenced and inline code) and front matter `links:` so they
// keep pointing at the same targets after a file moves and/or its targets move (`map`: old repo path -> new repo path).
import fs from "node:fs";
import path from "node:path";
import { parse, update } from "./frontmatter.mjs";

const LINK_RE = /(!?\[[^\]]*\]\()([^)\s]+)((?:\s+"[^"]*")?\))/g; // same links as lint.mjs extractRelativeLinks
const NOT_RELATIVE = /^(?:[a-z][a-z0-9+.-]*:|\/|#)/i;
const FRONT_MATTER = /^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;

/**
 * (url) => new url or null (leave as is) for the links of the file that moves from -> to; `map` is old path -> new path.
 * With `dirLinks`, folder links (trailing `/` or an existing folder) are recomputed too, keeping a trailing `/`.
 */
export function linkRewriter(root, from, to, map, { dirLinks = false } = {}) {
  const oldDir = path.posix.dirname(from);
  const newDir = path.posix.dirname(to);
  const isDir = (p) => {
    try {
      return fs.statSync(path.join(root, p)).isDirectory();
    } catch {
      return false;
    }
  };
  return (url) => {
    if (NOT_RELATIVE.test(url)) return null;
    const cut = url.search(/[#?]/);
    const rawPath = cut < 0 ? url : url.slice(0, cut);
    if (!rawPath) return null;
    const slash = rawPath.endsWith("/");
    if (slash && !dirLinks) return null;
    let p;
    try {
      p = decodeURI(rawPath);
    } catch {
      return null;
    }
    if (/%[0-9a-f]{2}/i.test(p)) return null; // a reserved escape (%23, %3F, ...) that decodeURI kept: cannot round-trip
    const oldTarget = path.posix.join(oldDir, p).replace(/\/+$/, "") || ".";
    if (oldTarget === ".." || oldTarget.startsWith("../")) return null;
    const folder = slash || isDir(oldTarget);
    if (folder && !dirLinks) return null;
    const newTarget = map.get(oldTarget) ?? oldTarget;
    if (newTarget === oldTarget && newDir === oldDir) return null;
    const rel = (path.posix.relative(newDir, newTarget) || ".") + (slash ? "/" : ""); // own folder: "./" or ".", never "/" or ""
    const same = path.posix.normalize(p);
    if (rel === same || (slash && rel === `${same.replace(/\/+$/, "")}/`)) return null; // same relative path: keep the original bytes
    const out = rawPath.includes("%") ? encodeURI(rel).replace(/\(/g, "%28").replace(/\)/g, "%29") : rel;
    return out + (cut < 0 ? "" : url.slice(cut));
  };
}

/** Rewrites the relative links of Markdown text outside fenced and inline code (only the URL part of each link). */
export function rewriteLinks(text, mapUrl) {
  return text
    .split(/(```[\s\S]*?```)/)
    .map((seg, i) => {
      if (i % 2) return seg;
      const spans = [...seg.matchAll(/`[^`\n]*`/g)].map((m) => [m.index, m.index + m[0].length]);
      return seg.replace(LINK_RE, (m, pre, url, post, at) => {
        if (spans.some(([a, b]) => at >= a && at < b)) return m;
        const next = mapUrl(url);
        return next === null ? m : pre + next + post;
      });
    })
    .join("");
}

/**
 * Content of a .md file moving `move.from` -> `move.to` (equal when it stays) with body links and front matter
 * `links:` following the old -> new path map. Options: `{ dirLinks }` (see linkRewriter).
 */
export function rewriteContent(root, move, map, opts = {}) {
  const head = FRONT_MATTER.exec(move.content)?.[0] ?? "";
  const mapUrl = linkRewriter(root, move.from, move.to, map, opts);
  let out = head + rewriteLinks(move.content.slice(head.length), mapUrl);
  if (head) {
    const { data } = parse(out);
    const links = Array.isArray(data.links) ? data.links : data.links ? [data.links] : [];
    const next = links.map((l) => map.get(path.posix.normalize(String(l))) ?? l);
    if (next.some((l, i) => l !== links[i])) out = update(out, { links: next });
  }
  return out;
}
