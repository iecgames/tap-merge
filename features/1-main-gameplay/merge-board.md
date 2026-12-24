---
title: MTK - Merge Board
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Bàn merge 60 ô mở sẵn 24 ô, 6 hàng khoá mở bằng kim cương, luật rơi vật phẩm và ghép 7 cấp
terms: [merge, board, locked rows, tier, drop, chain, lucky, queue]
links: [docs/features/1-main-gameplay/gift-box.md, docs/features/2-meta/collection.md, docs/features/3-monet/iap/offer-popup.md]
---

# MTK - Merge Board

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../0-overview/version-control.md)
- **Nguồn:** `src/game/drops.ts`, `src/game/config.ts` (`board`), `src/game/items.ts`

## Summary of Changes (v10)
- `U01`: Bàn mở sẵn 24/60 ô, 6 hàng khoá mở bằng kim cương (MTK-5).
- `U02`: Cấp cao vẽ to hơn cấp thấp trên bàn và trên dải cấp (MTK-8).

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Bàn đầy mà vẫn nhặt vật phẩm | Vật phẩm xếp hàng chờ, badge nút Merge hiện `+N`, có ô trống thì tự vào bàn | — | GD | decided |
| `EC-02` | Đã mở đủ 60 ô mà vẫn đầy | Chưa có cách bỏ vật phẩm thừa. Đề xuất: theo dõi số liệu trước | A: giữ nguyên / B: thêm ô bán lấy coin / C: thêm thùng rác | GD | open |

## Full Specification

![Bàn merge](../../img/merge-board/merge.png)

### Ô và hàng khoá
- Bàn `6` cột × `10` hàng = `60` ô.
- Mở sẵn `24` ô (4 hàng trên).
- 6 hàng khoá mở lần lượt từ trên xuống, chỉ hàng kế tiếp bấm được.
- Hàng khoá chỉ mở bằng kim cương hoặc gói [More room](../3-monet/iap/iap-packs.md), không mở bằng ads.
- Tổng `160` kim cương để mở hết.

| Hàng khoá | 1 | 2 | 3 | 4 | 5 | 6 |
| --- | --- | --- | --- | --- | --- | --- |
| Kim cương | `10` | `15` | `20` | `30` | `40` | `45` |

### Rơi vật phẩm (mỗi bar đầy)
- Điều kiện: đã có vật phẩm đầu tiên và Keys ≥ Lv `1`.
- `35%` ra vật phẩm.
- Trong các lần ra, tỉ lệ `LUCKY!` theo cấp Keys, xem [economy](../3-monet/economy/economy.md).
- Không lucky: 1 món cấp 1.

| Lucky ra gì | Tỉ lệ |
| --- | --- |
| 2 món cấp 1 | 1/3 |
| 1 hộp quà, xem [gift-box](gift-box.md) | 1/3 |
| 1 món cấp cao: cấp 2 (`75%`) hoặc cấp 3 (`25%`) | 1/3 |

### Vật phẩm nào đang rơi
- Đầu game chỉ rơi Aura, kèm `4%` Kitty cap.
- Xong Aura: chỉ rơi Kitty cap.
- Xong Kitty cap: 2 món rơi cùng lúc; thêm 2 món vào Collection thì 3 món cùng lúc.
- Từ stage 2 trở đi: 4 món cùng lúc.
- Món đã có trong Collection chiếm `10%` lượt rơi để lên cấp 6, 7; tối đa 3 món như vậy cùng lúc.
- Đế chỉ rơi loại hợp với core đang chơi (1 phím hoặc 2 phím).
- Banana và Melon cap không rơi, chỉ lấy từ [boss](boss-fight.md).

### Ghép
- 2 món cùng loại, cùng cấp → 1 món cấp kế tiếp; tối đa cấp `7`.
- Kéo thả, hoặc chạm món thứ nhất rồi chạm món thứ hai.
- Thả lên món khác loại: đổi chỗ 2 món.
- Lần đầu đạt cấp 5: món rời bàn, vào Collection, hiện popup có nút Use.
- Lần đầu đạt cấp 6 và 7: món rời bàn, nâng cấp món trong Collection.
- Các lần sau: món cấp 5–7 nằm lại trên bàn.
- Kitty cap không ghép lên cấp 5 khi chưa xong Aura, hiện chữ `Finish the Aura first`.

### Dải cấp dưới bàn
- Mở bàn: hiện `Make` và tên các món đang rơi.
- Chạm 1 món: hiện dải 7 cấp của món đó, cấp chưa đạt là `?`.
- Hình nằm giữa ô và to dần theo cấp (U02), tỉ lệ ở [key-art](../../art/key-art.md).

## Remote Config
| Key (`MTK_Game_Parameters`) | Default | Override |
| --- | --- | --- |
| `board.open` | `24` | — |
| `board.rowGems` | `[10,15,20,30,40,45]` | — |

## Change Details

### `U01` — Hàng khoá
- **Requirement:** bàn không mở full; mở thêm bằng kim cương.
- **Acceptance criteria:**
  - [ ] Save mới: đúng 24 ô mở, 6 hàng khoá.
  - [ ] Mở hàng 1 trừ đúng 10 kim cương, thêm 6 ô, hàng kế tiếp hiện giá 15.
  - [ ] Thiếu kim cương: hiện popup `Not enough diamonds`, không trừ gì.
- **Wireframe / Art:** ảnh bàn ở trên.
- **Asks:**
  - **GD:** duyệt doc, chốt EC-02.
  - **Art:** không cần thêm.
  - **Dev:** đã code (MTK-5).
  - **QA:** chạy acceptance criteria, thêm ca bàn đầy (EC-01).

### `U02` — Kích thước theo cấp
- **Requirement:** cấp cao luôn trông to hơn cấp thấp.
- **Acceptance criteria:**
  - [ ] Trên bàn và trên dải cấp, cấp 1 → 7 to dần, hình nằm giữa ô.
- **Wireframe / Art:** [key-art](../../art/key-art.md).
- **Asks:**
  - **GD:** duyệt doc.
  - **Art:** món mới phải đo lại bằng `Tools/art/boxes.py`.
  - **Dev:** đã code (MTK-8).
  - **QA:** kiểm tra đủ 19 món rơi được.
