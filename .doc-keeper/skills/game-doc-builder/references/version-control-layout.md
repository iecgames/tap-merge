# Chuẩn Version Control & Backlog (Markdown)

Áp dụng cho **một file duy nhất** `docs/features/0-overview/version-control.md` và `docs/features/0-overview/backlog.md`.
File Version Control luôn là **bản mới nhất**; các bản cũ là git tag `docs/<build>-<docVer>` (vd `docs/1.0.0-v10`), liệt kê
trong bảng `## Versions` của `docs/features/0-overview/overview.md`. Không tạo file `<build>-<vN>.md` mới, không tạo bản sao
`history/` mới (các file `history/` cũ được giữ nguyên).

## 1. Nhóm & thư mục doc tính năng (theo thứ tự, giống IEC Drive)

Doc tính năng nằm trong thư mục nhóm đánh số `docs/features/<dir>/<slug>.md` hoặc `docs/features/<dir>/<sub>/<slug>.md`
(nhóm lấy từ `schema.json` → `groups`, mỗi nhóm có `dir`; nhóm không có `dir` dùng `id`):

| Group (label) | Thư mục | Sub-group | Hạng mục chuẩn |
| --- | --- | --- | --- |
| Overview | `0-overview/` | — | Game Overview (`overview.md`), `version-control.md`, `backlog.md` |
| Main Gameplay | `1-main-gameplay/` | — | Level, Control, Level Unlock, Helpers, Game Result, Ingame Screen, Editor (+ tính năng riêng của game) |
| Meta Game | `2-meta/` | — | Home Screen + Loading, Profile |
| Monet | `3-monet/` | `economy/`, `iaa/`, `iap/` | Economy; SRA (Rewarded), SFA (Interstitial), Banner Ads; IAP Data, Shop, Piggy Bank, Offer |
| Others | `4-others/` | — | Remote Config, Setting, Audio / Music, Notifications, Event Tracking, Store Listing / Icon |

- Tạo doc: `.doc-keeper/doc-keeper.bat new feature <slug> --group 1-main-gameplay` (hoặc `--group "Main Gameplay"`, `--group monet/iaa`).
- **Item = 1 file hoặc 1 thư mục.** Một hạng mục chỉ có 1 doc: `features/<dir>/<slug>.md`. Khi cần nhiều doc: chạy
  `feature-folder <slug>` → `features/<dir>/<slug>/<slug>.md` (doc chính) + các doc khác cùng thư mục (chỉ 1 cấp); `history/`
  và `ab/` của nó chuyển theo, link được sửa trong toàn bộ docs. Thêm doc vào thư mục item:
  `new feature <doc> --group 1-main-gameplay/<slug>`. Tên thư mục item không được trùng tên sub-group (`economy`, `iaa`, `iap`).
- Biến thể A/B: `<thư mục doc>/ab/<slug>-<vN>.md` (tự tạo bởi `new-version <slug> <vN> --ab`; bản gốc giữ nguyên).
- Repo 2.7.0 (`features/main-gameplay/…`, `version-control/<build>-<vN>.md`) vẫn chạy bình thường (`vc-check` chỉ cảnh báo
  `legacy-layout`); chạy `.doc-keeper/doc-keeper.bat restructure --dry-run`, rồi `restructure`, xem lại và commit. Repo phẳng
  (`features/<slug>.md`, `v10.md`, có cột PO) cũng dùng `restructure`.

## 2. Bảng Version Control: một bảng cho mỗi nhóm

Dưới `## Scope & Progress`, mỗi nhóm có một tiêu đề `### <Group>` hoặc `### <Group> · <Sub>` (vd `### Monet · IAA`) và bảng riêng,
theo thứ tự schema; nhóm lạ đứng sau; các khối biến thể `### AB Test · v11` luôn ở cuối.

`| Item | Change | Doc | Doc Ver | GD | Art | Dev | QA | Notes |`

