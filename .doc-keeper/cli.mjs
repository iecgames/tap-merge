#!/usr/bin/env node
// doc-keeper command line: status | confirm <doc> | obsolete <doc> --by <doc> | index | refresh | graph | draft [unit|all] |
// draft scene <scene|slug|all> | draft summaries | draft stale | upkeep [--force|--full] | assets | job run --branch <b> --from <sha> --to <sha> |
// merge-docs | notice | requirements [--refresh]. Run from anywhere inside the repo.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { buildAssetMap, listScenes, regenerateAssetDocs, sceneSlugs } from "./lib/assets.mjs";
import { CONFIG_FILE, configWarnings, loadConfig, readRawConfig } from "./lib/config.mjs";
import { DocError, computeStatus, confirmDoc, detectUnits, listDocs, listDocsAt, obsoleteDoc, uncoveredUnits, listTracked } from "./lib/docs.mjs";
import { cleanEnv, currentBranch, defaultBranch, kitVersionMismatch, revParse, spawnDetachedCli, topLevel } from "./lib/git.mjs";
import { GRAPH_DIR, buildUnityEdges, runGraphCommand } from "./lib/graph.mjs";
import { isJobWorktree, missingSummaries, readVersion, runJob } from "./lib/job.mjs";
import { mergeBack, notice } from "./lib/notice.mjs";
import { writeOverview } from "./lib/overview.mjs";
import { checkRequirements, formatTable } from "./lib/requirements.mjs";
import { acquireLock, releaseLock, stateDir, stateFile, writeJsonAtomic } from "./lib/state.mjs";
import { bumpFeatureVersion } from "./lib/feature-version.mjs";
import { exportFigmaImages } from "./lib/figma.mjs";
import { detectBundleIds, promptGameInfo, readGameInfo, suggestCode, suggestShortName, writeGameInfo } from "./lib/game-info.mjs";
import { lintDocs } from "./lib/lint.mjs";
import { migrateDocsToV2 } from "./lib/migrate.mjs";
import { restructureDocs } from "./lib/restructure.mjs";
import { computeQaImpact, generateQaRun } from "./lib/qa-impact.mjs";
import { createDoc, initDocs, loadSchema } from "./lib/schema.mjs";
import { traceRolesSafe } from "./lib/trace.mjs";
import { runUpkeep, upkeepSummary } from "./lib/upkeep.mjs";
import { addVcItem, checkVersionControl, confirmVcItem, getVcStatus, rejectVcItem, setVcStatus, setVcStatusBatch, toDmy, VC_PARTS } from "./lib/vc.mjs";
import { getFeatureStatus, setFeature, syncFeatureStatus } from "./lib/vc-feature.mjs";
import { docDiff, releaseTag, startVersion, vcDiff, vcTag } from "./lib/versions.mjs";
import { featureFolder } from "./lib/feature-folder.mjs";
import { concludeCommand, openQaRuns } from "./lib/qa-runs.mjs";
import { releaseSuggestions, releaseWarnings } from "./lib/release.mjs";
import { attachDocsWorktree, commitDocsChanges, listDocsWorktrees, pruneDocsWorktrees, syncDocsWorktree } from "./lib/worktree.mjs";

