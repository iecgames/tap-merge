---
name: doc-progress
description: Audit every item in docs/features/0-overview/version-control.md against the actual codebase and docs, update real statuses in batch with evidence, run vc-check and lint, and produce a concise per-discipline progress report (GD, Art, Dev, QA, with PIC and deadlines). Pure-Markdown replacement for gd-report (and sync-audit part of gd-sync). Use when the user asks for a full version progress report or codebase audit ("viết report tiến độ", "lập báo cáo v10/v20", "audit version control", "check progress vs code").
argument-hint: "[version, e.g. 1.0.0 to compare with, or a 2.7.0 file docs/version-control/1.0.0-v10.md]"
---
<!-- Installed by doc-keeper from .doc-keeper/skills/doc-progress/ -->

# Version Control Progress Audit & Report (Pure Markdown)

Audits `docs/features/0-overview/version-control.md` (one file, always the latest version: one `### <Group>` table per group, part cells `status · PIC · dd/mm/yyyy`; older versions are git tags `docs/<build>-<docVer>`; a 2.7.0 repo still has `docs/version-control/<build>-<vN>.md`) against the real codebase and docs, updates statuses with evidence, and summarizes progress across `GD`, `Art`, `Dev`, and `QA` (each with its PIC and Deadline). Feature specs live in `docs/features/<dir>[/<sub>]/` (`1-main-gameplay`, `3-monet/iaa`, …), or in item folders `<dir>/<item>/`.

---

## 1. Sync & Locate the Version Control File

1. Pull the latest docs from `origin/docs`:
   ```sh
   .doc-keeper/doc-keeper.bat sync
   ```
2. Inspect the current Version Control table and run structural checks:
   ```sh
   .doc-keeper/doc-keeper.bat vc-status --json [--file <path>]
   .doc-keeper/doc-keeper.bat vc-check --json [--file <path>]
   .doc-keeper/doc-keeper.bat vc-diff <previous build>        # what changed since the last tagged version (items + docs)
   .doc-keeper/doc-keeper.bat lint --json
   ```
3. If no Version Control file exists yet, create one first with `.doc-keeper/doc-keeper.bat vc-new <vN> --build <x.y.z>` (or `init-docs`). If `vc-check` warns `ungrouped-feature` or `legacy-layout`, or the table still has a PO column, suggest `.doc-keeper/doc-keeper.bat restructure --dry-run` to the user.

---

## 2. Audit Each Row Against the Codebase & Docs

For every active row (`Change` ≠ `Giữ`, or any row with non-`na` statuses):
1. Read its linked feature spec (`docLink` under `docs/features/<group>/`). Note if the spec is missing, empty, or still has unresolved `TBD` / `cần xác nhận` markers.
2. Check `docs/INDEX.md`, `docs/ARCHITECTURE.md`, and the actual codebase (scripts, configs, prefabs, scenes, tests) to verify what is implemented vs. missing.
3. For larger versions (10+ rows), split the codebase inspection by group (`Overview`, `Main Gameplay`, `Meta Game`, `Monet` / `Economy` / `IAA` / `IAP`, `Others`, then `AB Test`) and verify surprising findings directly.

---

## 3. Record Findings in Batch

Update all changed statuses in one atomic write using `vc-set --batch -` (always supply concrete file paths or commit SHAs as `evidence` for `done` / `blocked` / `recheck`):

```sh
.doc-keeper/doc-keeper.bat vc-set --batch - <<'EOF'
{"item":"Game Overview","part":"gd","status":"done","evidence":"docs/features/0-overview/overview.md complete"}
{"item":"Game Overview","part":"dev","status":"in_progress","evidence":"Assets/_Project/Scripts/Core/GameLoop.cs partial"}
EOF
```

Rules:
- Never set `verified` on your own — `verified` is reserved for human confirmation (`vc-confirm`).
- Never mark `qa` as `done` from code inspection alone — check `docs/qa/runs/*.md` for actual QA run evidence. When a build's test is finished, a newer build exists or a new version starts, conclude the open run with `qa-runner conclude` (it saves QA's ticks, gates on P0/failures, closes the issue).
- Refresh the `## Feature Status` table (finished and in a build, per item) with `.doc-keeper/doc-keeper.bat vc-feature sync`; record a missing Dev commit with `vc-feature "<item>" --commit <sha>`. Never override a status or clear an override on your own: only GD / PO decide that (`--status … --role gd|po --reason …`).
- Re-run `.doc-keeper/doc-keeper.bat vc-check` and `.doc-keeper/doc-keeper.bat lint` after updating.

---

## 4. Present the Progress Report

Respond in the user's language with a concise, scannable report:
1. **Overview table** by discipline (`GD`, `Art`, `Dev`, `QA`): counts of `verified`, `done`, `in_progress`, `todo`, `blocked`, `recheck`.
2. **Needs attention:** `blocked` items, `recheck` items, GD gate violations, `overdue` deadlines, group-folder issues, missing/empty docs, or `doc_version` mismatches from `vc-check`.
3. **Waiting for confirmation:** items in `done` ready for `vc-confirm` / `vc-reject`.
   Also list the `release-suggestion` / `untagged-build` warnings of `vc-check` (when to `vc-new … --push` or `vc-tag …`) as suggestions for the user; never run them yourself.
4. **Feature Status** (`vc-feature status --json`): features `done` with their build (ready for QA), and overrides that differ from the auto value (who, when, why).
5. **Biggest gaps by owner** (per PIC: what is blocking Dev/Art/QA next and which deadlines are close).

Docs are a separate branch: `docs/` is its own git worktree, on the `docs` branch in the main checkout or on `docs-wt/<worktree>` in a parallel game worktree. Edit docs only in your own worktree's `docs/`. After doc edits run `.doc-keeper/doc-keeper.bat sync --commit "<msg>" --push` (macOS: `doc-keeper.command`); it commits inside `docs/` (never on the code branch) and pushes (a parallel worktree pushes `docs-wt/<worktree>` and opens or updates its PR into `docs`). Code commits and doc commits are separate. If `docs/` is missing, run `.doc-keeper/doc-keeper.bat sync`.

If the user wants the report saved to the `docs` branch, commit and push via:
```sh
.doc-keeper/doc-keeper.bat sync --commit "docs: audit <vN> progress" --push
```
