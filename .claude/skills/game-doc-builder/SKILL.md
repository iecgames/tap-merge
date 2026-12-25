---
name: game-doc-builder
description: Build and update pure-Markdown game design docs, Version Control checklists, and Backlog in any game repo using doc-keeper 2.8 (docs/ orphan branch, numbered feature group folders 0-overview…4-others with item folders, one Version Control file with one table per group and older versions as docs/<build>-<docVer> git tags, vc-diff / doc-diff, U01 change codes, EC-01 edge cases, GD gate with "status · PIC · dd/mm/yyyy" cells, Figma image export).
---
<!-- Installed by doc-keeper from .doc-keeper/skills/game-doc-builder/ -->

# Game Doc Builder (Pure Markdown · doc-keeper 2.8)

Dựng và cập nhật bộ doc thiết kế game dạng **Markdown thuần trong Git** (nhánh orphan `docs`, gắn worktree tại `docs/`). Không dùng Google Docs, không dùng Google Sheets, không dùng HTML renderer. GD, Art, Dev, QA và AI agent cùng đọc/sửa một nguồn duy nhất qua `.doc-keeper/doc-keeper.bat` (Windows) hoặc `.doc-keeper/doc-keeper.command` (macOS).

Người dùng mục tiêu: Game Designer / Product Owner game mobile F2P (và team Dev / Art / QA). Đọc tiếng Việt, giữ thuật ngữ tiếng Anh. Ngắn gọn, trực diện, không giải thích khái niệm cơ bản.

## Nguyên tắc nền

- **Không tự suy luận.** Thiếu số / không rõ / mâu thuẫn → ghi `TBD - cần xác nhận` + đề xuất và hỏi. Edge case chưa chốt → đưa vào bảng `## Open Decisions & Edge Cases` kèm phương án A/B/C, không điền giá trị đoán.
- **Hỏi bằng danh sách chữ, mỗi câu kèm "Đề xuất: …".**
- **Gạch đầu dòng, không văn xuôi.** Mỗi dòng một ý, có số cụ thể (`180 s`, `level 5`, `6 interstitial`), mỗi thông số chỉ nằm ở một chỗ, tham chiếu chéo bằng tên doc / link Markdown / mã thay đổi (`U01`, `EC-01`).
- **Monet đã xác nhận:** ghi đúng giá trị đọc được, không hỏi lại.
- **Event Tracking: không can thiệp.** Không tự ý tạo hoặc sửa doc Event Tracking.
- **Version doc ≠ version build:** doc dùng `v0` (nguyên trạng), `v10` (= 1.0.0), `v20`, `v30`…; nhánh AB tăng số cuối (`v21`, `v101`). Hiển thị chính là `doc_version`, số build (`build_version`) là thông tin phụ.
- **Kết quả AB** ghi theo `%` so với default.
- Đọc thêm:
  - `references/doc-style.md` — quy tắc trình bày bảng, quy tắc viết, format thông số.
  - `references/gdd-from-code.md` — viết GDD từ code có sẵn, mọi ngôn ngữ (Unity, TypeScript, Java…), và cách xử lý khi code đổi.
  - `references/version-control-layout.md` — nhóm & thư mục chuẩn (`0-overview` / `1-main-gameplay` / `2-meta` / `3-monet`: economy, iaa, iap / `4-others`), item folder, bảng Version Control theo nhóm, tag phiên bản & so sánh, Backlog ICE, kiểm tra lệch.

## Cấu trúc file (trong worktree `docs/` trên nhánh `docs`)