const HELP = `doc-keeper: keeps docs/*.md in step with the code.
  node .doc-keeper/cli.mjs status [--json] [--ref <rev>]  every doc's state (current, stale, obsolete, no code), uncovered units and
                                                    the docs without summary or terms; warns about docs whose source_code
                                                    moved, was never checked or matches no file
                                                    (--json --ref: also count the docs of <rev>, e.g. origin/doc-keeper/bootstrap, as covering)
  node .doc-keeper/cli.mjs confirm <doc>            mark a doc current (records the hash of the code it covers)
                                                    (a doc with source_code that is not code-bound: only source_checked)
  node .doc-keeper/cli.mjs obsolete <doc> --by <doc> mark a doc obsolete, superseded by another
  node .doc-keeper/cli.mjs index                    regenerate docs/INDEX.md, docs/ARCHITECTURE.md and docs/assets/ in this checkout (local; commits nothing)
  node .doc-keeper/cli.mjs refresh                  regenerate those from origin's default branch and push doc-keeper/refresh (opens a PR; no agent)
  node .doc-keeper/cli.mjs graph                    rebuild graphify-out/ (graphify, Unity edges, assets.json)
  node .doc-keeper/cli.mjs assets                   rebuild graphify-out/assets.json, asset-roles.json and docs/assets/
                                                    (scenes, the assets they use and their roles traced in the code)
  node .doc-keeper/cli.mjs draft [unit|all]         list uncovered units, or draft docs for them on doc-keeper/bootstrap (a unit is its id or path;
                                                    a unit with the id "scene", "summaries" or "stale" is drafted by its path)
                                                    (in batches of draftBatchSize units; run again to continue)
  node .doc-keeper/cli.mjs draft scene <scene|slug|all>  draft scene docs (docs/scenes/<slug>.md) on doc-keeper/bootstrap
  node .doc-keeper/cli.mjs draft summaries          fill the missing summary/terms front matter of docs on doc-keeper/bootstrap
                                                    (the agent may change only those two keys; in batches of draftBatchSize docs)
  node .doc-keeper/cli.mjs draft stale              update the stale docs and those whose code globs match nothing, on
                                                    doc-keeper/bootstrap (in batches of draftBatchSize docs; no diff is given)
                                                    (docsBranch set: draft, refresh and the job commit and push origin/<docsBranch>
                                                    instead of a doc-keeper/* branch; no PR)
  node .doc-keeper/cli.mjs upkeep [--force|--full]  draft stale (at most auto.maxStale), draft all (at most auto.maxNewDocs), draft summaries (at most auto.maxSummaries),
                                                    then refresh, each PR squash-merged when its run completes (started after
                                                    push jobs; at most once per auto.everyHours unless --force). --full (menu option 6):
                                                    no caps, no throttle, ignores the auto.<step> toggles and the open-PR block; exits 1
                                                    unless every step is ok or has nothing to do
  node .doc-keeper/cli.mjs job run --branch <b> --from <sha> --to <sha>   the background doc job (started by pre-push)
  node .doc-keeper/cli.mjs merge-docs               merge origin/doc-keeper/<branch> now when it is safe
  node .doc-keeper/cli.mjs notice                   what the agent hooks print (merges when safe)
  node .doc-keeper/cli.mjs requirements [--refresh] check what this machine needs (Node, git, uv, graphify, gh, an agent CLI,
                                                    the git hook) and print the table; --refresh: only update the cache when
                                                    the last full check is older than an hour or something is missing
  node .doc-keeper/cli.mjs sync [--push] [--commit <msg>] [--quiet]  attach/sync the docs/ worktree with origin/<docsBranch>
                                                    (in a parallel game worktree docs/ is on docs-wt/<worktree>: --push rebases it
                                                    onto origin/<docsBranch>, pushes docs-wt/<worktree> and opens or reuses its PR)
  node .doc-keeper/cli.mjs docs-worktrees [--prune] [--json]  list the docs worktrees (path, branch, ahead/behind origin/<docsBranch>,
                                                    dirty, open PR); --prune deletes docs-wt/* branches whose game worktree is gone
                                                    (never one with unpushed commits or an open PR)
  node .doc-keeper/cli.mjs init-docs [--commit] [--push]             scaffold standard docs/ structure from schema.json
  node .doc-keeper/cli.mjs new <type> <slug> [--title <text>] [--group <g>[/<sub>][/<item>]]  create a new Markdown doc from template
                                                    (feature docs: --group 1-main-gameplay, monet/iaa, ... -> docs/features/<dir>/;
                                                    --group 1-main-gameplay/race-cards adds the doc into that item folder)
  node .doc-keeper/cli.mjs feature-folder <slug>    turn features/<group>/<slug>.md into the item folder <slug>/<slug>.md
                                                    (its history/ and ab/ files move along; links rewritten; commits nothing)
  node .doc-keeper/cli.mjs lint [--json]                             validate doc front matter, links and version-control tables
  node .doc-keeper/cli.mjs qa-impact --from <ref> [--to <ref>] [--platform android|ios|all] [--json]  show QA cases & tripwires affected between refs
  node .doc-keeper/cli.mjs qa-run <version> [--from <ref>] [--to <ref>] [--platform android|ios|all] [--all] [--polish]  generate docs/qa/runs/<version>.md
  node .doc-keeper/cli.mjs release-tag <version> [--push]            tag docs/<version> on the docs branch (a <build>-<vN> version
                                                    is also added to the overview's Versions table)
  node .doc-keeper/cli.mjs new-version <slug> <vN> [--build <x.y.z>] bump a feature doc to vN in place (no history/ copy: old
                                                    versions live in the docs/<build>-<docVer> tags)
  node .doc-keeper/cli.mjs new-version <slug> <vN> --ab              create A/B variant <folder>/ab/<slug>-<vN>.md (baseline untouched)
                                                    and add a row to the "AB Test · <vN>" block of the Version Control
  node .doc-keeper/cli.mjs vc-new <vN> --build <x.y.z> [--ab v11,v12] [--no-tag] [--push]
                                                    tag the current version docs/<build>-<docVer> (pushed with --push) and
                                                    add it to the overview's Versions, then roll
                                                    docs/features/0-overview/version-control.md forward in place
  node .doc-keeper/cli.mjs vc-tag <build> [<commit> | --at <dd/mm/yyyy>] [--push]  tag a past version (its last docs commit,
                                                    a commit, or the last docs commit on or before a day)
  node .doc-keeper/cli.mjs vc-diff <fromBuild> [<toBuild>] [--json]  compare the Version Control items and the changed docs of
                                                    two versions (a build, a docs/ tag or <build>-<vN>; to = working tree)
  node .doc-keeper/cli.mjs doc-diff <slug> <fromBuild> [<toBuild>]   unified diff of one doc between two versions
  node .doc-keeper/cli.mjs vc-check [--file <path>] [--json]         check Version Control links, doc versions, GD gate, group folders,
                                                    overdue deadlines, the Feature Status table & orphans
  node .doc-keeper/cli.mjs vc-status [--file <path>] [--part <p>] [--status <s1,s2>] [--item <q>] [--pic <name>] [--json]  show Version Control progress & open items
  node .doc-keeper/cli.mjs vc-set <item> <part> [<status>] [--evidence <text>] [--pic <name>] [--deadline <dd/mm/yyyy>] [--batch <file|->] [--file <path>]
                                                    update a Version Control row (status, PIC, deadline; parts: gd, art, dev, qa)
  node .doc-keeper/cli.mjs vc-confirm <item> [part] [--note <text>] [--file <path>]  promote done part(s) to verified (human approval)
  node .doc-keeper/cli.mjs vc-reject <item> [part] --note <why> [--file <path>]      send done/verified part(s) back to in_progress
  node .doc-keeper/cli.mjs vc-add --item <name> [--group <g>[/<sub>]] [--sub-group <s>] [--change <c>] [--doc <p>] [--doc-ver <v>] [--gd|--art|--dev|--qa <s>]
                                    [--<part>-pic <name>] [--<part>-deadline <dd/mm/yyyy>] [--notes <t>]  add a task row to its group's table
                                    (the "### <Group>" heading and table are created when missing)
  node .doc-keeper/cli.mjs vc-feature sync [--file <path>]           refresh the Feature Status table (is an item finished and in a build?):
                                                    auto status and build per Scope item; GD / PO overrides are kept
  node .doc-keeper/cli.mjs vc-feature <item> --commit <sha|text> [--build "<ver> (<n>)"] [--note <text>]
                                                    record the Dev commit(s) of an item (without --build the lowest
                                                    build-<platform>/<ver>/<n> tag with those commits is looked up)
  node .doc-keeper/cli.mjs vc-feature <item> --status done|todo|na --role gd|po --reason <text> [--by <name>]
                                                    GD / PO override of the auto status (--by: git config user.name)
  node .doc-keeper/cli.mjs vc-feature <item> --clear-override        back to the auto status
  node .doc-keeper/cli.mjs vc-feature status [--json]                show the Feature Status table
  node .doc-keeper/cli.mjs restructure [--dry-run]                   move flat and 2.7.0 docs into the numbered group folders
                                                    (0-overview, 1-main-gameplay, 2-meta, 3-monet, 4-others), the latest Version
                                                    Control into features/0-overview/version-control.md (grouped tables), older
                                                    ones into version-control-archive/ (commits nothing)
  node .doc-keeper/cli.mjs export-figma [<slug>] [--scale 2]         export <!-- figma: ... --> frames to PNG (needs FIGMA_TOKEN)
  node .doc-keeper/cli.mjs migrate [--dry-run] [--push]              migrate a 1.x repo's docs/ onto the orphan docs branch worktree
  node .doc-keeper/cli.mjs game-info [--show] [--json]               the game's full name, short name, code and bundle id (doc-keeper.json "game")
  node .doc-keeper/cli.mjs game-info --name <full> [--short <name>] [--code <CODE>] [--taken <A,B>] [--bundle-id <id>|auto|none] [--bundle-id-ios <id>|none]
                                                    set them (short name and code are suggested when not given; --taken: codes
                                                    other games already use, e.g. from Kanboard list_games; the bundle id is
                                                    read from ProjectSettings.asset when none is stored, or with "auto").
                                                    In a terminal without options it asks for them`;

const GATED = new Set(["draft", "refresh", "upkeep", "job", "merge-docs", "notice"]);

function option(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

const say = (s) => process.stdout.write(`${s}\n`);

const optValue = (args, name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

/** One answer from the terminal (default on Enter; null when input ends). */
function askLine(question, def = "") {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    let done = false;
    rl.once("close", () => !done && resolve(null));
    rl.question(question, (a) => {
      done = true;
      rl.close();
      resolve(a.trim() || def);
    });
  });
}

const bundleText = (g) => (g.bundleId ? `bundle id: ${g.bundleId}${g.bundleIdIos ? ` (iOS: ${g.bundleIdIos})` : ""}` : "bundle id: not set (game-info --bundle-id <id>|auto)");

/**
 * The bundle ids for game-info options: --bundle-id <id>|auto|none and --bundle-id-ios <id>|none. Without them, a stored
 * id is kept and a missing one is read from ProjectSettings.asset. "auto" reads it again.
 */
function bundleOptions(root, args, game) {
  const id = optValue(args, "--bundle-id");
  const ios = optValue(args, "--bundle-id-ios");
  const none = (v) => /^(none|-)$/i.test(String(v));
  const out = {};
  if (id === "auto" || (id === undefined && !game?.bundleId)) {
    const d = detectBundleIds(root);
    if (id === "auto" && !d) throw new DocError("game-info: no bundle id found in ProjectSettings.asset (applicationIdentifier); pass --bundle-id <id>");
    if (d) Object.assign(out, { bundleId: d.bundleId, bundleIdIos: d.bundleIdIos ?? "" });
  } else if (id !== undefined) {
    out.bundleId = none(id) ? "" : id;
    if (none(id)) out.bundleIdIos = "";
  }
  if (ios !== undefined) out.bundleIdIos = none(ios) ? "" : ios;
  return out;
}

