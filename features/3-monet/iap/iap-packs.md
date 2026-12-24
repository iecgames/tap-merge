---
title: MTK - IAP Packs
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: 11 gói IAP với product ID, giá, nội dung từng gói và luật giao hàng, khôi phục, hoàn tiền
terms: [IAP, product id, google play billing, starter pack, no ad breaks, double coins, best effects, merge chest, restore, refund]
links: [docs/features/3-monet/iap/shop.md, docs/features/3-monet/iap/piggy-bank.md, docs/features/3-monet/iap/offer-popup.md]
---

# MTK - IAP Packs

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../../0-overview/version-control.md)
- **Nguồn:** `src/game/iap.ts`, `src/game/config.ts` (`iap`), `src/game/game.js` (`grant`), `Billing.java`

## Summary of Changes (v10)
- `U01`: 11 gói bán qua Google Play Billing (MTK-9).

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Nội dung từng gói | Số trong bảng do Dev đặt theo plan, PO chưa duyệt từng gói. Đề xuất: duyệt bảng này | A: duyệt / B: sửa số | PO | open |
| `EC-02` | Kiểm tra giao dịch trên server | Chưa có, chỉ tin Google Play trên máy. Đề xuất: ra mắt trước, thêm server khi có doanh thu | A: chưa làm / B: làm trước khi ra mắt | PO | open |
| `EC-03` | Doanh thu IAP gửi sang Adjust | Chưa gửi, chỉ có event Firebase. Đề xuất: làm trước khi chạy UA | A: làm / B: để sau | PO | open |

## Full Specification

### 11 gói
| Product ID | Tên trong shop | Giá | Mua | Nội dung |
| --- | --- | --- | --- | --- |
| `mtk_starter_pack` | Starter pack | $1.99 | 1 lần | 50 kim cương + 1 cap + 1 lọ màu |
| `mtk_remove_ads` | No ad breaks | $2.99 | 1 lần | Bỏ interstitial, giữ rewarded |
| `mtk_x2_coins` | Double coins | $4.99 | 1 lần | Mọi coin kiếm được × 2 vĩnh viễn |
| `mtk_effect_pack` | Best effects | $2.99 | 1 lần | Mọi phím chạy hiệu ứng mức cấp 7 |
| `mtk_gems_small` | Diamonds | $0.99 | Nhiều lần | 20 kim cương |
| `mtk_gems_medium` | Bag of diamonds | $4.99 | Nhiều lần | 120 kim cương |
| `mtk_gems_large` | Pile of diamonds | $9.99 | Nhiều lần | 280 kim cương |
| `mtk_chest_small` | Merge chest | $0.99 | Nhiều lần | 6 món cấp 3 |
| `mtk_chest_big` | Big merge chest | $2.99 | Nhiều lần | 5 món cấp 3 + 5 món cấp 4 + 1 lọ màu |
| `mtk_board_slots` | More room | $1.99 | Tới khi mở hết bàn | 3 hàng (18 ô) |
| `mtk_piggy_bank` | Piggy bank | $2.99 | Nhiều lần | Xem [piggy-bank](piggy-bank.md) |

- Product ID không đổi, không dùng lại được sau khi tạo.
- Giá trong bảng để tạo trên Play Console; shop hiện giá Google trả về.

### Starter pack
- Chỉ bán sau khi thắng `1` boss.
- Cap là món đầu tiên chưa có theo thứ tự: Flame, Ghost, Cloud, Frog, Puppy.
- Có đủ 5 cap đó: thay bằng 20 kim cương.

### Hòm merge
- Món vào bàn, thiếu ô thì xếp hàng chờ.
- Món đầu tiên của mỗi cấp: trùng cấp với món cần thì đổi thành món cần, xem [gift-box](../../1-main-gameplay/gift-box.md).

### Giao hàng
1. Google báo đã trả tiền → giao vật phẩm, lưu lại → báo hoàn tất với Google.
2. App bị tắt giữa chừng: lần mở sau giao nốt, không giao 2 lần.
3. Thanh toán chậm: popup `Payment on its way`, tiền về thì giao.
4. Không hoàn tất trong 3 ngày thì Google tự hoàn tiền.

### Khôi phục và hoàn tiền
- Cài lại máy: 4 gói mua 1 lần tự khôi phục khi mở app, hoặc bấm Restore purchases.
- Starter pack khôi phục sẽ giao lại kim cương và cap, vì save cũ đã mất.
- Hoàn tiền: quyền của No ad breaks, Double coins, Best effects bị gỡ; vật phẩm đã giao không thu lại.

## Remote Config
| Key (`MTK_Game_Parameters`) | Default | Override |
| --- | --- | --- |
| `iap.gems` | `[20,120,280]` | — |
| `iap.starterGems` | `50` | — |
| `iap.starterWins` | `1` | — |
| `iap.slotRows` | `3` | — |
| `iap.chestSmall` (cấp 3, cấp 4) | `[6,0]` | — |
| `iap.chestBig` (cấp 3, cấp 4) | `[5,5]` | — |

## Change Details

### `U01` — 11 gói
- **Requirement:** mua được bằng tiền thật trên bản cài từ Google Play.
- **Acceptance criteria:**
  - [ ] Mỗi gói: trả tiền xong nhận đúng nội dung, đúng 1 lần.
  - [ ] Tắt app ngay sau khi trả tiền: mở lại vẫn nhận đủ.
  - [ ] Cài lại: 4 gói mua 1 lần còn hiệu lực.
  - [ ] Bản release khi chưa có product: shop hiện `Packs are not available right now.`, không có bảng demo.
- **Wireframe / Art:** 9 hình gói `shop_*` (đã có).
- **Asks:**
  - **GD:** duyệt nội dung gói (EC-01).
  - **Art:** duyệt hình gói.
  - **Dev:** đã code (MTK-9); **chưa thử giao dịch thật lần nào**.
  - **QA:** test bằng tài khoản License testing sau khi PO tạo 11 product trên Play Console.