| Cột | Ý nghĩa |
| --- | --- |
| `Item` | Tên tính năng / hạng mục (Group / Sub-group lấy từ tiêu đề `###`) |
| `Change` | `Giữ` / `Đổi` / `Mới` / `A/B test` / `Mốc v0` |
| `Doc` | Link tương đối từ `0-overview/` tới doc (`[game-result](../1-main-gameplay/game-result.md)`) |
| `Doc Ver` | Version của doc (`v0`, `v10`, `v20`, `v21`) — phải khớp `doc_version:` trong front matter |
| `GD` / `Art` / `Dev` / `QA` | Ô gọn: `status`, `status · PIC` hoặc `status · PIC · dd/mm/yyyy` (không có PIC: `status · · dd/mm/yyyy`). Status hợp lệ: `todo` \| `in_progress` \| `done` \| `verified` \| `blocked` \| `na` \| `recheck` |
| `Notes` | Ghi chú chung, kèm ghi chú theo part dạng `[gd: …]`, `[dev: …]` |

- PIC / hạn: `vc-set <item> <part> --pic <tên> --deadline 20/12/2026` (nhận cả `2026-12-20`, luôn ghi `dd/mm/yyyy`); quá hạn mà
  chưa `done`/`verified`/`na` → `vc-check` cảnh báo `overdue`.
- Thêm dòng: `vc-add --item "<tên>" --group monet/iaa …` (chưa có tiêu đề nhóm thì tự tạo tiêu đề + bảng đúng thứ tự).
- Mục `## AB Test` sau các bảng chỉ ghi chú ngắn (các biến thể dự kiến, vd `vc-new v20 --build 1.0.1 --ab v21,v22`).

### Quy tắc cổng duyệt (Gate)
- Không còn cột / cổng PO.
- `Dev`, `Art`, `QA` chỉ được `in_progress` / `done` / `verified` khi `GD` đã `done` / `verified` (hoặc `na`).

### Bảng `## Feature Status` (sau `## Release Gate`)
Cho biết từng hạng mục **đã xong và đã có trong build** hay chưa, tách khỏi cột QA. Mỗi item trong Scope một dòng:

`| Item | Status | Build | Dev commit | Notes |`

- **Tự động** (tool ghi, có đuôi `(auto)`): `na` khi Art, Dev và QA đều `na`; `done` khi GD, Art, Dev đều `done` / `verified` / `na` và có build
  chứa commit Dev (Dev `na` thì không cần build); còn lại `todo`. `vc-set` / `vc-confirm` / `vc-reject` / `vc-add` tự cập nhật dòng của item
  khi file đã có bảng; `vc-feature sync` cập nhật cả bảng (tạo bảng / thêm dòng còn thiếu, không xoá dòng).
- **Build** `<ver> (<n>)` (vd `1.0.0 (16)`) = tag `build-<platform>/1.0.0/16` thấp nhất chứa mọi commit ở cột **Dev commit**. Dev ghi bằng
  `vc-feature "<item>" --commit <sha> [--build "1.0.0 (16)"] [--note "…"]`.
- **GD / PO không đồng ý:** `vc-feature "<item>" --status done|todo|na --role gd|po --reason "<lý do>" [--by <tên>]` → ô
  `todo · PO An · 23/12/2026`, lý do ở Notes `[override: PO An 23/12/2026 — …]`; luôn thắng giá trị tự động cho tới
  `vc-feature "<item>" --clear-override`. Agent không tự override / tự bỏ override.
- Vẫn đọc được tiêu đề và giá trị tiếng Việt (`Tính năng`, `Feature status`, `Commit Dev mới nhất`, `Ghi chú`; `Có` = done, `Chưa` = todo).
- `vc-new` đưa bảng về đầu version mới (status theo luật, xoá Build / Dev commit / override); `qa-run` liệt kê các dòng `done` ở mục "Ready features".

