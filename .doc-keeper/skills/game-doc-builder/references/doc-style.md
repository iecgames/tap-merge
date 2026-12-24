# Style chuẩn cho Doc Thiết Kế Game (Markdown)

Mục tiêu: đọc nhanh, Dev / Art / QA làm theo được ngay, không cần hỏi lại, AI agent đọc và tra cứu chính xác.

## Định dạng file
- Tên file: `docs/features/<dir>/<slug>.md`, `docs/features/<dir>/<sub>/<slug>.md` hoặc thư mục item `docs/features/<dir>/<item>/<slug>.md` (chữ thường, gạch nối, vd `1-main-gameplay/level-unlock.md`, `3-monet/iap/shop.md`); slug là duy nhất trong cả `features/`.
- Tiêu đề (`title` trong front matter): `<GAME> - <Tính năng>` (vd `RTP1 - Game Result`, `DFHO - Level Unlock`).
- Version doc (`doc_version` trong front matter): `v0` (nguyên trạng), `v10` (= 1.0.0), `v20`, `v30`…; nhánh AB dùng số cuối (`v21`, `v101`).
- Khi cắt bản update bằng `.doc-keeper/doc-keeper.bat new-version <slug> <vN>`:
  - Doc được sửa tại chỗ, không tạo bản sao `history/`: bản cũ nằm trong git tag `docs/<build>-<docVer>` (xem bằng `doc-diff <slug> <build>`).
  - Chỗ thay đổi trong `## Full Specification` bọc bằng `==chỗ đổi==` kèm mã `(U03)`.
  - Nhánh AB: `new-version <slug> <vN> --ab` tạo `<thư mục doc>/ab/<slug>-<vN>.md` (`ab_of:` = bản gốc, bản gốc giữ nguyên) và thêm dòng `AB Test` vào Version Control; chỉ ghi phần khác default.

## Cấu trúc nội dung theo loại dữ liệu

| Loại nội dung | Dạng trình bày Markdown |
| --- | --- |
| Quy tắc hiển thị / trigger | Danh sách gạch đầu dòng `-`, mỗi dòng một ý |
| Remote Config | Bảng 3 cột: `Key \| Default \| Override (Platform / Build)` |
| Danh sách theo mốc (level, ngày) | Bảng: `Level \| Type \| Feature \| Timing \| Location \| Details \| Note` |
| Thông điệp (notification, popup) | Bảng: `Type \| Trigger \| Title \| Message \| ID` |
| Flow / logic từng bước | Danh sách đánh số `1. 2. 3.` kèm con số cụ thể |
| Hiệu ứng / control / VFX | Danh sách ngắn, mỗi hiệu ứng một dòng, ghi rõ điểm cần Dev/Art thống nhất |

## Quy tắc viết bắt buộc
- **Mỗi dòng một ý, có con số cụ thể** (`180 s`, `level 5`, `6 interstitial / lần`), không viết mơ hồ ("một khoảng thời gian", "nhiều lần").
- **Không sao chép lặp thông số:** tham chiếu chéo bằng link Markdown (`Xem [reward-bubble.md](reward-bubble.md)`).
- **Chưa chắc chắn:** ghi `TBD - cần xác nhận` kèm câu hỏi và đề xuất, tuyệt đối không đoán.
- **Mâu thuẫn trong tài liệu / code:** ghi lại cả hai giá trị ngay tại chỗ và đánh dấu cần xác nhận, không tự chọn một bên.
- **Tên key config:** dùng chính xác tên key trong code / Remote Config.
- **Mỗi doc chỉ chứa nội dung của chính tính năng đó** — không dán lẫn tính năng khác.

## Mẫu mục Quy tắc + Config

```markdown
## Rules
- Trigger sau khi người chơi hoàn thành level 5.
- Cooldown tối thiểu `180 s` giữa 2 lần hiển thị liên tiếp.

## Remote Config
| Key | Default | Override |
| --- | --- | --- |
| `popup_min_level` | `5` | `Android >= 1.1.0: 3` |
| `popup_cooldown_sec` | `180` | — |
```
