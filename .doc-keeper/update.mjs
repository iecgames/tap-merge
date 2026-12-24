#!/usr/bin/env node
// Updates .doc-keeper/ from the doc-keeper repo: `node .doc-keeper/update.mjs [--ref <tag|branch>] [--repo <url>]`.
// Shallow-clones the repo (your git credentials) into a temp folder, replaces .doc-keeper/ with its kit/, keeps
// doc-keeper.json, then runs setup.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const KIT = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(KIT);
const DEFAULT_REPO = "https://github.com/iecgames/doc-keeper";
const say = (s) => process.stdout.write(`${s}\n`);

function option(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

const version = (dir) => {
  try {
    return fs.readFileSync(path.join(dir, "VERSION"), "utf8").trim();
  } catch {
    return "?";
  }
};

function main(args) {
  const repo = option(args, "--repo") ?? DEFAULT_REPO;
  const ref = option(args, "--ref");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dk-update-"));
  try {
    const src = path.join(tmp, "src");
    const clone = spawnSync("git", ["clone", "--quiet", "--depth", "1", ...(ref ? ["--branch", ref] : []), repo, src], { encoding: "utf8", windowsHide: true });
    if (clone.status !== 0) {
      say(`doc-keeper: could not clone ${repo}${ref ? ` (${ref})` : ""}: ${String(clone.stderr).trim().split(/\r?\n/).pop()}`);
      return 1;
    }
    const kit = path.join(src, "kit");
    if (!fs.existsSync(path.join(kit, "cli.mjs"))) {
      say(`doc-keeper: ${repo} has no kit/cli.mjs; not updated`);
      return 1;
    }
    const before = version(KIT);
    fs.rmSync(KIT, { recursive: true, force: true });
    fs.cpSync(kit, KIT, { recursive: true });
    say(`doc-keeper: updated .doc-keeper/ ${before} -> ${version(KIT)}`);
    const setup = spawnSync(process.execPath, [path.join(KIT, "setup.mjs")], { cwd: ROOT, stdio: "inherit", windowsHide: true });
    return setup.status ?? 1;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

process.exitCode = main(process.argv.slice(2));
