---
title: MTK - Lọ màu
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: 6 lọ màu để sơn keycap, nguồn lọ, cách dùng trong Collection và giá khi thiếu
terms: [paint, paint jar, colour, recolor, lọ màu]
links: [docs/features/2-meta/collection.md, docs/features/1-main-gameplay/gift-box.md, docs/features/3-monet/iap/offer-popup.md]
---

# MTK - Lọ màu

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../0-overview/version-control.md)
- **Nguồn:** `src/game/paint.ts`, `src/game/game.js`, `src/game/config.ts` (`jar`)

## Summary of Changes (v10)
- `U01`: 6 lọ màu, dùng trong Collection (MTK-6).

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Đổi màu bằng cách ghép 2 cap khác màu | Không làm, màu chỉ đến từ lọ | — | PO | decided |
| `EC-02` | Lọ thừa khi cap yêu thích đã đủ màu | Lọ nằm lại trong kho. Đề xuất: giữ cho bản đầu | A: giữ / B: đổi lọ lấy kim cương | GD | open |

## Full Specification

### Màu
- 6 màu: Red, Orange, Yellow, Green, Blue, Purple.
- Sơn đổi màu thân cap; viền, mắt, má, tai và phụ kiện giữ màu gốc.
- Dùng được cho cả 8 cap, mọi cấp.

### Nguồn lọ
- Quà trên bàn merge: `15%` mỗi quà (trừ quà đầu tiên).
- Thắng boss: `1` lọ.
- Gói Starter pack và Big merge chest, xem [iap-packs](../3-monet/iap/iap-packs.md).
- Mua lẻ trong Collection: 1 ads hoặc `2` kim cương, ra đúng màu đang chọn.
- Lọ từ quà, boss và gói: màu random.

### Cách dùng
1. Collection → chọn cap → chọn màu: xem trước ngay trên cap ở cả 3 cấp.
2. Có lọ: nút Paint, trừ 1 lọ.
3. Hết lọ: nút Get paint, mở [offer-popup](../3-monet/iap/offer-popup.md).
4. Đã sơn 1 lần thì cap đó giữ màu này vĩnh viễn, đổi qua lại miễn phí.

## Remote Config
| Key (`MTK_Game_Parameters`) | Default | Override |
| --- | --- | --- |
| `jar.giftChance` | `0.15` | — |
| `jar.perBoss` | `1` | — |
| `jar.gems` | `2` | — |

## Change Details

### `U01` — Lọ màu
- **Requirement:** thêm lọ màu, 6 màu, dùng trong Collection.
- **Acceptance criteria:**
  - [ ] Sơn Kitty màu Yellow: thân vàng, viền và mặt giữ nguyên, phím trên màn chính đổi theo.
  - [ ] Sơn xong đổi về Original rồi về Yellow: không mất thêm lọ.
  - [ ] Tắt app mở lại: màu còn nguyên.
- **Wireframe / Art:** 6 hình lọ `jar_*` (đã có).
- **Asks:**
  - **GD:** duyệt doc.
  - **Art:** duyệt 6 màu trên cả 8 cap.
  - **Dev:** đã code.
  - **QA:** chạy acceptance criteria.