```text
docs/
├── INDEX.md                       # [GENERATED] Từ điển thuật ngữ, danh sách doc theo nhóm, Code -> doc
├── ARCHITECTURE.md                # [GENERATED] Code units, dependencies, scenes/prefabs
├── features/
│   ├── 0-overview/
│   │   ├── overview.md            # Game Overview + bảng `## Versions` (các tag docs/<build>-<docVer>)
│   │   ├── version-control.md     # Version Control: 1 file, luôn là bản mới nhất, 1 bảng / nhóm (### Main Gameplay, ### Monet · IAA, ### AB Test · v21)
│   │   └── backlog.md             # Backlog & ý tưởng AB Test (chấm điểm ICE)
│   ├── 1-main-gameplay/<slug>.md  # Doc tính năng theo nhóm (type: feature, doc_version: v10/v20...)
│   ├── 1-main-gameplay/<item>/<item>.md, <item>/<doc>.md  # Item nhiều doc (`feature-folder <item>`)
│   ├── 2-meta/<slug>.md
│   ├── 3-monet/{economy,iaa,iap}/<slug>.md
│   ├── 4-others/<slug>.md
│   └── <group>/ab/<slug>-v11.md   # Biến thể A/B (`new-version --ab`); bản cũ nằm trong git tag, không tạo history/ mới
├── art/                           # Spec Art, UI/UX, Audio
├── code/                          # Doc kỹ thuật tự động đồng bộ với code (type: code)
├── qa/                            # QA areas, test plan, test cases (`code:` globs cho `qa-impact`)
├── decisions/                     # ADRs
├── guides/                        # Onboarding, build & release
└── img/<slug>/                    # Ảnh wireframe / art (xuất từ Figma hoặc thêm trực tiếp)
```

## Quy trình

Docs are a separate branch: `docs/` is its own git worktree, on the `docs` branch in the main checkout or on `docs-wt/<worktree>` in a parallel game worktree. Edit docs only in your own worktree's `docs/`. After doc edits run `.doc-keeper/doc-keeper.bat sync --commit "<msg>" --push` (macOS: `doc-keeper.command`); it commits inside `docs/` (never on the code branch) and pushes (a parallel worktree pushes `docs-wt/<worktree>` and opens or updates its PR into `docs`). Code commits and doc commits are separate. If `docs/` is missing, run `.doc-keeper/doc-keeper.bat sync`.

### A. Khởi tạo & đồng bộ
1. Đồng bộ nhánh `docs`: `.doc-keeper/doc-keeper.bat sync`
2. Khởi tạo cấu trúc lần đầu (nếu repo chưa có): `.doc-keeper/doc-keeper.bat init-docs --commit --push`
3. Sau khi sửa doc, kiểm tra lỗi và tạo lại `INDEX.md`:
   - `.doc-keeper/doc-keeper.bat lint`
   - `.doc-keeper/doc-keeper.bat vc-check`
   - `.doc-keeper/doc-keeper.bat index`
   - `.doc-keeper/doc-keeper.bat sync --commit "docs: <mô tả>" --push`

### B. Tạo doc tính năng mới
Game có code nhưng chưa có doc: làm theo `references/gdd-from-code.md`.

1. Kiểm kê đủ tính năng trong project theo danh mục chuẩn trong `references/version-control-layout.md` (ghi rõ cả hạng mục "Chưa có trong project").
2. Tạo file từ template trong thư mục nhóm: `.doc-keeper/doc-keeper.bat new feature <slug> --group <group>[/<sub>][/<item>] --title "<GAME> - <Tính năng>"` (vd `--group 1-main-gameplay`, `--group monet/iaa`; thêm doc vào thư mục item: `--group 1-main-gameplay/race-cards`, item còn là 1 file thì chạy `feature-folder race-cards` trước)
3. Điền đầy đủ:
   - Front matter: `doc_version: v10`, `build_version: 1.0.0`, `summary`, `terms`, `links`.
   - `## Full Specification`: đặc tả đầy đủ đọc từ code/scene (ghi nguồn) hoặc yêu cầu GD.
   - `## Open Decisions & Edge Cases`: các mã `EC-01`…
   - `## Change Details`: mỗi mã thay đổi (`U01`, `U02`…) một mục kèm yêu cầu đo được, tiêu chí nghiệm thu, wording/config, Figma/ảnh, và `Asks` cho từng part (`GD`, `Art`, `Dev`, `QA`).
4. Cập nhật dòng tương ứng trong `docs/features/0-overview/version-control.md` (dòng nằm dưới tiêu đề `### <Group>[ · <Sub>]` khớp thư mục — `vc-add --group monet/iaa` tự tạo tiêu đề; link trỏ tới `../<dir>/<slug>.md`, cột `Doc Ver` khớp `doc_version`, ô part `status · PIC · dd/mm/yyyy`).

### C. Cắt bản update mới (version mới)
1. Commit docs (`sync --commit "<msg>"`), rồi bắt đầu version mới — **chỉ khi người dùng yêu cầu** (agent chỉ gợi ý):
   - `.doc-keeper/doc-keeper.bat vc-new v20 --build 1.0.1 [--ab v21,v22] --push` → tag bản hiện tại `docs/1.0.0-v10` trên nhánh docs (`--push` đẩy tag), thêm dòng vào `## Versions` của overview, rồi cuộn `version-control.md` tại chỗ (Change → `Giữ`, trạng thái → `na`, bỏ khối AB; `--build` bắt buộc; `--ab` chỉ ghi các biến thể dự kiến vào mục `## AB Test`). Docs chưa commit → lệnh từ chối (hoặc `--no-tag`).
   - Bản cũ chưa có tag: `vc-tag <build> [<commit> | --at <dd/mm/yyyy>] --push`. So sánh: `vc-diff 1.0.0 [1.0.1]`, `doc-diff <slug> 1.0.0 [1.0.1]`.
