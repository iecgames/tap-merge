---
name: doc-task
description: Work on a Version Control item in docs/features/0-overview/version-control.md and keep its per-discipline progress (GD, Art, Dev, QA: status, PIC, deadline) up to date — query what is left, set statuses with evidence, review commits against items, confirm or reject done items on the user's word, or add a new task row. Pure-Markdown replacement for gd-task, gd-review, gd-confirm, and gd-new-task. Use when the user asks to do/continue/check a feature task ("làm task ...", "what is left for dev/art/qa", "review commit", "confirm / duyệt / reject ...", "add task / thêm task").
argument-hint: "<item> | status [part] | review [sha] | confirm <item> [part] | reject <item> [part] | add <item>"
---
<!-- Installed by doc-keeper from .doc-keeper/skills/doc-task/ -->

# Version Control Task & Progress Workflow (Pure Markdown)

All Version Control tables and feature specs live as pure Markdown files on the orphan `docs` branch mounted at `docs/` (zero Google Sheets, zero separate progress branch).
Docs are a separate branch: `docs/` is its own git worktree, on the `docs` branch in the main checkout or on `docs-wt/<worktree>` in a parallel game worktree. Edit docs only in your own worktree's `docs/`. After doc edits run `.doc-keeper/doc-keeper.bat sync --commit "<msg>" --push` (macOS: `doc-keeper.command`); it commits inside `docs/` (never on the code branch) and pushes (a parallel worktree pushes `docs-wt/<worktree>` and opens or updates its PR into `docs`). Code commits and doc commits are separate. If `docs/` is missing, run `.doc-keeper/doc-keeper.bat sync`.
If the push reports a rebase conflict on `features/0-overview/version-control.md`, take the incoming version (`cd docs && git rebase origin/docs`, then `git checkout --ours features/0-overview/version-control.md` — during a rebase "ours" is origin/docs — `git add` it, `git rebase --continue`) and re-run your `vc-set` / `vc-add` / `vc-feature` commands instead of merging rows by hand; resolve other conflicts in `docs/` the same way, then `sync --push` again.

Tool: `.doc-keeper/doc-keeper.bat` (Windows) or `.doc-keeper/doc-keeper.command` (macOS).
Valid statuses: `todo`, `in_progress`, `done`, `verified`, `blocked`, `na`, `recheck`.
Parts (disciplines): `gd`, `art`, `dev`, `qa`: each part cell is `status`, `status · PIC` or `status · PIC · dd/mm/yyyy` (`status · · dd/mm/yyyy` without a PIC); there is no PO part.
Version Control file: one file, `docs/features/0-overview/version-control.md`, always the latest version (older versions are git tags `docs/<build>-<docVer>`). Under `## Scope & Progress` each group has a `### <Group>` / `### <Group> · <Sub>` heading and its own table `| Item | Change | Doc | Doc Ver | GD | Art | Dev | QA | Notes |`; A/B variants are `### AB Test · <vN>` blocks at the end. A 2.7.0 repo still has `docs/version-control/<build>-<vN>.md` until `restructure`.
Feature specs live in numbered group folders: `docs/features/<dir>[/<sub>]/<slug>.md` (`0-overview`, `1-main-gameplay`, `2-meta`, `3-monet/{economy,iaa,iap}`, `4-others`), or in an item folder `<dir>/<item>/<item>.md` (+ other docs of that item).

---

## 1. Check Status ("what is left", "còn task gì")

```sh
.doc-keeper/doc-keeper.bat vc-status --json [--part dev|art|gd|qa] [--status todo,in_progress,recheck,blocked] [--item <query>] [--pic <name>]
```

Report without changing anything:
- Per-discipline counts (`verified`, `done`, `in_progress`, `todo`, `blocked`, `recheck`), and who owns what (`<part>Pic`) by when (`<part>Deadline`); `vc-check` warns `overdue` on past deadlines.
- Open items grouped by discipline, plus `needsAttention` (`blocked` / `recheck`) and `waitingConfirmation` (`done` awaiting human confirmation).
- Run `.doc-keeper/doc-keeper.bat sync` first if you need the latest `origin/docs`.
- `vc-status` also prints **Release suggestions** (e.g. "start 1.2.0: `vc-new v20 --build 1.2.0 --push`", "build 1.0.0 has no docs tag: `vc-tag …`"). Pass them on to the user; never tag, push or start a version yourself unless the user asks.

---

## 2. Work on an Item (`doc-task <item>`)

1. **Find the item & read its spec:**
   - Run `vc-status --item "<query>" --json` to locate the exact row and its linked spec (`docLink`, relative to `docs/features/0-overview/`, e.g. `../1-main-gameplay/<slug>.md`).
   - Read the linked Markdown spec under `docs/features/<group>/` and any related code doc in `docs/INDEX.md`.
   - Check the **GD gate**: Dev / Art / QA work starts once `gd` is `done` / `verified` (or `na`).
2. **Start:**
   - Mark the discipline(s) you are working on `in_progress` immediately (no need to ask):
     ```sh
     .doc-keeper/doc-keeper.bat vc-set "<item>" dev in_progress
     ```
3. **Do the work & verify:**
   - Implement, compile/verify, and commit on a code branch (never commit `docs/` onto a code branch).
