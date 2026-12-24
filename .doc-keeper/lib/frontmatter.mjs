// Doc front matter: a small YAML subset between "---" lines (scalars, quoted strings, [inline] and "- block" lists,
// # comments). parse() keeps the key order; serialize() writes it back. CRLF input is read as LF.

const BOM = new RegExp(`^${String.fromCharCode(0xfeff)}`);

const unquote = (v) => {
  v = v.trim();
  if (v.startsWith('"') && v.endsWith('"') && v.length >= 2) {
    try {
      return JSON.parse(v);
    } catch {
      return v.slice(1, -1);
    }
  }
  if (v.startsWith("'") && v.endsWith("'") && v.length >= 2) return v.slice(1, -1).replace(/''/g, "'");
  return v;
};

/** Removes a trailing " # comment" outside quotes. */
function stripComment(v) {
  let q = null;
  for (let i = 0; i < v.length; i++) {
    const c = v[i];
    if (q) {
      if (c === q) q = null;
    } else if (c === '"' || c === "'") q = c;
    else if (c === "#" && (i === 0 || /\s/.test(v[i - 1]))) return v.slice(0, i).trimEnd();
  }
  return v;
}

/** Splits "a, 'b, c', d" on commas outside quotes. */
function splitFlow(s) {
  const out = [];
  let q = null;
  let cur = "";
  for (const c of s) {
    if (q) {
      if (c === q) q = null;
      cur += c;
    } else if (c === '"' || c === "'") {
      q = c;
      cur += c;
    } else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out.map(unquote).filter((x) => x !== "");
}

function scalar(raw) {
  const v = stripComment(raw).trim();
  if (v.startsWith("[") && v.endsWith("]")) return splitFlow(v.slice(1, -1));
  if (v === "" || v === "~" || v === "null") return null;
  return unquote(v);
}

/** { data, body, hasFrontMatter }. Text without front matter gives data {} and the whole text as body. */
export function parse(text) {
  const src = String(text ?? "").replace(BOM, "").replace(/\r\n/g, "\n");
  const m = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(src);
  if (!m) return { data: {}, body: src, hasFrontMatter: false };
  const data = {};
  let listKey = null;
  for (const line of m[1].split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const item = /^\s+-\s*(.*)$/.exec(line) ?? (listKey ? /^-\s*(.*)$/.exec(line) : null);
    if (item && listKey) {
      const v = scalar(item[1]);
      if (v !== null) data[listKey].push(v);
      continue;
    }
    const kv = /^([A-Za-z_][\w-]*)\s*:(.*)$/.exec(line);
    if (!kv) continue;
    const value = stripComment(kv[2]).trim();
    if (value === "") {
      data[kv[1]] = [];
      listKey = kv[1];
    } else {
      data[kv[1]] = scalar(kv[2]);
      listKey = null;
    }
  }
  for (const [k, v] of Object.entries(data)) if (Array.isArray(v) && !v.length && !m[1].includes(`${k}: []`)) data[k] = null;
  return { data, body: src.slice(m[0].length), hasFrontMatter: true };
}

const plain = (s) => /^[\w./@][\w./@*?\- ]*$/.test(s) && !/\s$/.test(s) && !/^(true|false|null|~|yes|no)$/i.test(s);
const fmt = (v) => (plain(String(v)) ? String(v) : JSON.stringify(String(v)));

/** Front matter text (with the --- lines) for data; null values are left out. */
export function serialize(data) {
  const lines = ["---"];
  for (const [k, v] of Object.entries(data)) {
    if (v === null || v === undefined) continue;
    if (Array.isArray(v)) lines.push(`${k}: [${v.map(fmt).join(", ")}]`);
    else lines.push(`${k}: ${fmt(v)}`);
  }
  lines.push("---");
  return lines.join("\n") + "\n";
}

/** The text with front matter fields updated (null removes a field); other fields and the body are kept. */
export function update(text, fields) {
  const { data, body, hasFrontMatter } = parse(text);
  const next = { ...data };
  for (const [k, v] of Object.entries(fields)) {
    if (v === null || v === undefined) delete next[k];
    else next[k] = v;
  }
  return serialize(next) + (hasFrontMatter ? body : `\n${body}`);
}