/** `game-info`: show, set from options, or ask (terminal without options). */
async function gameInfo(root, args) {
  const { game, problems } = readGameInfo(root);
  const setting = ["--name", "--short", "--code", "--bundle-id", "--bundle-id-ios"].some((o) => args.includes(o));
  const taken = String(optValue(args, "--taken") ?? "").split(/[,;\s]+/).filter(Boolean);
  const show = () => {
    if (args.includes("--json")) say(JSON.stringify({ game, ok: problems.length === 0, problems }, null, 2));
    else if (!problems.length) say(`doc-keeper: game: ${game.name} | short name: ${game.shortName} | code: ${game.code} | ${bundleText(game)}`);
    else say(`doc-keeper: game info is not complete: ${problems.join("; ")}. Set it: node .doc-keeper/cli.mjs game-info --name "<full name>" [--short "<short name>"] [--code <CODE>]`);
    return problems.length ? 1 : 0;
  };
  if (args.includes("--show") || args.includes("--json")) return show();
  let next;
  if (setting) {
    const name = optValue(args, "--name") ?? game?.name;
    if (!name) throw new DocError("game-info: --name <full game name> is needed (no name is stored yet)");
    const sameName = game && name === game.name;
    next = {
      name,
      shortName: optValue(args, "--short") ?? (sameName && game.shortName ? game.shortName : suggestShortName(name)),
      code: optValue(args, "--code") ?? (sameName && game.code ? game.code : suggestCode(name, taken)),
      ...bundleOptions(root, args, game),
    };
    if (taken.map((t) => t.toUpperCase()).includes(String(next.code).toUpperCase()) && optValue(args, "--code")) {
      throw new DocError(`game-info: code ${next.code} is already taken (--taken); choose another, e.g. ${suggestCode(name, taken)}`);
    }
  } else if (process.stdin.isTTY) {
    next = await promptGameInfo(askLine, { current: game, taken, detected: detectBundleIds(root), say });
    if (!next) {
      say("doc-keeper: game info not changed");
      return 1;
    }
  } else return show();
  try {
    const g = writeGameInfo(root, next);
    say(`doc-keeper: game info saved in doc-keeper.json: ${g.name} | short name: ${g.shortName} | code: ${g.code} | ${bundleText(g)}. Commit doc-keeper.json.`);
    if (!taken.length) say("doc-keeper: check that no other game on Kanboard already uses this code (if one does, run game-info --code <CODE>2).");
    return 0;
  } catch (e) {
    throw new DocError(`game-info: ${e.message}`);
  }
}

function status(root, cfg, args) {
  const ref = option(args, "--ref");
  if (args.includes("--ref") && (!ref || ref.startsWith("-") || !revParse(root, ref))) throw new DocError(`status --ref needs a commit or branch (got ${ref ?? "nothing"})`);
  const st = computeStatus(root, cfg);
  const units = detectUnits(root, cfg, st.files);
  // With --ref the docs of that commit (its own version wins) also cover units: the merged view of an unmerged drafts branch.
  const covering = ref ? [...new Map([...listDocs(root, cfg), ...listDocsAt(root, cfg, ref)].map((d) => [d.path, d])).values()] : st.docs;
  const uncovered = uncoveredUnits(units, covering, cfg);
  const missingSummary = missingSummaries(covering).length;
  if (args.includes("--cache")) {
    writeJsonAtomic(path.join(stateDir(root), "status-cache.json"), {
      head: revParse(root, "HEAD"),
      stale: st.docs.filter((d) => d.state === "stale").map((d) => d.path),
      noCode: st.docs.filter((d) => d.state === "no code").map((d) => d.path),
      uncovered: uncovered.length,
    });
    return 0;
  }
  if (args.includes("--json")) {
    say(JSON.stringify({ docs: st.docs.map(({ matched, ...d }) => ({ ...d, files: matched.length })), uncovered: uncovered.map((u) => ({ id: u.id, glob: u.glob, files: u.files.length })), missingSummary, skippedFolders: units.skippedFolders }, null, 2));
    return 0;
  }
  for (const w of configWarnings(readRawConfig(root))) say(w);
  if (!st.docs.length) say(`doc-keeper: no docs yet in ${cfg.docsDir}/`);
  for (const d of st.docs) say(`${d.state.padEnd(9)} ${d.path}  (${d.matched.length} files)${d.state === "obsolete" && d.supersededBy ? ` -> ${d.supersededBy}` : ""}`);
  say(`uncovered units: ${uncovered.length ? uncovered.map((u) => u.glob).join(", ") : "none"}`);
  say(`docs without summary or terms: ${missingSummary}`);
  for (const [state, label] of [["moved", "code moved since the last check (read the doc again)"], ["unchecked", "source code never checked"], ["no match", "source_code matches no file"]]) {
    const paths = st.docs.filter((d) => d.sourceState === state).map((d) => d.path);
    if (paths.length) say(`${label}: ${paths.join(", ")}`);
  }
  const upkeep = upkeepSummary(root);
  if (upkeep) say(upkeep);
  if (units.skippedFolders.length) say(`skipped ${units.skippedFolders.length} folders whose names are not valid globs: ${units.skippedFolders.join(", ")}`);
  return 0;
}

function graphInfo(root) {
  try {
    const g = JSON.parse(fs.readFileSync(path.join(root, GRAPH_DIR, "graph.json"), "utf8"));
    return { nodes: (g.nodes ?? []).length, edges: (g.links ?? g.edges ?? []).length };
  } catch {
    return { nodes: 0, edges: 0 };
  }
}

function graph(root, cfg) {
  const state = stateDir(root);
  const lockFile = stateFile(state, "graph", "build", ".lock");
  const lock = acquireLock(lockFile, 20 * 60000);
  if (!lock.ok) {
    say("doc-keeper: a graph build is already running");
    return 0;
  }
  try {
    const t0 = Date.now();
    const r = runGraphCommand(root, cfg);
    const tracked = [...listTracked(root).keys()];
    const unity = buildUnityEdges(root, tracked);
    if (cfg.assets) {
      const map = buildAssetMap(root, cfg, tracked);
      traceRolesSafe(root, cfg, map, { log: (s) => say(`doc-keeper: ${s}`) });
    }
    if (r.ok) fs.writeFileSync(path.join(root, GRAPH_DIR, ".doc-keeper-sha"), `${revParse(root, "HEAD") ?? ""}\n`);
    const info = graphInfo(root);
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    say(r.ok ? `doc-keeper: graph built: ${info.nodes} nodes, ${info.edges} edges, ${unity.edges.length} Unity edges${unity.lfsIncomplete ? " (incomplete (LFS))" : ""} (${secs} s)` : `doc-keeper: ${r.message}`);
    return r.ok ? 0 : 1;
  } finally {
    releaseLock(lockFile);
  }
}