## 3. Phiên bản: tag & so sánh

- **Bắt đầu version mới:** `vc-new <vN> --build <x.y.z> [--ab v21] --push` → trước khi đổi gì, tạo tag `docs/<build cũ>-<docVer cũ>`
  trên commit của nhánh docs (đẩy tag khi có `--push`), thêm dòng vào bảng `## Versions` của overview, rồi cuộn
  `version-control.md` tại chỗ (build / doc version mới, Change → `Giữ`, status → `na`, xoá PIC / hạn / ghi chú, bỏ khối AB).
  Docs chưa commit → từ chối (commit trước bằng `sync --commit`, hoặc `--no-tag`).
- **Tag bản cũ:** `vc-tag <build> [<commit> | --at <dd/mm/yyyy>] [--push]`.
- **So sánh:** `vc-diff <fromBuild> [<toBuild>]` (dòng thêm / bớt / đổi Change, Doc Ver, status, PIC, hạn + danh sách doc đổi);
  `doc-diff <slug> <fromBuild> [<toBuild>]` (diff một doc). Thiếu `<toBuild>` = bản đang làm.
- **Gợi ý (agent chỉ gợi ý, không tự làm):** version trong ProjectSettings (`bundleVersion`) mới hơn build → `vc-new … --push`;
  có tag code `v<B>` / `release/<B>` mà chưa có tag docs → `vc-tag <B> --at <ngày> --push`; mọi part xong → release bằng `vc-new`;
  build đã qua mà chưa tag → `vc-tag <build cũ> <commit> --push`. Hiện trong thông báo đầu phiên, `vc-status` và `vc-check`.

## 4. Backlog (`docs/features/0-overview/backlog.md`)
- Gồm 2 bảng: **AB Test Ideas** và **Feature & Content Backlog**.
- Chấm điểm ưu tiên theo **ICE**: `Score = Impact × Confidence / Effort` (thang 1–5).
- Ghi rõ `Submitter`, `Date`, `Area`, và `Target` (version đích khi chốt đưa vào làm).

## 5. Kiểm tra lệch tự động (`.doc-keeper/doc-keeper.bat vc-check`)
- **Missing / Empty:** dòng có link doc nhưng file không tồn tại hoặc nội dung trống.
- **Orphan:** có doc tính năng dưới `docs/features/` (đệ quy, bỏ qua `history/`, `ab/` và file có `type` khác `feature`) nhưng không có dòng nào trỏ tới.
- **Version Mismatch:** cột `Doc Ver` khác `doc_version:` trong front matter của doc.
- **Gate Violation:** `Dev` / `Art` / `QA` đang `in_progress` / `done` / `verified` khi `GD` chưa `done` (và không phải `na`).
- **Group:** doc nằm thẳng trong `features/` → cảnh báo `ungrouped-feature`; nhóm không có trong schema → `unknown-group`;
  doc nằm sai thư mục nhóm (doc trong thư mục item của đúng nhóm là hợp lệ) → lỗi `group-mismatch`; thư mục 2.7.0 → một cảnh báo
  `legacy-layout: run restructure`. Dòng `AB Test` trỏ tới `<nhóm>/ab/<slug>-<vN>.md` hoặc `<nhóm>/<item>/ab/<slug>-<vN>.md` và có bản gốc tương ứng.
- **Overdue:** deadline đã qua mà part chưa `done` / `verified` / `na`.
- **Feature Status:** status khác luật tự động (`feature-stale`), override khác giá trị tự động (`feature-override`), `done` mà chưa có build
  (`feature-no-build`), build không chứa commit (`feature-build`), chưa có tag ở máy (`feature-build-tag`), thiếu / thừa dòng so với Scope
  (`feature-missing` / `feature-unknown`); ô status sai định dạng → lỗi `feature-invalid-status`.
- **Gợi ý release:** cảnh báo `release-suggestion` / `untagged-build` (xem mục 3).
