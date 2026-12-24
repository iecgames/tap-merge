// Local state of a clone: <git-common-dir>/doc-keeper/ (queue, locks, job logs, results, last notice). Never committed.
// Branch names go through encodeURIComponent so "feature/x" is one file name.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { commonDir } from "./git.mjs";

export const encodeBranch = (branch) => encodeURIComponent(branch);

export function stateDir(root) {
  const dir = path.join(commonDir(root), "doc-keeper");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** <state>/<kind>/<encoded name><ext>; creates the folder. */
export function stateFile(state, kind, name, ext = ".json") {
  const dir = path.join(state, kind);
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, encodeBranch(name) + ext);
}

/** An empty folder used as core.hooksPath so the repo's own hooks never run in background git commands. */
export function emptyHooksDir(state) {
  const dir = path.join(state, "no-hooks");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

/** Writes JSON through a temp file and renameSync, so readers never see half a file. */
export function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  fs.renameSync(tmp, file);
}

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

/** Is a lock holder ({pid, startedAt}) stale: older than maxAgeMs or its process gone? */
export function lockStale(holder, maxAgeMs, now = Date.now()) {
  if (!holder || !holder.startedAt) return true;
  if (now - Date.parse(holder.startedAt) > maxAgeMs) return true;
  return !pidAlive(holder.pid);
}

/** Takes a lock file. Returns { ok, tookOver, holder }; a stale lock is taken over. */
export function acquireLock(file, maxAgeMs) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(file, "wx");
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
      fs.closeSync(fd);
      return { ok: true, tookOver: attempt > 0 };
    } catch (e) {
      if (e.code !== "EEXIST") return { ok: false, holder: null };
      let holder = readJson(file);
      if (!holder) {
        // Being written right now, or garbage: judge by its age.
        try {
          holder = { pid: 0, startedAt: fs.statSync(file).mtime.toISOString() };
          if (Date.now() - fs.statSync(file).mtimeMs < 2000) return { ok: false, holder };
        } catch {
          continue;
        }
      }
      if (!lockStale(holder, maxAgeMs)) return { ok: false, holder };
      try {
        fs.unlinkSync(file);
      } catch {
        /* someone else took it over */
      }
    }
  }
  return { ok: false, holder: readJson(file) };
}

/** Refreshes startedAt of a lock this process holds (same pid), so a long job is not taken for stale. */
export function renewLock(file) {
  const holder = readJson(file);
  if (!holder || holder.pid !== process.pid) return false;
  writeJsonAtomic(file, { pid: process.pid, startedAt: new Date().toISOString() });
  return true;
}

/** Removes a lock this process holds. */
export function releaseLock(file) {
  const holder = readJson(file);
  if (holder && holder.pid === process.pid) fs.rmSync(file, { force: true });
}

/** Adds a pushed range to <state>/pending/<branch>.json (atomic). */
export function appendPending(state, branch, range) {
  const file = stateFile(state, "pending", branch);
  const data = readJson(file, { ranges: [] });
  data.ranges.push(range);
  writeJsonAtomic(file, data);
}

/** Reads and clears <state>/pending/<branch>.json; returns the list of ranges (maybe empty). */
export function takePending(state, branch) {
  const file = stateFile(state, "pending", branch);
  const taking = `${file}.${process.pid}.taking`;
  try {
    fs.renameSync(file, taking);
  } catch {
    return [];
  }
  const data = readJson(taking, { ranges: [] });
  fs.rmSync(taking, { force: true });
  return data.ranges ?? [];
}

/** True the first time a key is seen (and remembers it), so each result is reported once. */
export function reportedOnce(state, key) {
  const file = path.join(state, "notice.json");
  const data = readJson(file, { reported: [] });
  if (data.reported.includes(key)) return false;
  data.reported = [...data.reported.slice(-199), key];
  writeJsonAtomic(file, data);
  return true;
}