/** `assets`: graphify-out/assets.json and docs/assets/. */
function assets(root, cfg) {
  if (!cfg.assets) {
    say(`doc-keeper: the assets map is off ("assets": false in ${CONFIG_FILE})`);
    return 0;
  }
  const t0 = Date.now();
  const r = regenerateAssetDocs(root, cfg, revParse(root, "HEAD") ?? "", { log: (s) => say(`doc-keeper: ${s}`) });
  if (r.error) {
    say(`doc-keeper: asset docs failed: ${r.error}`);
    return 1;
  }
  const { map, written: w } = r;
  const s = map.stats;
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  say(`doc-keeper: assets map: ${s.scenes} scenes, ${s.parsed} of ${s.containers} containers parsed, ${s.references} references (${s.guidStrings} by GUID string), ${s.unresolved} unresolved, ${s.unreadable} unreadable; ${cfg.docsDir}/assets/: ${w.changed.length} written, ${w.removed.length} removed (${secs} s)`);
  return 0;
}

/** `draft scene <scene path|slug|all>`: the scenes of the assets map (selected or build scenes); exit 1 for an unknown name. */
async function draftScene(root, cfg, args) {
  const scenes = listScenes(root, cfg, [...listTracked(root).keys()]);
  const slugs = sceneSlugs(scenes);
  const name = args[0];
  const chosen = name === "all" ? scenes : scenes.filter((s) => s === name || slugs.get(s) === name);
  if (!name || !chosen.length) {
    say(name ? `doc-keeper: unknown scene "${name}"` : "doc-keeper: usage: draft scene <scene path|slug|all>");
    say(`doc-keeper: scenes: ${[...slugs.values()].join(", ") || "none"}`);
    return 1;
  }
  const def = defaultBranch(root, { env: cleanEnv() })?.replace(/^origin\//, "");
  const mismatch = def ? kitVersionMismatch(root, def, readVersion(), { env: cleanEnv() }) : null;
  if (mismatch) say(`doc-keeper: warning: ${mismatch}`);
  say(`doc-keeper: drafting ${chosen.length} scene doc(s) on ${draftsOn(cfg)} in batches of ${cfg.draftBatchSize} scenes (this runs the agent; it can take a long time)...`);
  const r = await runJob(root, { mode: "draft", scenes: chosen, onProgress: say });
  return draftOutcome(r);
}

/** `draft summaries`: the missing summary/terms of the docs, on doc-keeper/bootstrap (the job lists the docs in its worktree). */
async function draftSummaries(root, cfg) {
  const def = defaultBranch(root, { env: cleanEnv() })?.replace(/^origin\//, "");
  const mismatch = def ? kitVersionMismatch(root, def, readVersion(), { env: cleanEnv() }) : null;
  if (mismatch) say(`doc-keeper: warning: ${mismatch}`);
  say(`doc-keeper: filling missing doc summaries and terms on ${draftsOn(cfg)} in batches of ${cfg.draftBatchSize} docs (this runs the agent; it can take a long time)...`);
  const r = await runJob(root, { mode: "draft", summaries: true, onProgress: say });
  if (r?.status === "nothing to do" && r.batches?.total === 0) {
    say("doc-keeper: every doc has a summary and terms");
    return 0;
  }
  return draftOutcome(r);
}

/** `draft stale`: the stale and no-code docs, updated on doc-keeper/bootstrap (the job lists them in its worktree). */
async function draftStale(root, cfg) {
  const def = defaultBranch(root, { env: cleanEnv() })?.replace(/^origin\//, "");
  const mismatch = def ? kitVersionMismatch(root, def, readVersion(), { env: cleanEnv() }) : null;
  if (mismatch) say(`doc-keeper: warning: ${mismatch}`);
  say(`doc-keeper: updating stale docs on ${draftsOn(cfg)} in batches of ${cfg.draftBatchSize} docs (this runs the agent; it can take a long time)...`);
  const r = await runJob(root, { mode: "draft", stale: true, onProgress: say });
  if (r?.status === "nothing to do" && r.batches?.total === 0) {
    say("doc-keeper: no stale docs");
    return 0;
  }
  return draftOutcome(r);
}

/** `refresh`: the generated docs on doc-keeper/refresh (a PR), no agent. Exit 0 when pushed or up to date, else 1. */
async function refresh(root, cfg) {
  const def = defaultBranch(root, { env: cleanEnv() })?.replace(/^origin\//, "");
  const mismatch = def ? kitVersionMismatch(root, def, readVersion(), { env: cleanEnv() }) : null;
  if (mismatch) say(`doc-keeper: warning: ${mismatch}`);
  say(`doc-keeper: refreshing the generated docs on ${cfg.docsBranch ? `the ${cfg.docsBranch} branch` : "doc-keeper/refresh"} from origin's default branch (builds the graph; it can take a few minutes)...`);
  const r = await runJob(root, { mode: "refresh", onProgress: say });
  if (r?.status === "ok" && r.docsBranch) {
    say(`doc-keeper: refresh pushed: origin/${r.docsBranch}`);
    return 0;
  }
  if (r?.status === "ok") {
    say(`doc-keeper: refresh pushed: doc-keeper/refresh (${r.pr ? `${r.prExisted ? "updated the open PR" : "PR"}: ${r.pr}` : r.prExisted ? "updated the open PR" : "no PR"})`);
    return 0;
  }
  if (r?.status === "nothing to do") {
    say(`doc-keeper: ${r.reason ?? "generated docs are up to date"}`);
    return 0;
  }
  say(`doc-keeper: refresh ${r?.status ?? "failed"}${r?.reason ? `: ${r.reason}` : ""}${r?.log ? ` (log: ${r.log})` : ""}`);
  return 1;
}

/** Where drafts go: the docs branch (2.x), else doc-keeper/bootstrap (a PR into the default branch). */
const draftsOn = (cfg) => (cfg.docsBranch ? `the ${cfg.docsBranch} branch` : "doc-keeper/bootstrap");

/** Prints the draft result; exit 0 when nothing was to draft or a batch was pushed, else 1. */
function draftOutcome(r) {
  const where = r?.docsBranch ? `origin/${r.docsBranch}` : (r?.pr ?? "doc-keeper/bootstrap");
  if (r?.status === "ok") say(`doc-keeper: drafts pushed: ${where}`);
  else {
    say(`doc-keeper: draft ${r?.status ?? "failed"}${r?.reason ? `: ${r.reason}` : ""}${r?.log ? ` (log: ${r.log})` : ""}`);
    if (r?.batches?.done) say(`doc-keeper: drafts pushed so far: ${where}`);
  }
  if (r?.batches) return r.batches.total === 0 || r.batches.done >= 1 ? 0 : 1;
  return r?.status === "ok" || r?.status === "nothing to do" ? 0 : 1;
}

async function draft(root, cfg, args) {
  // `draft scene …`, `draft summaries` and `draft stale` come before the unit lookup (a unit named "scene", "summaries" or
  // "stale" is drafted by its path).
  if (args[0] === "scene") return draftScene(root, cfg, args.slice(1));
  if (args[0] === "summaries") return draftSummaries(root, cfg);
  if (args[0] === "stale") return draftStale(root, cfg);
  if (!args[0]) {
    const st = computeStatus(root, cfg);
    const uncovered = uncoveredUnits(detectUnits(root, cfg, st.files), st.docs, cfg);
    if (!uncovered.length) say("doc-keeper: every unit is covered by a doc");
    for (const u of uncovered) say(`${u.glob}  (${u.files.length} files)  unit: ${u.id}`);
    if (uncovered.length) say("Draft docs with: node .doc-keeper/cli.mjs draft <unit|all>");
    return 0;
  }
  // The low-level command only warns when origin's kit differs (the menu refuses).
  const def = defaultBranch(root, { env: cleanEnv() })?.replace(/^origin\//, "");
  const mismatch = def ? kitVersionMismatch(root, def, readVersion(), { env: cleanEnv() }) : null;
  if (mismatch) say(`doc-keeper: warning: ${mismatch}`);
  say(`doc-keeper: drafting docs on ${draftsOn(cfg)} in batches of ${cfg.draftBatchSize} units (this runs the agent; it can take a long time)...`);
  const r = await runJob(root, { mode: "draft", unit: args[0], onProgress: say });
  // Exit 0 when there was nothing to draft or at least one batch was pushed; 1 when no batch got through or the job failed
  // before the batches.
  return draftOutcome(r);
}

async function main(argv) {
  const [cmd, ...args] = argv;
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") {
    say(HELP);
    return 0;
  }
  const root = topLevel(process.cwd());
  if (!root) {
    say("doc-keeper: not inside a git repository");
    return 1;
  }
  if (GATED.has(cmd) && process.env.DOC_KEEPER_BACKGROUND === "1" && isJobWorktree(root)) {
    say(`doc-keeper: ${cmd} is skipped inside a doc-keeper job`);
    return 0;
  }
  const cfg = loadConfig(root);
  if (!fs.existsSync(path.join(root, CONFIG_FILE)) && !["help"].includes(cmd)) process.stderr.write(`doc-keeper: ${CONFIG_FILE} is missing; using defaults (run node .doc-keeper/setup.mjs)\n`);
  try {
    switch (cmd) {
      case "status":
        return status(root, cfg, args);
      case "confirm": {
        if (!args[0]) throw new DocError("usage: confirm <doc>");
        const r = confirmDoc(root, cfg, args[0]);
        say(r.source ? `doc-keeper: ${r.path}: source code checked (${r.files} files), status unchanged` : `doc-keeper: ${r.path} confirmed (${r.files} files)`);
        return 0;
      }
      case "obsolete": {
        if (!args[0]) throw new DocError("usage: obsolete <doc> --by <doc>");
        const r = obsoleteDoc(root, cfg, args[0], option(args, "--by"));
        say(`doc-keeper: ${r.path} marked obsolete (superseded by ${r.by})`);
        return 0;
      }
      case "index": {
        const sha = revParse(root, "HEAD") ?? "";
        // docs/assets/ first: INDEX.md links docs/assets/INDEX.md when it exists.
        const a = regenerateAssetDocs(root, cfg, sha, { log: (s) => say(`doc-keeper: ${s}`) });
        if (a?.error) say(`doc-keeper: asset docs failed: ${a.error}`);
        const r = writeOverview(root, cfg, sha);
        const uncovered = uncoveredUnits(r.units, r.status.docs, cfg).length;
        say(`doc-keeper: ${r.changed.length ? `wrote ${r.changed.join(", ")}` : "INDEX.md and ARCHITECTURE.md are up to date"} (${r.status.docs.length} docs, ${r.units.length} units, ${uncovered} uncovered, ${r.graph.unity.length} Unity edges)`);
        if (a && !a.error) say(`doc-keeper: ${cfg.docsDir}/assets/: ${a.written.changed.length} written, ${a.written.removed.length} removed`);
        return a?.error ? 1 : 0;
      }
      case "assets":
        return assets(root, cfg);
      case "graph":
        return graph(root, cfg);
      case "refresh":
        return await refresh(root, cfg);
      case "draft":
        return await draft(root, cfg, args);
      case "upkeep": {
        // Plain upkeep always exits 0 (it runs detached; its log and upkeep.json say what happened). --full exits 1 unless
        // every step is ok or has nothing to do, and when the lock is held or upkeep throws.
        const full = args.includes("--full");
        try {
          const r = await runUpkeep(root, { force: args.includes("--force"), full, say });
          return full && (r.status !== "done" || r.steps.some((s) => s.result !== "ok" && s.result !== "nothing to do")) ? 1 : 0;
        } catch (e) {
          fs.appendFileSync(path.join(stateDir(root), "crash.log"), `[${new Date().toISOString()}] upkeep\n${e?.stack ?? e}\n`);
          say(`doc-keeper: upkeep failed: ${e?.message ?? e}`);
          return full ? 1 : 0;
        }
      }
      case "job": {
        if (args[0] !== "run") throw new DocError("usage: job run --branch <b> --from <sha> --to <sha>");
        const branch = option(args, "--branch");
        const from = option(args, "--from");
        const to = option(args, "--to");
        if (!branch || !from || !to) throw new DocError("usage: job run --branch <b> --from <sha> --to <sha>");
        const r = await runJob(root, { branch, from, to });
        say(`doc-keeper: job ${r?.status ?? "done"}${r?.reason ? `: ${r.reason}` : ""}`);
        // Upkeep (drafts, summaries, refresh on their shared branches) after every push job that did not crash.
        if (cfg.auto.upkeep) spawnDetachedCli(root, ["upkeep"]);
        return 0;
      }
      case "merge-docs": {
        const branch = currentBranch(root);
        const line = branch ? mergeBack(root, branch) : null;
        say(line ?? "doc-keeper: nothing to merge");
        return 0;
      }
      case "notice": {
        const lines = notice(root);
        if (lines.length) say(lines.join("\n"));
        return 0;
      }
      case "requirements": {
        if (args.includes("--refresh")) {
          // Started detached by the hooks; their own quick check decides too, this one guards against a burst of starts.
          if (!checkRequirements(root, { quick: true, spawnDetached: () => {} }).stale) return 0;
          checkRequirements(root);
          return 0;
        }
        const { results } = checkRequirements(root);
        say(formatTable(results));
        return results.every((r) => r.ok === true) ? 0 : 1;
      }
      case "sync": {
        const quiet = args.includes("--quiet");
        const push = args.includes("--push");
        const commitMsg = option(args, "--commit");
        if (commitMsg) {
          const r = commitDocsChanges(root, cfg, commitMsg, { push });
          if (!quiet) say(`doc-keeper: ${r.message}`);
          return r.ok ? 0 : 1;
        }
        const r = syncDocsWorktree(root, cfg, { push });
        if (!quiet) say(`doc-keeper: ${r.message}`);
        return r.ok ? 0 : 1;
      }
      case "docs-worktrees": {
        if (!cfg.docsBranch) {
          say("doc-keeper: docsBranch is disabled");
          return 0;
        }
        const json = args.includes("--json");
        const pruned = args.includes("--prune") ? pruneDocsWorktrees(root, cfg) : null;
        const list = listDocsWorktrees(root, cfg);
        if (json) {
          say(JSON.stringify({ ...list, ...(pruned ? { pruned } : {}) }, null, 2));
          return 0;
        }
        if (pruned) {
          for (const b of pruned.removed) say(`doc-keeper: deleted ${b}`);
          for (const k of pruned.kept) say(`doc-keeper: kept ${k.branch}: ${k.reason}`);
        }
        if (!list.rows.length) say("doc-keeper: no docs worktrees");
        const vs = list.base ?? "(no base)";
        for (const r of list.rows) {
          const counts = r.ahead === null ? "ahead/behind n/a" : `${r.ahead} ahead, ${r.behind} behind ${vs}`;
          say(`${r.branch}  ${counts}${r.game ? `  game ${r.game}` : ""}  docs ${r.path ?? "(no worktree)"}${r.dirty ? "  dirty" : ""}${r.prunable ? "  (gone)" : ""}${r.pr ? `  PR ${r.pr}` : ""}`);
        }
        return 0;
      }
      case "init-docs": {
        if (cfg.docsBranch) {
          const att = attachDocsWorktree(root, cfg, { fetch: false });
          if (!att.ok) throw new DocError(att.error);
        }
        const { created } = initDocs(root, cfg);
        say(created.length ? `doc-keeper: created ${created.join(", ")}` : `doc-keeper: all starter docs already exist in ${cfg.docsDir}/`);
        if (args.includes("--commit") && cfg.docsBranch && created.length) {
          const c = commitDocsChanges(root, cfg, "docs: initialize standard doc structure", { push: args.includes("--push") });
          say(`doc-keeper: ${c.message}`);
          return c.ok ? 0 : 1;
        }
        return 0;
      }
      case "new": {
        const [type, slug] = args.filter((a, i) => !a.startsWith("-") && args[i - 1] !== "--title" && args[i - 1] !== "--group");
        if (!type || !slug) {
          const types = Object.keys(loadSchema(root, cfg).types).join("|");
          throw new DocError(`usage: new <${types}> <slug> [--title <text>] [--group <g>[/<sub>]]`);
        }
        if (cfg.docsBranch) {
          const att = attachDocsWorktree(root, cfg, { fetch: false });
          if (!att.ok) throw new DocError(att.error);
        }
        const title = option(args, "--title") ?? null;
        const group = option(args, "--group") ?? null;
        try {
          const { rel } = createDoc(root, cfg, type, slug, { title, group });
          if (type === "feature" && !group) say(`doc-keeper: warning: no --group given, so ${rel} is not in a group folder (e.g. --group 1-main-gameplay or --group monet/iaa)`);
          say(`doc-keeper: created ${rel}`);
          return 0;
        } catch (e) {
          throw new DocError(e.message);
        }
      }
      case "lint": {
        const r = lintDocs(root, cfg);
        if (args.includes("--json")) {
          say(JSON.stringify(r, null, 2));
          return r.ok ? 0 : 1;
        }
        for (const e of r.errors) say(`ERROR ${e.file}: ${e.message}`);
        for (const w of r.warnings) say(`WARN  ${w.file}: ${w.message}`);
        say(`doc-keeper: lint checked ${r.checked} doc(s): ${r.errors.length} error(s), ${r.warnings.length} warning(s)`);
        return r.ok ? 0 : 1;
      }
      case "qa-impact": {
        const from = option(args, "--from") ?? "HEAD~1";
        const to = option(args, "--to") ?? "HEAD";
        const platform = option(args, "--platform") ?? "all";
        const r = computeQaImpact(root, { from, to, platform, cfg, refresh: !args.includes("--no-refresh") });
        if (!r.ok) throw new DocError(r.error);
        if (args.includes("--json")) {
          say(JSON.stringify(r, null, 2));
          return 0;
        }
        if (r.sharedWarning) say(`doc-keeper: warning: ${r.sharedWarning}`);
        say(`doc-keeper: qa-impact ${r.from}..${r.to} (${r.changedCount} changed file(s), platform: ${r.platform})`);
        if (r.tripwireHit) say(`TRIPWIRE hit (${r.tripwires.slice(0, 5).join(", ")}): all QA cases flagged`);
        if (r.sharedCases.length) {
          say(`Affected shared QA cases (${r.sharedCases.length}, ~${r.sharedMinutes} min):`);
          for (const c of r.sharedCases.slice(0, 20)) say(`  - ${c.id} [${c.priority}] ${c.title} (${c.reason})`);
          if (r.sharedCases.length > 20) say(`  …and ${r.sharedCases.length - 20} more (run qa-run to write the full checklist)`);
        } else say("Affected shared QA cases: none");
        if (r.affected.length) {
          say("Affected game QA docs:");
          for (const a of r.affected) say(`  - ${a.path} (${a.title}): ${a.matched.slice(0, 5).join(", ")}${a.matched.length > 5 ? `, …+${a.matched.length - 5}` : ""}`);
        } else say("Affected game QA docs: none");
        if (r.unmapped.length) {
          say(`Unmapped changed files (${r.unmapped.length}): ${r.unmapped.slice(0, 10).join(", ")}${r.unmapped.length > 10 ? ", …" : ""}`);
        }
        return 0;
      }
      case "qa-run": {
        const ver = args.find((a, i) => !a.startsWith("-") && !["--from", "--to", "--platform"].includes(args[i - 1]));
        if (!ver) throw new DocError("usage: qa-run <version> [--from <ref>] [--to <ref>] [--platform android|ios|all] [--all] [--polish]");
        if (cfg.docsBranch) {
          const att = attachDocsWorktree(root, cfg, { fetch: false });
          if (!att.ok) throw new DocError(att.error);
        }
        const r = generateQaRun(root, ver, {
          from: option(args, "--from") ?? "HEAD~1",
          to: option(args, "--to") ?? "HEAD",
          platform: option(args, "--platform") ?? "all",
          includeAll: args.includes("--all"),
          includePolish: args.includes("--polish"),
          cfg,
          refresh: !args.includes("--no-refresh"),
        });
        say(`doc-keeper: ${r.message}`);
        return r.ok ? 0 : 1;
      }
      case "release-tag": {
        const version = args.find((a) => !a.startsWith("-"));
        if (!version) throw new DocError("usage: release-tag <version> [--push]");
        const r = releaseTag(root, cfg, version, { push: args.includes("--push") });
        say(`doc-keeper: ${r.message}`);
        return r.ok ? 0 : 1;
      }
      case "new-version": {
        const pos = args.filter((a, i) => !a.startsWith("-") && args[i - 1] !== "--build");
        const r = bumpFeatureVersion(root, cfg, pos[0], pos[1], { buildVersion: option(args, "--build") ?? null, ab: args.includes("--ab") });
        for (const w of r.warnings ?? []) say(`WARN: ${w}`);
        say(`doc-keeper: ${r.message}`);
        return r.ok ? 0 : 1;
      }
      case "vc-new": {
        const ver = args.find((a, i) => !a.startsWith("-") && args[i - 1] !== "--build" && args[i - 1] !== "--ab");
        const r = startVersion(root, cfg, ver, {
          buildVersion: option(args, "--build") ?? null,
          ab: option(args, "--ab") ?? [],
          noTag: args.includes("--no-tag"),
          push: args.includes("--push"),
        });
        if (!r.ok) {
          for (const m of r.messages ?? []) say(`doc-keeper: ${m}`);
          say(`doc-keeper: ${r.message}`);
          return 1;
        }
        for (const m of r.messages) say(`doc-keeper: ${m}`);
        if (r.hint) say(`doc-keeper: hint: ${r.hint}`);
        for (const run of openQaRuns(root, cfg)) say(`doc-keeper: WARN: QA run ${run.rel} (${run.version} ${run.platform}) is still open: conclude it with \`${concludeCommand(run)}\``);
        return 0;
      }
      case "vc-tag": {
        const valueFlags = new Set(["--at"]);
        const pos = args.filter((a, i) => !a.startsWith("-") && !valueFlags.has(args[i - 1]));
        if (!pos[0]) throw new DocError("usage: vc-tag <build> [<commit> | --at <dd/mm/yyyy>] [--push]");
        const r = vcTag(root, cfg, pos[0], { commit: pos[1] ?? null, at: option(args, "--at") ?? null, push: args.includes("--push") });
        for (const w of r.warnings ?? []) say(`WARN: ${w}`);
        say(`doc-keeper: ${r.message}`);
        return r.ok ? 0 : 1;
      }
      case "vc-diff": {
        const pos = args.filter((a) => !a.startsWith("-"));
        if (!pos[0]) throw new DocError("usage: vc-diff <fromBuild> [<toBuild>] [--json]");
        const r = vcDiff(root, cfg, pos[0], pos[1] ?? null);
        if (!r.ok) throw new DocError(r.error);
        if (args.includes("--json")) {
          say(JSON.stringify(r, null, 2));
          return 0;
        }
        const label = (s) => `${s.ref}${s.build ? ` (${s.build} / ${s.docVer})` : ""}`;
        say(`doc-keeper: vc-diff ${label(r.from)} -> ${label(r.to)}`);
        if (!r.items.length) say("Items: no change");
        else {
          say(`Items (${r.items.length}):`);
          for (const it of r.items) {
            const where = [it.group, it.subGroup].filter((v) => v && v !== "—").join(" · ");
            if (it.kind !== "changed") say(`  ${it.kind === "added" ? "+" : "-"} ${it.item}${where ? ` (${where})` : ""} ${it.kind}`);
            else say(`  ~ ${it.item}${where ? ` (${where})` : ""}: ${it.changes.map((c) => `${c.label} ${c.from || "—"} -> ${c.to || "—"}`).join(", ")}`);
          }
        }
        if (!r.docs.length) say("Docs: no change");
        else {
          say(`Docs (${r.docs.length}):`);
          for (const d of r.docs) say(`  ${d.status}\t${d.path}`);
        }
        return 0;
      }
      case "doc-diff": {
        const pos = args.filter((a) => !a.startsWith("-"));
        if (pos.length < 2) throw new DocError("usage: doc-diff <slug> <fromBuild> [<toBuild>]");
        const r = docDiff(root, cfg, pos[0], pos[1], pos[2] ?? null);
        if (!r.ok) throw new DocError(r.error);
        say(r.diff || `doc-keeper: ${pos[0]} is the same in ${r.from.ref} and ${r.to.ref}`);
        return 0;
      }
      case "feature-folder": {
        const slug = args.find((a) => !a.startsWith("-"));
        if (!slug) throw new DocError("usage: feature-folder <slug>");
        if (cfg.docsBranch) {
          const att = attachDocsWorktree(root, cfg, { fetch: false });
          if (!att.ok) throw new DocError(att.error);
        }
        const r = featureFolder(root, cfg, slug);
        for (const m of r.moves ?? []) say(`  moved ${m.from} -> ${m.to}`);
        say(`doc-keeper: ${r.message}`);
        return r.ok ? 0 : 1;
      }
      case "vc-check": {
        const r = checkVersionControl(root, cfg, { file: option(args, "--file") ?? null });
        if (!option(args, "--file")) r.warnings.push(...releaseWarnings(root, cfg));
        if (args.includes("--json")) {
          say(JSON.stringify(r, null, 2));
          return r.ok ? 0 : 1;
        }
        for (const i of r.issues) say(`ERROR [${i.kind}] ${i.message}`);
        for (const w of r.warnings) say(`WARN  [${w.kind}] ${w.message}`);
        say(`doc-keeper: vc-check (${r.vcFile ?? "none"}): ${r.issues.length} error(s), ${r.warnings.length} warning(s)`);
        return r.ok ? 0 : 1;
      }
      case "vc-status": {
        const r = getVcStatus(root, cfg, {
          file: option(args, "--file") ?? null,
          part: option(args, "--part") ?? null,
          status: option(args, "--status") ?? null,
          item: option(args, "--item") ?? null,
          pic: option(args, "--pic") ?? null,
        });
        if (!r.ok) throw new DocError(r.error);
        if (args.includes("--json")) {
          say(JSON.stringify(r, null, 2));
          return 0;
        }
        say(`doc-keeper: vc-status (${r.vcFile}, ${r.totalItems} item(s))`);
        for (const p of VC_PARTS) {
          const c = r.counts[p];
          const active = c.todo + c.in_progress + c.done + c.verified + c.blocked + c.recheck;
          if (!active) continue;
          say(`  ${p.toUpperCase().padEnd(4)} verified=${c.verified} done=${c.done} in_progress=${c.in_progress} todo=${c.todo} blocked=${c.blocked} recheck=${c.recheck}`);
        }
        if (r.needsAttention.length) {
          say(`Needs attention (${r.needsAttention.length}):`);
          for (const a of r.needsAttention) say(`  - ${a.item} [${a.part}=${a.status}]${a.notes && a.notes !== "—" ? ` — ${a.notes}` : ""}`);
        }
        if (r.waitingConfirmation.length) {
          say(`Waiting for confirmation (${r.waitingConfirmation.length}):`);
          for (const w of r.waitingConfirmation) say(`  - ${w.item} [${w.part}=done]${w.notes && w.notes !== "—" ? ` — ${w.notes}` : ""}`);
        }
        if (r.items.length) {
          say(`Items (${r.items.length}):`);
          for (const it of r.items) {
            const parts = VC_PARTS.map((p) => {
              const extra = [it[`${p}Pic`], toDmy(it[`${p}Deadline`])].filter((v) => v && v !== "—" && v !== "-");
              return `${p === "gd" || p === "qa" ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1)}=${it[p] || "—"}${extra.length ? ` (${extra.join(", ")})` : ""}`;
            });
            const group = [it.group, it.subGroup].filter((v) => v && v !== "—" && v !== "-").join(" / ") || "—";
            say(`  - ${it.item} (${group} | ${it.change || "—"}): ${parts.join(" ")}`);
          }
        }
        const suggestions = option(args, "--file") ? [] : releaseSuggestions(root, cfg);
        if (suggestions.length) {
          say(`Release suggestions (${suggestions.length}):`);
          for (const s of suggestions) say(`  - ${s.message}`);
        }
        return 0;
      }
      case "vc-set": {
        const file = option(args, "--file") ?? null;
        const batchPath = option(args, "--batch");
        if (batchPath !== undefined) {
          const raw = batchPath === "-" ? fs.readFileSync(0, "utf8") : fs.readFileSync(path.resolve(batchPath), "utf8");
          const entries = raw
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
            .map((l, idx) => {
              try {
                return JSON.parse(l);
              } catch (e) {
                throw new DocError(`vc-set --batch line ${idx + 1}: invalid JSON (${e.message})`);
              }
            });
          const r = setVcStatusBatch(root, cfg, entries, { file });
          if (!r.ok) throw new DocError(r.error);
          for (const w of r.warnings ?? []) say(`WARN: ${w}`);
          say(`doc-keeper: ${r.message}`);
          return 0;
        }
        const valueFlags = new Set(["--file", "--evidence", "--note", "--batch", "--pic", "--deadline"]);
        const pos = args.filter((a, i) => !a.startsWith("-") && !valueFlags.has(args[i - 1]));
        const pic = option(args, "--pic");
        const deadline = option(args, "--deadline");
        if (pos.length < 2 || (pos.length < 3 && pic === undefined && deadline === undefined)) {
          throw new DocError('usage: vc-set <item> <part> [<status>] [--evidence "<text>"] [--pic <name>] [--deadline <dd/mm/yyyy>] [--file <path>]');
        }
        const r = setVcStatus(root, cfg, {
          file,
          item: pos[0],
          part: pos[1],
          status: pos[2] ?? null,
          evidence: option(args, "--evidence") ?? option(args, "--note") ?? "",
          pic,
          deadline,
        });
        if (!r.ok) throw new DocError(r.error);
        for (const w of r.warnings ?? []) say(`WARN: ${w}`);
        say(`doc-keeper: ${r.message}`);
        return 0;
      }
      case "vc-confirm": {
        const valueFlags = new Set(["--file", "--note"]);
        const pos = args.filter((a, i) => !a.startsWith("-") && !valueFlags.has(args[i - 1]));
        if (!pos[0]) throw new DocError('usage: vc-confirm <item> [part] [--note "<text>"] [--file <path>]');
        const r = confirmVcItem(root, cfg, {
          file: option(args, "--file") ?? null,
          item: pos[0],
          part: pos[1] ?? null,
          note: option(args, "--note") ?? "",
        });
        if (!r.ok) throw new DocError(r.error);
        say(`doc-keeper: ${r.message}`);
        return 0;
      }
      case "vc-reject": {
        const valueFlags = new Set(["--file", "--note"]);
        const pos = args.filter((a, i) => !a.startsWith("-") && !valueFlags.has(args[i - 1]));
        if (!pos[0]) throw new DocError('usage: vc-reject <item> [part] --note "<why>" [--file <path>]');
        const r = rejectVcItem(root, cfg, {
          file: option(args, "--file") ?? null,
          item: pos[0],
          part: pos[1] ?? null,
          note: option(args, "--note") ?? "",
        });
        if (!r.ok) throw new DocError(r.error);
        say(`doc-keeper: ${r.message}`);
        return 0;
      }
      case "vc-add": {
        const perPart = {};
        for (const p of VC_PARTS) {
          const pic = option(args, `--${p}-pic`);
          const deadline = option(args, `--${p}-deadline`);
          if (pic !== undefined) perPart[`${p}Pic`] = pic;
          if (deadline !== undefined) perPart[`${p}Deadline`] = deadline;
        }
        const r = addVcItem(root, cfg, {
          ...perPart,
          file: option(args, "--file") ?? null,
          group: option(args, "--group") ?? "Main Gameplay",
          subGroup: option(args, "--sub-group") ?? "",
          item: option(args, "--item") ?? "",
          change: option(args, "--change") ?? "Mới",
          doc: option(args, "--doc") ?? "—",
          docVer: option(args, "--doc-ver") ?? "—",
          gd: option(args, "--gd") ?? "todo",
          art: option(args, "--art") ?? "na",
          dev: option(args, "--dev") ?? "todo",
          qa: option(args, "--qa") ?? "todo",
          notes: option(args, "--notes") ?? "—",
        });
        if (!r.ok) throw new DocError(r.error);
        say(`doc-keeper: ${r.message}`);
        return 0;
      }
      case "vc-feature": {
        const usage = 'usage: vc-feature sync | status [--json] | <item> --commit <sha|text> [--build "<ver> (<n>)"] [--note <text>] | <item> --status done|todo|na --role gd|po --reason "<text>" [--by <name>] | <item> --clear-override  [--file <path>]';
        const valueFlags = ["--file", "--commit", "--build", "--note", "--status", "--by", "--role", "--reason"];
        for (const f of valueFlags) if (args.includes(f) && (option(args, f) ?? "--").startsWith("--")) throw new DocError(`${f} needs a value\n${usage}`);
        const pos = args.filter((a, i) => !a.startsWith("-") && !valueFlags.includes(args[i - 1]));
        if (pos.length !== 1) throw new DocError(usage);
        const file = option(args, "--file") ?? null;
        const editing = ["--commit", "--status", "--clear-override"].some((f) => args.includes(f));
        if (pos[0] === "status" && !editing) {
          const r = getFeatureStatus(root, cfg, { file });
          if (!r.ok) throw new DocError(r.error);
          if (args.includes("--json")) {
            say(JSON.stringify(r, null, 2));
            return 0;
          }
          say(`doc-keeper: vc-feature status (${r.vcFile}, ${r.items.length} item(s))`);
          for (const i of r.items) {
            const how = !i.valid ? "invalid status" : i.override ? `override: ${i.override.role} ${i.override.name} ${toDmy(i.override.date)}` : "auto";
            say(`  - ${i.item}: ${i.status || "—"} (${how}), build ${i.build || "—"}`);
          }
          return 0;
        }
        const r =
          pos[0] === "sync" && !editing
            ? syncFeatureStatus(root, cfg, { file })
            : setFeature(root, cfg, {
                file,
                item: pos[0],
                commit: option(args, "--commit"),
                build: option(args, "--build"),
                note: option(args, "--note"),
                status: option(args, "--status"),
                by: option(args, "--by"),
                role: option(args, "--role"),
                reason: option(args, "--reason"),
                clearOverride: args.includes("--clear-override"),
              });
        if (!r.ok) throw new DocError(r.error);
        for (const w of r.warnings) say(`WARN: ${w}`);
        say(`doc-keeper: ${r.message}`);
        return 0;
      }
      case "export-figma": {
        const slug = args.find((a, i) => !a.startsWith("-") && args[i - 1] !== "--scale") ?? null;
        const scale = Number(option(args, "--scale")) || 2;
        const r = await exportFigmaImages(root, cfg, { slug, scale });
        for (const e of r.exported) say(`exported ${e.file} <- node ${e.node} (${Math.round(e.bytes / 1024)} KB)`);
        for (const err of r.errors) say(`ERROR: ${err}`);
        say(`doc-keeper: ${r.message}`);
        return r.ok ? 0 : 1;
      }
      case "migrate": {
        const dryRun = args.includes("--dry-run");
        const push = args.includes("--push");
        const r = migrateDocsToV2(root, { dryRun, push });
        for (const m of r.moves ?? []) say(`  ${dryRun ? "would move" : "moved"} [${m.kind}] ${m.from} -> ${m.to}`);
        for (const s of r.skipped ?? []) say(`  skipped ${s.from} (${s.reason})`);
        say(`doc-keeper: ${r.message}`);
        return r.ok ? 0 : 1;
      }
      case "restructure": {
        if (cfg.docsBranch) {
          const att = attachDocsWorktree(root, cfg, { fetch: false });
          if (!att.ok) throw new DocError(att.error);
        }
        const dryRun = args.includes("--dry-run");
        const r = restructureDocs(root, cfg, { dryRun });
        for (const m of r.moves) say(`  ${dryRun ? "would move" : "moved"} [${m.kind}] ${m.from} -> ${m.to}`);
        for (const w of r.writes) if (w.from === w.to) say(`  ${dryRun ? "would rewrite" : "rewrote"} ${w.from}`);
        for (const w of r.warnings) say(`WARN: ${w}`);
        for (const h of r.hints ?? []) say(`HINT: ${h}`);
        say(`doc-keeper: ${r.message}`);
        return r.ok ? 0 : 1;
      }
      case "game-info":
        return await gameInfo(root, args);
      default:
        say(`doc-keeper: unknown command "${cmd}"\n${HELP}`);
        return 1;
    }
  } catch (e) {
    if (e instanceof DocError) {
      say(`doc-keeper: ${e.message}`);
      return 1;
    }
    throw e;
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code ?? 0),
  (e) => {
    try {
      const root = topLevel(process.cwd());
      if (root) fs.appendFileSync(path.join(stateDir(root), "crash.log"), `[${new Date().toISOString()}] ${process.argv.slice(2).join(" ")}\n${e?.stack ?? e}\n`);
    } catch {
      /* nothing to log to */
    }
    say(`doc-keeper: ${e?.message ?? e}`);
    process.exit(1);
  },
);
