---
title: MTK - Shop
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Bố cục Shop, kim cương miễn phí, popup Starter pack và các trạng thái nút giá
terms: [shop, store, restore purchases, free diamond, starter popup]
links: [docs/features/3-monet/iap/iap-packs.md, docs/features/3-monet/iap/piggy-bank.md, docs/features/3-monet/iaa/rewarded-ads.md]
---

# MTK - Shop

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../../0-overview/version-control.md)
- **Nguồn:** `src/game/game.js` (`renderShop`, `packsHTML`, `starterDlg`)

## Summary of Changes (v10)
- `U01`: Shop đầy đủ 11 gói và popup Starter pack (MTK-9).

## Full Specification

![Shop](../../../img/shop/shop.png)

### Vào Shop
- Bấm ô kim cương trên thanh trên.
- Nút Shop trong popup `Not enough diamonds`.
- Trước vật phẩm đầu tiên: chỉ hiện `Unlocks with your first item`.

### Thứ tự từ trên xuống
1. Kim cương miễn phí (ads), có đếm ngược.
2. Starter pack, chỉ khi còn mua được.
3. Diamonds: 3 gói.
4. Piggy bank.
5. Merge: Merge chest, Big merge chest, More room (ẩn khi bàn đã mở hết).
6. Forever: Double coins, Best effects, No ad breaks.
7. Restore purchases.

- Nội dung và giá gói: [iap-packs](iap-packs.md).

### Trạng thái nút giá
- Gói 1 lần đã mua: `✓ Yours`.
- Heo đất chưa đủ mức: nút xám.
- Không lấy được giá từ Google: `Packs are not available right now.`

### Popup Starter pack
- Tự hiện đúng 1 lần, sau khi thắng boss đầu tiên và bấm qua popup stage mới.
- Đóng popup: gói vẫn nằm trong Shop.

## Change Details

### `U01` — Shop
- **Requirement:** đúng bố cục và trạng thái ở trên.
- **Acceptance criteria:**
  - [ ] Thắng boss đầu: popup Starter pack hiện 1 lần, không lặp lại ở boss sau.
  - [ ] Đang đếm ngược: bấm nút giá khác vẫn ăn.
  - [ ] Bấm Restore khi không có mạng: `No answer from the store`.
- **Wireframe / Art:** ảnh ở trên.
- **Asks:**
  - **GD:** duyệt thứ tự gói.
  - **Art:** duyệt bố cục.
  - **Dev:** đã code.
  - **QA:** chạy acceptance criteria.
