// pi project extension of doc-keeper (written by node .doc-keeper/setup.mjs; removed by --uninstall).
// Before the first run of a session it runs `node .doc-keeper/hooks/agent.mjs session-start --agent pi`, which merges
// finished doc updates when it is safe and prints hook JSON, and shows its text as a message. It never fails a session.
import { spawnSync } from "node:child_process";
import path from "node:path";

/** The repo root around cwd, or cwd. */
function rootOf(cwd) {
  try {
    const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8", timeout: 4000, windowsHide: true });
    return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : cwd;
  } catch {
    return cwd;
  }
}

/** The additionalContext text the hook printed, or "". */
export function hookText(cwd, name) {
  try {
    const root = rootOf(cwd);
    const r = spawnSync(process.execPath, [path.join(root, ".doc-keeper", "hooks", "agent.mjs"), name, "--agent", "pi"], {
      cwd: root,
      input: "{}",
      encoding: "utf8",
      timeout: 8000,
      windowsHide: true,
    });
    return JSON.parse(r.stdout || "{}").hookSpecificOutput?.additionalContext ?? "";
  } catch {
    return "";
  }
}

const message = (content) => ({ customType: "doc-keeper", content, display: true });

export default function (pi) {
  let started = false;

  pi.on("before_agent_start", (_event, ctx) => {
    try {
      if (started) return undefined;
      started = true;
      const content = hookText(ctx?.cwd ?? process.cwd(), "session-start");
      return content ? { message: message(content) } : undefined;
    } catch {
      return undefined;
    }
  });

  pi.on("session_start", () => {
    started = false;
  });
}