2. Với mỗi tính năng có thay đổi ở bản này, cắt version mới cho doc tính năng:
   - `.doc-keeper/doc-keeper.bat new-version <slug> v20 --build 1.0.1`
   - Lệnh này sửa doc tại chỗ (không tạo bản sao `history/`; bản cũ nằm trong tag `docs/<build>-<docVer>`), bỏ tô vàng `==…==` cũ, giữ lại các `EC-xx` đang mở và cập nhật `doc_version: v20`.
   - Biến thể A/B: `.doc-keeper/doc-keeper.bat new-version <slug> v21 --ab` → `<thư mục doc>/ab/<slug>-v21.md` (bản gốc giữ nguyên) + dòng trong khối `### AB Test · v21` cuối Version Control.
3. Sửa trực tiếp trên `## Full Specification`, bọc chỗ đổi bằng `==…==` và gắn mã `(U03)`.
4. Mã thay đổi nối tiếp mã cuối (`U01`, `U02`…), không đánh lại. Một thay đổi chạm nhiều doc: sửa ở doc chính, doc khác ghi 1 dòng tham chiếu sang.
5. **Edge case:** khi đã chốt → đưa nội dung vào `## Full Specification` kèm `(EC-xx)`, đổi Status trong bảng từ `open` sang `decided` (ghi rõ mục áp dụng).
6. **Cột Art luôn có nội dung:** ghi rõ UI / VFX / asset + tên frame Figma, hoặc `Không cần art (<lý do>)`.
7. **Ảnh Figma:** đặt comment `<!-- figma: https://www.figma.com/design/...?...node-id=12-34 -->` ngay trên dòng ảnh Markdown `![caption](../img/<slug>/name.png)` rồi chạy:
   - `FIGMA_TOKEN=<token> .doc-keeper/doc-keeper.bat export-figma [<slug>]`

### D. Cổng duyệt & QA Impact
- **Cổng duyệt GD:** Dev / Art / QA chỉ tính hợp lệ khi cột `GD` của dòng đó trong `docs/features/0-overview/version-control.md` là `done` / `verified` (hoặc `na`). Không còn cột PO. `vc-check` báo lỗi nếu Dev/Art/QA đang chạy hoặc `done` khi GD chưa xong, và cảnh báo `overdue` khi quá Deadline.
- **PIC / Deadline:** `.doc-keeper/doc-keeper.bat vc-set "<item>" <part> --pic <tên> --deadline dd/mm/yyyy` (ô thành `status · PIC · dd/mm/yyyy`).
- **Gợi ý release:** `vc-status`, `vc-check` và thông báo đầu phiên gợi ý khi nào nên `vc-new … --push` / `vc-tag …`; chuyển gợi ý cho người dùng, không tự tag hay push.
- **Agent không tự đổi trạng thái duyệt của GD** trừ khi người dùng yêu cầu rõ ràng.
- **Repo cũ** (2.7.0 `features/main-gameplay/`, `version-control/<build>-<vN>.md`; hoặc phẳng `features/<slug>.md`, `v10.md`, cột PO): `.doc-keeper/doc-keeper.bat restructure --dry-run` rồi `restructure`, xem lại và commit; các file Version Control cũ vào `0-overview/version-control-archive/` (tag chúng bằng `vc-tag`).
- **QA Impact trước khi build:** `.doc-keeper/doc-keeper.bat qa-impact --from <tag/branch> --to HEAD`
- **Chốt snapshot release:** thường do `vc-new … --push` tạo; tag tay: `.doc-keeper/doc-keeper.bat release-tag 1.0.1-v20 --push` (tag `docs/1.0.1-v20` + dòng `## Versions`).

### E. Báo cáo sau khi sửa
- Đưa link thẳng tới từng file/mục đã sửa (`docs/features/<dir>/<slug>.md`, `docs/features/0-overview/version-control.md`).
- Liệt kê các cảnh báo còn lại từ `lint` và `vc-check` (lệch version, doc mồ côi, vi phạm cổng GD, sai thư mục nhóm, quá hạn, link hỏng).
- Cuối báo cáo: danh sách câu hỏi mở, mỗi câu kèm **Đề xuất: …**.
