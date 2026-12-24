---
title: MTK - Collection
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: 21 món gắn lên phím, bonus tap theo món, cấp 5 đến 7 của keycap và cách trang bị
terms: [collection, keycap, base, switch, charm, led, aura, level 6, level 7, tap bonus, equip]
links: [docs/features/2-meta/cap-paint.md, docs/features/1-main-gameplay/merge-board.md, docs/features/1-main-gameplay/tap-effects.md]
---

# MTK - Collection

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../0-overview/version-control.md)
- **Nguồn:** `src/game/items.ts`, `src/game/economy.ts`, `src/game/game.js`

## Summary of Changes (v10)
- `U01`: Danh sách món, bonus, trang bị.
- `U02`: Mức của keycap: 5 gốc, 6 phụ kiện, 7 bản đặc biệt (MTK-6).

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Hình riêng cấp 6, 7 | Mới có bộ mèo (Belt Kitty, Ninja Kitty); 7 cap còn lại giữ hình gốc và hiện sao. Đề xuất: duyệt nét bộ mèo rồi vẽ 7 cap | A: duyệt / B: sửa nét bộ mèo trước | PO | open |
| `EC-02` | Popup của đế, switch, charm, LED | Đang hiện dòng `Perks (crit, combo...) come later` cho người chơi. Đề xuất: **A** | A: bỏ dòng này / B: giữ | GD | open |
| `EC-03` | LED chỉ có 1 món (Aura) | Đề xuất: đưa món LED mới vào [backlog](../0-overview/backlog.md) | A: giữ 1 món / B: thêm món | GD | open |

## Full Specification

![Collection](../../img/collection/collection.png)

### Danh sách món
| Loại | Số món | Món | Nguồn |
| --- | --- | --- | --- |
| Caps | 8 | Kitty, Puppy, Frog, Flame, Ghost, Cloud | Merge |
| | | Banana, Melon | Boss |
| Bases | 3 | Mint, Pink, Wood (core 1 phím) | Merge ở stage 1 |
| | 2 | Mint 2-key, Pink 2-key (core 2 phím) | Merge ở stage 2 |
| Switches | 3 | Red, Blue, Brown | Merge |
| Charms | 4 | Cherry, Star, Bow, Crown | Merge |
| LED | 1 | Aura | Merge |

- Tổng `21` món.
- Đế trắng có sẵn, không tính vào 21 món.
- Mở Collection cần có Kitty cap.

### Bonus
- Mỗi món trong Collection: `+3%` sức tap, không cần gắn.
- Mỗi cấp trên 5: thêm `+1.5%`.
- Đủ 21 món cấp 7: `+126%`.
- Gắn lên phím: thêm sát thương boss, xem [boss-fight](../1-main-gameplay/boss-fight.md).
- Switch đổi tiếng phím, xem [audio](../4-others/audio.md).

### Mức của keycap
| Cấp | Là gì | Có hình riêng |
| --- | --- | --- |
| 5 | Nhân vật gốc | Cả 8 cap |
| 6 | Thêm phụ kiện | Kitty: Belt Kitty |
| 7 | Bản đặc biệt | Kitty: Ninja Kitty |

- Cấp 6 và 7 của Banana, Melon lấy từ boss; cap khác lấy từ merge.
- Cấp càng cao hiệu ứng tap càng mạnh, xem [tap-effects](../1-main-gameplay/tap-effects.md).
- Màu của cap theo lọ màu, không theo cách ghép, xem [cap-paint](cap-paint.md).

### Trang bị
- Bấm Use: về màn chính, món cũ bật ra, món mới rơi vào trong khoảng `1 s`.
- Core 2 phím: cap có 2 nút Key 1 và Key 2.
- Đế không hợp core hiện tại: không có nút Use.

## Change Details

### `U01` — Collection
- **Requirement:** đúng danh sách và bonus ở trên.
- **Acceptance criteria:**
  - [ ] Có thêm 1 món mới: sức tap tăng đúng 3%.
  - [ ] Món chưa có: hình xám, chữ `Not found yet`.
  - [ ] Core 2 phím: gắn 2 cap khác nhau cho 2 phím.
- **Wireframe / Art:** ảnh màn ở trên.
- **Asks:**
  - **GD:** duyệt doc, chốt EC-02, EC-03.
  - **Art:** không cần thêm.
  - **Dev:** đã code; EC-02 chờ chốt.
  - **QA:** chạy acceptance criteria.

### `U02` — Mức của keycap
- **Requirement:** cấp 6 thêm phụ kiện, cấp 7 thành bản đặc biệt, áp dụng cho 8 cap.
- **Acceptance criteria:**
  - [ ] Kitty lên cấp 6: hình và tên đổi thành Belt Kitty ở bàn merge, Collection và trên phím.
  - [ ] Cap chưa có hình riêng: giữ hình gốc, có sao.
- **Wireframe / Art:** `Tools/art/draw_levels.py`.
- **Asks:**
  - **GD:** —
  - **Art:** sau khi PO duyệt bộ mèo: vẽ cấp 6 và 7 cho Puppy, Frog, Flame, Ghost, Cloud, Banana, Melon (14 hình).
  - **Dev:** đã code (MTK-6); cap mới chỉ cần thêm tên vào `LEVELS`.
  - **QA:** kiểm tra bộ mèo.
