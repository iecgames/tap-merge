---
title: MTK - Audio
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: 4 bộ tiếng phím theo switch, tiếng nổ, và phần âm thanh còn thiếu
terms: [audio, sound, switch sound, matcha, quiet, clicky, normal, music, haptic]
links: [docs/features/4-others/settings.md, docs/features/2-meta/collection.md]
---

# MTK - Audio

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../0-overview/version-control.md)
- **Nguồn:** `src/game/game.js` (`SWSND`, `click`, `introBoom`), `public/assets/sfx/`

## Summary of Changes (v10)
- `U01`: Tiếng phím theo switch.

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Tiếng cho merge, mở quà, mua, thắng boss | Chưa có. Đề xuất: thêm 4 tiếng này ở bản sau | A: giữ im / B: thêm 4 tiếng | GD | open |
| `EC-02` | Nhạc nền | Chưa có. Đề xuất: không thêm, để nổi tiếng phím | A: không / B: có, kèm nút tắt riêng | GD | open |

## Full Specification

### Tiếng phím
| Switch đang gắn | Bộ tiếng |
| --- | --- |
| Không gắn | `matcha` |
| Red | `quiet` |
| Blue | `clicky` |
| Brown | `normal` |

- Mỗi bộ có 2 file: nhấn xuống và nhả lên.
- Cao độ và âm lượng lệch nhẹ mỗi lần để không đều đều.
- Tối đa `6` tiếng phím cùng lúc.
- Auto không phát tiếng phím.

### Tiếng khác
- Tiếng nổ của intro và BOOM: tạo bằng code, không có file.

## Change Details

### `U01` — Tiếng phím
- **Requirement:** đổi switch thì đổi tiếng.
- **Acceptance criteria:**
  - [ ] Gắn lần lượt Red, Blue, Brown: nghe 3 tiếng khác nhau.
- **Wireframe / Art:** không cần art; 8 file mp3 đã có.
- **Asks:**
  - **GD:** duyệt tiếng, chốt EC-01, EC-02.
  - **Art:** không cần.
  - **Dev:** đã code.
  - **QA:** nghe trên loa ngoài và tai nghe.
