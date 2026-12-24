---
title: MTK - Offer Popup
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Popup chung cho mọi chỗ trả bằng ads hoặc kim cương, và lúc nào thêm nút mua bằng tiền
terms: [offer, popup, top-up, not enough coins, paid offer]
links: [docs/features/3-monet/iap/iap-packs.md, docs/features/3-monet/economy/economy.md, docs/features/3-monet/iaa/rewarded-ads.md]
---

# MTK - Offer Popup

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../../0-overview/version-control.md)
- **Nguồn:** `src/game/game.js` (`offer`, `topUp`, `packFor`), `src/game/economy.ts` (`topUp`)

## Summary of Changes (v10)
- `U01`: Popup thiếu coin: giá, còn thiếu, ads hoặc kim cương (MTK-4).
- `U02`: Nút thứ 3 bán gói sau một số lần chọn (MTK-9).

## Full Specification

![Popup thiếu coin](../../../img/offer-popup/top-up.png)

### 4 chỗ dùng
| Chỗ | Nút ads | Nút kim cương | Gói có thể kèm (theo thứ tự ưu tiên) |
| --- | --- | --- | --- |
| Thiếu coin mua nâng cấp | Khi 1 SRA đủ bù | Có | Double coins, Diamonds |
| Mở hàng khoá | Không | Có | More room, Diamonds |
| Hết lọ màu | Có | Có | Best effects, Diamonds |
| Dùng thử cap | Có | Có | Starter pack, Best effects, Diamonds |

### Popup thiếu coin
1. Hiện giá, số coin còn thiếu.
2. 1 SRA đủ bù: hiện cả nút ads và nút kim cương.
3. 1 SRA không đủ: chỉ còn nút kim cương, ghi rõ số coin nhận được.
4. Số kim cương = số SRA cần để bù, làm tròn lên, tối thiểu `1`.
5. Trả xong: nâng cấp được mua luôn.
- Quy đổi SRA và kim cương ở [economy](../economy/economy.md).
- Trước vật phẩm đầu tiên: chỉ hiện `Need X more coins`, không mở popup.

### Nút bán gói (U02)
- Hiện ở lần mở popup kế tiếp sau khi người chơi đã chọn ads hoặc kim cương `5` lần.
- Hiện xong thì đếm lại từ 0, dù mua hay không.
- Chỉ mời gói còn mua được, lấy gói đầu tiên trong cột ưu tiên.

## Remote Config
| Key (`MTK_Game_Parameters`) | Default | Override |
| --- | --- | --- |
| `offer.moreAfter` | `5` | — |

## Change Details

### `U01` — Popup thiếu coin
- **Requirement:** thiếu coin thì có lối trả bằng ads hoặc kim cương.
- **Acceptance criteria:**
  - [ ] Thiếu ít hơn coin 1 SRA: có 2 nút; thiếu nhiều hơn: chỉ có nút kim cương.
  - [ ] Chọn 1 trong 2: nâng cấp tăng 1 cấp ngay.
  - [ ] Không đủ kim cương: popup `Not enough diamonds`, không trừ gì.
- **Wireframe / Art:** ảnh ở trên.
- **Asks:**
  - **GD:** duyệt doc.
  - **Art:** không cần thêm.
  - **Dev:** đã code.
  - **QA:** chạy acceptance criteria ở cả 4 chỗ.

### `U02` — Nút bán gói
- **Requirement:** sau X lần chọn thì đưa thêm offer trả tiền.
- **Acceptance criteria:**
  - [ ] Chọn ads hoặc kim cương 5 lần: popup kế tiếp có nút vàng kèm giá; popup sau đó không có.
- **Wireframe / Art:** nút vàng rộng cả hàng.
- **Asks:**
  - **GD:** duyệt cột ưu tiên.
  - **Art:** không cần.
  - **Dev:** đã code.
  - **QA:** chạy acceptance criteria.
