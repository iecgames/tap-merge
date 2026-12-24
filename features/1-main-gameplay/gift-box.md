---
title: MTK - Gift Box
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Luật mở hộp quà trên bàn merge - lần đầu luôn ghép được, sau đó random và có bảo hiểm sau 5 lần
terms: [gift, gift box, pity, needed piece, first gift]
links: [docs/features/1-main-gameplay/merge-board.md, docs/features/2-meta/cap-paint.md]
---

# MTK - Gift Box

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../0-overview/version-control.md)
- **Nguồn:** `src/game/drops.ts` (`openGift`, `needed`), `src/game/config.ts` (`gift`)

## Summary of Changes (v10)
- `U01`: Quà đầu luôn ghép được; các lần sau random; sau X lần random có Y% ra món cần (MTK-5).

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Tới lượt bảo hiểm mà bàn không có món nào lẻ cặp | Ra 2 món random, bộ đếm không reset, thử lại ở quà sau | — | GD | decided |
| `EC-02` | Giá trị X và Y | X = 5, Y = 100%. Đề xuất: giữ cho bản đầu, chỉnh qua Remote Config khi có số liệu | — | PO | decided |

## Full Specification

### Nguồn quà
- Quà đầu tiên đặt sẵn trên bàn ở lần đầu mở Merge.
- Sau đó quà đến từ lượt lucky, xem [merge-board](merge-board.md).
- Chạm vào quà trên bàn để mở.

### Lần mở đầu tiên
- Ra `3–5` món cấp 1.
- 2 món đầu cùng loại, là món đang cần làm → ghép được ngay.

### Các lần sau
1. Ra `2` món random: cấp 1 (`70%`) hoặc cấp 2 (`30%`).
2. Mỗi quà random cộng 1 vào bộ đếm.
3. Bộ đếm đạt X: mỗi quà tiếp theo có Y% đổi 1 trong 2 món thành **món cần**.
4. Ra món cần: bộ đếm về `0`.
5. Độc lập với các bước trên: `15%` kèm 1 lọ màu, xem [cap-paint](../2-meta/cap-paint.md).

### Món cần
- Là món ghép được ngay với 1 món lẻ cặp trên bàn.
- Ưu tiên món chưa có trong Collection, rồi tới cấp cao nhất.
- Không vượt quá cấp `gift.maxTier`.

## Remote Config
| Key (`MTK_Game_Parameters`) | Default | Override |
| --- | --- | --- |
| `gift.pityAfter` (X) | `5` | — |
| `gift.pityChance` (Y, 0–1) | `1` | — |
| `gift.maxTier` | `3` | — |

- Tỉ lệ lọ màu (`jar.giftChance`) nằm ở [cap-paint](../2-meta/cap-paint.md).

## Change Details

### `U01` — Luật mở quà
- **Requirement:** đúng 3 ý PO đưa: lần đầu luôn ghép được, sau đó random, sau X lần có thể nhận đúng món cần.
- **Acceptance criteria:**
  - [ ] Save mới: quà đầu có ít nhất 1 cặp ghép được ngay.
  - [ ] Mở 5 quà random liên tiếp, bàn có món lẻ cặp cấp ≤ 3: quà thứ 6 chắc chắn có món ghép được.
  - [ ] Đổi `gift.pityAfter` trên Remote Config: có hiệu lực từ lần mở app sau.
- **Wireframe / Art:** không cần art (dùng hộp quà có sẵn).
- **Asks:**
  - **GD:** duyệt doc.
  - **Art:** không cần thêm.
  - **Dev:** đã code (MTK-5), test tự động `test/drops.test.mjs`.
  - **QA:** chạy acceptance criteria.
