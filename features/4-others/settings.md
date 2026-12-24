---
title: MTK - Settings
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Popup Settings - bật tắt tiếng, chính sách, liên hệ và nút Reset
terms: [settings, sound toggle, privacy policy, contact us, reset]
links: [docs/features/4-others/audio.md, docs/features/2-meta/home-screen.md]
---

# MTK - Settings

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../0-overview/version-control.md)
- **Nguồn:** `src/game/game.js` (`openSettings`), `src/main.ts`, `android/app/build.gradle`

## Summary of Changes (v10)
- `U01`: Đặc tả Settings.

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Nút Reset trên bản release | Người chơi xoá sạch được tiến trình sau 1 lần hỏi lại. Đề xuất: **A** | A: ẩn ở bản release / B: giữ | GD | open |

## Full Specification
| Thành phần | Việc làm |
| --- | --- |
| Sound | Bật / tắt mọi tiếng, xem [audio](audio.md) |
| Privacy Policy | Mở trang chính sách trong trình duyệt |
| Contact us | Mở app mail, kèm sẵn phiên bản app và tên máy |
| Reset | Hỏi lại 1 lần, xoá tiến trình và chạy lại intro |
| Close | Đóng |

- Địa chỉ trang chính sách và mail hỗ trợ đặt trong `android/app/build.gradle`.
- Reset không xoá các gói đã mua.
- App không có cheat; giữ phím để tự tap chỉ chạy trên trình duyệt khi dev.

## Change Details

### `U01` — Settings
- **Requirement:** đúng bảng trên.
- **Acceptance criteria:**
  - [ ] Tắt Sound: mọi tiếng im, tắt app mở lại vẫn tắt.
  - [ ] Privacy Policy và Contact us mở đúng app ngoài.
- **Wireframe / Art:** không cần art (popup chuẩn).
- **Asks:**
  - **GD:** duyệt doc, chốt EC-01.
  - **Art:** không cần.
  - **Dev:** đã code; EC-01 chờ chốt.
  - **QA:** chạy acceptance criteria.
