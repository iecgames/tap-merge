// Open QA runs (`docs/qa/runs/*.md` with `status: draft`) and why one should be concluded. doc-keeper only reminds:
// the run is concluded by `qa-runner conclude` (never imported or run from here). Nothing here throws.
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.mjs";
import { parse } from "./frontmatter.mjs";
import { cleanEnv, git } from "./git.mjs";
import { readJson } from "./state.mjs";
import { cmpBuild, listVcDocs, vcVersionOf } from "./vc.mjs";

const DAY = 86400000;
export const DEFAULT_CONCLUDE_AFTER_DAYS = 14;
const genv = () => ({ env: cleanEnv() });

/** The command that concludes a run (shown in notices and suggestions). */
export const concludeCommand = (run) => `qa-runner.bat conclude . --version ${run.version} --platform ${run.platform} --push`;

/** Open (draft) QA runs: `{ rel, version, platform, codeCommit, date, ageDays, unchecked }`. Empty list on any error. */
export function openQaRuns(root, cfg = loadConfig(root), { now = Date.now() } = {}) {
  try {
    const dir = path.join(root, cfg.docsDir, "qa", "runs");
    const runs = [];
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".md")).sort()) {
      try {
        const file = path.join(dir, f);
        const text = fs.readFileSync(file, "utf8");
        const { data } = parse(text);
        if (String(data?.status ?? "").trim() !== "draft") continue;
        const name = f.replace(/\.md$/, "");
        const state = readJson(path.join(dir, `${name}.state.json`)) ?? {};
        const m = /^(.+)-(android|ios)$/i.exec(name);
        const version = String(state.version ?? "").trim() || (m ? m[1] : name);
        const platform = String(state.platform ?? "").trim().toLowerCase() || (m ? m[2].toLowerCase() : "all");
        const dm = /^- \*\*Date:\*\*\s*(\d{4}-\d{2}-\d{2})/m.exec(text);
        const date = dm ? dm[1] : new Date(fs.statSync(file).mtimeMs).toISOString().slice(0, 10);
        const t = Date.parse(`${date}T00:00:00Z`);
        runs.push({
          rel: `${cfg.docsDir}/qa/runs/${f}`,
          version,
          platform,
          codeCommit: String(data?.code_commit ?? "").trim(),
          date,
          ageDays: Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / DAY)) : 0,
          unchecked: (text.match(/^- \[ \] `/gm) ?? []).length,
        });
      } catch {}
    }
    return runs;
  } catch {
    return [];
  }
}

/** The first newer `build-<platform>/*` tag whose commit has the run's code commit as an ancestor, or null. */
function newerBuildTag(root, run) {
  if (!run.codeCommit) return null;
  const full = git(root, ["rev-parse", "--verify", "-q", `${run.codeCommit}^{commit}`], genv());
  if (!full.ok || !full.out) return null;
  const platforms = run.platform === "ios" ? ["ios"] : run.platform === "android" ? ["android"] : ["android", "ios"];
  for (const p of platforms) {
    const r = git(root, ["for-each-ref", "--contains", full.out, "--sort=-creatordate", "--format=%(refname:short) %(objectname) %(*objectname)", `refs/tags/build-${p}/`], genv());
    if (!r.ok) continue;
    for (const line of r.out.split(/\r?\n/).filter(Boolean)) {
      const [tag, obj, peeled] = line.trim().split(/\s+/);
      if (tag && (peeled || obj) !== full.out) return tag;
    }
  }
  return null;
}

/** A docs tag created on a later day than the run's date, or the Version Control build past the run's version. */
function newVersion(root, cfg, run) {
  const r = git(root, ["for-each-ref", "--format=%(refname:short) %(creatordate:iso-strict)", "refs/tags/docs"], genv());
  if (r.ok) {
    for (const line of r.out.split(/\r?\n/).filter(Boolean)) {
      const [tag, when] = line.trim().split(/\s+/);
      const d = Date.parse(when);
      if (tag && Number.isFinite(d) && new Date(d).toISOString().slice(0, 10) > run.date) return tag;
    }
  }
  if (/^\d+(?:\.\d+)+$/.test(run.version)) {
    try {
      const file = listVcDocs(root, cfg)[0];
      const { build } = file ? vcVersionOf(fs.readFileSync(path.join(root, file), "utf8")) : {};
      if (build && cmpBuild(build, run.version) > 0) return build;
    } catch {}
  }
  return null;
}

/** Why a run should be concluded: `[{ kind: "build" | "version" | "age", text }]`. Never throws. */
export function concludeChecks(root, cfg, run, { now = Date.now() } = {}) {
  const out = [];
  const guard = (fn) => {
    try {
      return fn();
    } catch {
      return null;
    }
  };
  const tag = guard(() => newerBuildTag(root, run));
  if (tag) out.push({ kind: "build", text: `build ${tag} is newer` });
  const ver = guard(() => newVersion(root, cfg, run));
  if (ver) out.push({ kind: "version", text: `a new version started (${ver})` });
  const days = Number(cfg?.qa?.concludeAfterDays) > 0 ? Number(cfg.qa.concludeAfterDays) : DEFAULT_CONCLUDE_AFTER_DAYS;
  const t = Date.parse(`${run.date}T00:00:00Z`);
  const age = Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / DAY)) : (run.ageDays ?? 0);
  if (age >= days) out.push({ kind: "age", text: `open for ${age} days` });
  return out;
}

/** The reasons (strings) to conclude a run; empty when it is fine to stay open. */
export const concludeReasons = (root, cfg, run, opts) => concludeChecks(root, cfg, run, opts).map((c) => c.text);
