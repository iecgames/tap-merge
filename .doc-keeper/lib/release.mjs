// Release suggestions: when a docs version should be tagged or started. Suggestions only: nothing here tags, pushes or
// changes a file. Shown by the session-start notice (once per key), `vc-status`, `vc-check` (warnings) and the pre-push
// job log. Errors never fail a command (the result is then empty).
//   1. the project version (ProjectSettings.asset bundleVersion, or doc-keeper.json versionFile + versionPattern) is newer
//      than the Version Control build -> `vc-new <next vN> --build <bundle> --push`
//   2. a code tag v<B> / <B> / release/<B> dated on or after the first docs commit, B <= the VC build, no docs/<B>-* tag
//      -> `vc-tag <B> --at <tag date> --push`
//   3. every part of every row is done / verified / na and the current build has no tag -> release it with vc-new
//   4. the VC build moved past a build that has no tag -> `vc-tag <prev> <commit> --push`
// Git data (build history, first docs commit date) is cached in the state dir, keyed by the docs ref sha + a hash of the
// tag list; cases 1 and 3 are computed fresh on each call.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.mjs";
import { parse } from "./frontmatter.mjs";
import { projectSettingsFiles } from "./game-info.mjs";
import { cleanEnv, git, revParse } from "./git.mjs";
import { concludeChecks, concludeCommand, openQaRuns } from "./qa-runs.mjs";
import { readJson, stateDir, writeJsonAtomic } from "./state.mjs";
import { VC_PARTS, cmpBuild, listVcDocs, parseVcTable, toDmy, vcVersionOf, verNum } from "./vc.mjs";
import { buildHistory, parseDocsTag } from "./versions.mjs";
import { docsGitPath, docsRef } from "./worktree.mjs";

const genv = () => ({ env: cleanEnv() });

/** The project's version: `versionFile` (+ `versionPattern`, group 1) of doc-keeper.json, else Unity `bundleVersion`; or null. */
export function projectVersion(root, cfg = loadConfig(root)) {
  if (typeof cfg.versionFile === "string" && cfg.versionFile.trim()) {
    try {
      const text = fs.readFileSync(path.join(root, cfg.versionFile), "utf8");
      const re = typeof cfg.versionPattern === "string" && cfg.versionPattern ? new RegExp(cfg.versionPattern, "m") : /(\d+(?:\.\d+)+)/;
      const m = re.exec(text);
      return m ? (m[1] ?? m[0]).trim() : null;
    } catch {
      return null;
    }
  }
  for (const file of projectSettingsFiles(root)) {
    const m = /^ {2}bundleVersion:\s*(\S+)/m.exec(fs.readFileSync(file, "utf8"));
    if (m) return m[1];
  }
  return null;
}

/** The next release doc version: `v10` -> `v20` (the next ten). */
export const nextDocVer = (v) => `v${(Math.floor(Math.max(verNum(v), 0) / 10) + 1) * 10}`;

/** Tags with their dates (one for-each-ref), and the cached git history keyed by docs ref sha + tag list hash. */
function gitData(root, cfg) {
  const tagOut = git(root, ["for-each-ref", "--format=%(refname:short) %(creatordate:short)", "refs/tags"], genv()).out;
  const tags = tagOut
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [name, date] = l.trim().split(/\s+/);
      return { name, date: date ?? "" };
    });
  const ref = docsRef(root, cfg);
  const sha = revParse(root, ref, genv()) ?? "";
  const key = `${sha}:${crypto.createHash("sha1").update(tagOut).digest("hex")}`;
  const file = path.join(stateDir(root), "release-cache.json");
  const cached = readJson(file);
  if (cached?.key === key) return { tags, ...cached.data };
  let firstDate = null;
  if (sha) {
    const pathspec = docsGitPath(cfg, cfg.docsDir);
    const first = git(root, ["log", "--reverse", "--format=%cs", ref, "--", pathspec], genv()).out.split(/\r?\n/)[0];
    firstDate = first || null;
  }
  const data = { firstDate, history: sha ? buildHistory(root, cfg) : [] };
  try {
    writeJsonAtomic(file, { key, data });
  } catch {}
  return { tags, ...data };
}

const CODE_TAG = /^(?:v|release\/)?(\d+(?:\.\d+)+)$/i;

