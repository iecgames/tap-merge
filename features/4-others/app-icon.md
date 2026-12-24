---
title: MTK - App Icon & Store
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Icon app hình phím vàng, splash, icon trang store và phần store listing còn thiếu
terms: [app icon, launcher icon, splash, store listing, play console]
links: [docs/art/key-art.md]
---

# MTK - App Icon & Store

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../0-overview/version-control.md)
- **Nguồn:** `Tools/art/draw_icon.py`, `android/app/src/main/res/`

## Summary of Changes (v10)
- `U01`: Icon vẽ lại theo góc nhìn mới của phím (MTK-8).

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Icon trên trang store | TBD - cần xác nhận icon cũ đã đăng chưa. Đề xuất: đã đăng thì thay bằng `ic_app.png` | A: thay / B: giữ | PO | open |
| `EC-02` | Ảnh, video, mô tả store | TBD - chưa có trong repo. Đề xuất: chụp sau khi duyệt art | — | PO | open |

## Full Specification
- Tên app trên máy: `My Tiny Keycap`.
- Package: `com.my.tiny.keycap`.
- Hình: phím vàng trên đế trắng, nền tia tím.
- Icon launcher đủ 5 mật độ màn hình, dạng adaptive.
- Splash dùng cùng hình.
- Icon store `512 × 512`: `android/app/src/main/res/drawable/ic_app.png`.

## Change Details

### `U01` — Icon mới
- **Requirement:** icon cùng góc nhìn với phím trong game.
- **Acceptance criteria:**
  - [ ] Icon trên launcher không bị cắt ở khung tròn và khung vuông.
- **Wireframe / Art:** chạy `draw_icon.py`.
- **Asks:**
  - **GD:** —
  - **Art:** duyệt icon.
  - **Dev:** đã code.
  - **QA:** xem icon trên 2 launcher (chưa ai xem trên launcher thật).
