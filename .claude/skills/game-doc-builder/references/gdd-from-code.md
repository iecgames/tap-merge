# Viết GDD từ code có sẵn (mọi ngôn ngữ)

Dùng khi game đã có code nhưng chưa có doc, hoặc thiếu doc cho một tính năng. Không cần parser riêng cho từng ngôn ngữ: agent đọc code, người duyệt.

## 1. Tìm điểm bắt đầu

| Code | Đọc trước |
| --- | --- |
| Unity (C#) | Scene, prefab, ScriptableObject, rồi tới script |
| TypeScript / JavaScript | `package.json`, `index.html`, file main, object config, event handler, timer, storage |
| Java / Kotlin (Android) | `AndroidManifest.xml`, activity, callback của billing / ads, SharedPreferences |
| Swift / Objective-C (iOS) | `Info.plist`, app delegate / scene, view controller, StoreKit, UserDefaults |
| Ngôn ngữ khác | File khởi động, màn hình, config, save, timer, gọi mạng |

- Game nhiều phần (vd web + lớp native): đọc cả hai, một tính năng vẫn là một doc.
- Bỏ qua thư viện, SDK, code sinh tự động và thư mục build.

## 2. Liệt kê tính năng, chờ người dùng duyệt

- Lập bảng: `Tính năng | Nhóm | File code chính | Doc đã có?`, nhóm theo `version-control-layout.md`.
- **Chờ người dùng chốt danh sách rồi mới viết doc.**

## 3. Viết từng doc

- Tạo file bằng `new feature <slug> --group <group>` rồi điền theo mục B của `SKILL.md`.
- Mô tả **hành vi người chơi thấy**, không mô tả class hay hàm.
- Mỗi con số lấy đúng từ code / config. Không thấy trong code → `TBD - cần xác nhận`, không đoán.
- Code và doc cũ khác nhau → ghi cả hai giá trị, đánh dấu cần xác nhận.
- Hành vi lạ, hoặc tình huống code không xử lý → một dòng `EC-xx` trạng thái `open` kèm phương án A / B / C. Không tự coi là đúng thiết kế.
- `status: draft`, ô `GD` để `todo`: GD duyệt, agent không tự duyệt.
- Khai báo code mà doc mô tả trong front matter (đường dẫn tính từ gốc repo, chỉ file thật sự liên quan):

```yaml
source_code: [src/game/shop.ts, src/platform/billing/**]
```

- **Không dùng `code:` cho doc tính năng.** `code:` dành cho doc `type: code`, loại doc được agent tự cập nhật.

## 4. Kiểm tra

1. Đọc lại từng doc so với code, sửa chỗ sai.
2. `.doc-keeper/doc-keeper.bat confirm docs/features/<dir>/<slug>.md`: ghi `source_checked`, giữ nguyên `status` và nội dung.
3. So `git ls-files` với các `source_code`: báo người dùng những file gameplay chưa doc nào nhắc tới.
4. Chạy `lint`, `vc-check`, `index` rồi `sync --commit "<msg>" --push`.

## Khi code thay đổi về sau

- `.doc-keeper/doc-keeper.bat status` báo:
  - `code moved since the last check`: code đã đổi từ lần kiểm tra trước.
  - `source code never checked`: doc chưa được kiểm tra lần nào.
- Đây chỉ là **cảnh báo**. Đọc phần code đã đổi, báo người dùng doc còn đúng không, đề xuất chỗ sửa.
- **Không tự sửa GDD.** Người dùng đồng ý thì sửa, rồi `confirm` lại. Doc vẫn đúng thì chỉ cần `confirm`.
