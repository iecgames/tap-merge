// The glob syntax of doc `code`, `units` and `unitsExclude`: repo-relative paths with `*`, `**` and `?` only.
// `*` and `?` stay inside one path segment; a `**` segment matches any number of segments (zero included).

/** Why a glob is refused, or null when it is fine. */
export function globError(glob) {
  if (typeof glob !== "string" || !glob.trim()) return "empty glob";
  if (/[{}[\]!\\]/.test(glob)) return `"${glob}": only *, ** and ? are allowed (no braces, classes, ! or backslashes)`;
  if (glob.startsWith("/") || /^[A-Za-z]:/.test(glob)) return `"${glob}": use a path relative to the repo root`;
  if (glob.split("/").some((s) => s === ".." || s === ".")) return `"${glob}": no . or .. segments`;
  if (/\*\*[^/]|[^/]\*\*/.test(glob)) return `"${glob}": ** must be a whole path segment`;
  return null;
}

const esc = (s) => s.replace(/[.+^${}()|[\]\\]/g, "\\$&");
const segment = (s) => esc(s).replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]");

/** A RegExp matching whole repo-relative paths. */
export function globToRegExp(glob) {
  const parts = glob.replace(/\/+$/, "/**").split("/");
  let re = "";
  parts.forEach((part, i) => {
    const last = i === parts.length - 1;
    if (part === "**") re += last ? ".*" : "(?:[^/]+/)*";
    else re += segment(part) + (last ? "" : "/");
  });
  return new RegExp(`^${re}$`);
}

/** A predicate: does a path match any of the globs? */
export function matcher(globs) {
  const res = (globs ?? []).filter((g) => typeof g === "string" && g).map(globToRegExp);
  return (p) => res.some((re) => re.test(p));
}

/** The files matching any of the globs. */
export const matchFiles = (files, globs) => {
  const m = matcher(globs);
  return files.filter(m);
};

/** .graphifyignore / .gitignore style lines as globs ("Library/" -> "**\/Library/**"). */
export function ignoreLinesToGlobs(text) {
  const globs = [];
  for (let line of String(text ?? "").split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith("#") || line.startsWith("!") || /[{}[\]\\]/.test(line)) continue;
    const anchored = line.startsWith("/") || line.replace(/\/$/, "").includes("/");
    const body = line.replace(/^\/+/, "").replace(/\/+$/, "");
    if (!body) continue;
    const prefix = anchored ? "" : "**/";
    globs.push(`${prefix}${body}/**`);
    if (!line.endsWith("/")) globs.push(`${prefix}${body}`);
  }
  return globs;
}