/**
 * Suggestions (never acts): [{ key, kind: "conclude-qa" | "start" | "code-tag" | "complete" | "untagged-build", message, command }].
 * Empty when there is no Version Control file or anything fails.
 */
export function releaseSuggestions(root, cfg = loadConfig(root)) {
  const conclude = concludeSuggestions(root, cfg);
  try {
    const file = listVcDocs(root, cfg)[0];
    if (!file) return conclude;
    const text = fs.readFileSync(path.join(root, file), "utf8");
    const { build, docVer } = vcVersionOf(text);
    const rows = parseVcTable(parse(text).body);
    const g = gitData(root, cfg);
    const docsTagged = (b) => g.tags.some((t) => parseDocsTag(t.name)?.build === b);
    const current = build && docVer ? `${build}-${docVer}` : null;
    const out = [...conclude];

    // 1. the project version is ahead of the Version Control build
    const pv = projectVersion(root, cfg);
    if (pv && build && cmpBuild(pv, build) > 0) {
      const command = `vc-new ${nextDocVer(docVer)} --build ${pv} --push`;
      out.push({ key: `start:${pv}`, kind: "start", command, message: `start ${pv}: \`${command}\`${current && !docsTagged(build) ? ` (tags docs/${current})` : ""}` });
    }

    // 4. builds the Version Control moved past without a tag
    const untagged = new Set();
    for (const seg of g.history) {
      if (seg.build === build || !seg.lastSha || docsTagged(seg.build) || untagged.has(seg.build)) continue;
      untagged.add(seg.build);
      const command = `vc-tag ${seg.build} ${seg.lastSha.slice(0, 12)} --push`;
      out.push({ key: `untagged:${seg.build}`, kind: "untagged-build", command, message: `build ${seg.build} has no docs tag: \`${command}\`` });
    }

    // 2. code release tags without a docs tag
    const seen = new Set();
    for (const t of g.tags) {
      if (t.name.startsWith("docs/")) continue;
      const m = CODE_TAG.exec(t.name);
      if (!m || !t.date || !g.firstDate || !build) continue;
      const b = m[1];
      if (seen.has(b) || untagged.has(b) || t.date < g.firstDate || cmpBuild(b, build) > 0 || docsTagged(b)) continue;
      seen.add(b);
      const command = `vc-tag ${b} --at ${toDmy(t.date)} --push`;
      out.push({ key: `code-tag:${b}`, kind: "code-tag", command, message: `tag docs for ${b} (code tag ${t.name}, ${toDmy(t.date)}): \`${command}\`` });
    }

    // 3. everything done for the current build
    const finished = (s) => !s || s === "done" || s === "verified" || s === "na";
    if (build && rows.length && rows.every((r) => VC_PARTS.every((p) => finished(r[p]))) && rows.some((r) => VC_PARTS.some((p) => r[p] === "done" || r[p] === "verified")) && !docsTagged(build)) {
      const command = `vc-new ${nextDocVer(docVer)} --build <next build> --push`;
      out.push({ key: `complete:${current}`, kind: "complete", command, message: `${build} looks complete: release it with \`${command}\` (tags docs/${current})` });
    }
    return out;
  } catch {
    return conclude;
  }
}

/** One `conclude-qa` suggestion per open QA run that a newer build, a new docs version or its age has overtaken (placed first). */
function concludeSuggestions(root, cfg) {
  try {
    const out = [];
    for (const run of openQaRuns(root, cfg)) {
      const checks = concludeChecks(root, cfg, run);
      if (!checks.length) continue;
      const command = concludeCommand(run);
      out.push({
        key: `conclude:${run.rel}:${checks[0].kind}`,
        kind: "conclude-qa",
        command,
        message: `QA run ${run.rel} is still open (${checks.map((c) => c.text).join("; ")}): conclude it with \`${command}\` (qa-runner)`,
      });
    }
    return out;
  } catch {
    return [];
  }
}

/** The suggestions as vc-check warnings (`untagged-build` for case 4, else `release-suggestion`). */
export function releaseWarnings(root, cfg = loadConfig(root)) {
  return releaseSuggestions(root, cfg).map((s) => ({ kind: s.kind === "untagged-build" ? "untagged-build" : "release-suggestion", message: s.message }));
}