4. **Finish (always with evidence):**
   - `done`, `verified`, `blocked`, and `recheck` **require `--evidence`**:
     ```sh
     .doc-keeper/doc-keeper.bat vc-set "<item>" dev done --evidence "commit abc1234: implemented reward flow"
     ```
   - For **3 or more updates at once**, use atomic batch mode (`--batch -` reads JSONL from stdin; validates every line before writing):
     ```sh
     printf '{"item":"Game Overview","part":"gd","status":"done","evidence":"spec finalized"}\n{"item":"Game Overview","part":"dev","pic":"An","deadline":"20/12/2026"}\n' | .doc-keeper/doc-keeper.bat vc-set --batch -
     ```
   - **Part `qa`:** A code commit never marks `qa` as `done` (only a QA run / test result does). If your code change touches a feature whose `qa` is already `done` or `verified`, set it back to `recheck`:
     ```sh
     .doc-keeper/doc-keeper.bat vc-set "<item>" qa recheck --evidence "commit abc1234: changed reward formula"
     ```
   - Owner and due date (status may be left out to change only these cells):
     ```sh
     .doc-keeper/doc-keeper.bat vc-set "<item>" dev --pic "An" --deadline 20/12/2026
     ```
   - Deadlines are `dd/mm/yyyy` (`yyyy-mm-dd` is accepted too); the cell becomes `status · PIC · dd/mm/yyyy`.
   - If `vc-set` says the file `has no "Dev PIC" column; run restructure`, or `vc-check` warns `legacy-layout`, the repo still has an old layout: tell the user to run `.doc-keeper/doc-keeper.bat restructure --dry-run`.
5. **Feature Status (is it finished and in a build?):** the `## Feature Status` table has one row per Scope item; `vc-set` / `vc-confirm` / `vc-reject` / `vc-add` refresh the item's row on their own.
   - When Dev delivers the commit or a build, record it (without `--build` the lowest `build-<platform>/<ver>/<n>` tag that contains the commits is looked up):
     ```sh
     .doc-keeper/doc-keeper.bat vc-feature "<item>" --commit "abc1234" [--build "1.0.0 (16)"] [--note "<text>"]
     ```
   - After new build tags (`git fetch --tags`): `vc-feature sync`. Show the table: `vc-feature status [--json]`.
   - GD or PO who disagree with the auto status override it with a reason; it wins until cleared:
     ```sh
     .doc-keeper/doc-keeper.bat vc-feature "<item>" --status todo --role po --by "<name>" --reason "<why>"
     .doc-keeper/doc-keeper.bat vc-feature "<item>" --clear-override
     ```
   - **Never override or clear an override on your own** — only when the GD or PO tells you to, with their name, role and reason.
6. **Sync docs branch:**
   - Run `.doc-keeper/doc-keeper.bat vc-check` and `.doc-keeper/doc-keeper.bat sync --commit "docs: update <item> progress" --push` (or let the user push when ready).

---

## 3. Review Commits Against Version Control (on request)

When the user asks to review recent commits against Version Control:
1. Run `git log -n 10 --oneline` (or inspect the requested commit `<sha>` with `git show --stat <sha>`).
2. Run `vc-status --json` to list active items and their linked docs.
3. Match commits to items:
   - Only mark a part `done` when the commit genuinely satisfies the spec (use the commit SHA + short summary as `--evidence`).
   - Partial work → `in_progress`. Unrelated commits → leave untouched.
4. Apply updates via `vc-set` (or `vc-set --batch -`) and report what was recorded in 1–2 lines.

---

## 4. Confirm or Reject Done Items (human approval only)

**Never confirm (`verified`) or reject on your own — only on the user's explicit instruction.**

1. List items waiting for confirmation:
   ```sh
   .doc-keeper/doc-keeper.bat vc-status --status done --json
   ```
2. Show the user each matching item, its part, its current evidence in `Notes`, and relevant commit/file stats.
3. On the user's word:
   - Confirm (`done` → `verified`):
     ```sh
     .doc-keeper/doc-keeper.bat vc-confirm "<item>" [part] [--note "<optional note>"]
     ```
   - Reject (`done`/`verified` → `in_progress`, requires `--note`):
     ```sh
     .doc-keeper/doc-keeper.bat vc-reject "<item>" [part] --note "<reason>"
     ```
   - If the user rejects without giving a reason, ask for the reason first.

---

## 5. Add a New Task Row (on request)

1. Check for duplicates first via `vc-status --json`.
2. Show the proposed row (its group heading, `Item`, `Change`, `Doc`, `Doc Ver`, statuses, PIC / Deadline) and **add only after the user confirms**:
   ```sh
   .doc-keeper/doc-keeper.bat vc-add --item "<name>" --group monet/iaa --change "Mới" --doc "../3-monet/iaa/<slug>.md" --doc-ver "v10" --gd todo --art na --dev todo --qa todo [--dev-pic "An" --dev-deadline 20/12/2026]
   ```
   The row goes into the `### Monet · IAA` table; a missing heading + table is created in schema order.
3. If the task also needs a new feature spec, create it with `.doc-keeper/doc-keeper.bat new feature <slug> --group <group>[/<sub>][/<item>]` (following the `game-doc-builder` skill).
