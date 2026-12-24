---
title: MTK - Home Screen
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Bố cục màn chính, các nút hình phím, badge và popup Welcome back
terms: [home screen, main screen, badge, welcome back, back button]
links: [docs/features/1-main-gameplay/tap-core.md, docs/features/3-monet/economy/economy.md, docs/features/4-others/settings.md]
---

# MTK - Home Screen

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../0-overview/version-control.md)
- **Nguồn:** `index.html`, `src/game/game.css`, `src/game/game.js`, `src/main.ts`

## Summary of Changes (v10)
- `U01`: Bố cục màn chính.
- `U02`: Nút Collection, Merge, TRY hình phím cùng góc nhìn (MTK-8).

## Full Specification

![Màn chính](../../img/home-screen/home.png)

### Bố cục từ trên xuống
| Vùng | Thành phần | Bấm vào |
| --- | --- | --- |
| Thanh trên | Coin | — |
| | Kim cương, dấu + | [Shop](../3-monet/iap/shop.md) |
| | Bánh răng | [Settings](../4-others/settings.md) |
| Bar | Bar thường hoặc thanh boss | Đầy thanh boss thì vào trận |
| Chỉ số | Tổng tap, taps/sec, thanh tích tụ | — |
| Bên trái | Collection | [Collection](collection.md) |
| Bên phải | Merge, có badge | [Merge](../1-main-gameplay/merge-board.md) |
| | TRY, khi có cap mời thử | [Dùng thử](../1-main-gameplay/tap-effects.md) |
| Giữa | Phím, coin và vật phẩm rơi | Tap / nhặt |
| | Nút MEGA bay ngang | [Mega](../3-monet/iaa/rewarded-ads.md) |
| Dưới | 3 thẻ Income, Keys, Auto | Mua nâng cấp, xem [economy](../3-monet/economy/economy.md) |

### Badge trên nút Merge
- `+N`: N món đang chờ ô trống.
- Số: món mới nhặt từ lần mở trước.
- `!`: trên bàn có cặp ghép được.

### Khác
- Nút Back của Android: đóng lớp trên cùng; không còn lớp nào thì đưa app xuống nền.
- Quay lại sau hơn `60 s`: popup Welcome back, cách tính ở [economy](../3-monet/economy/economy.md).
- Xem ads hoặc mở bảng thanh toán không tính là rời game.
- Không có màn loading riêng, chỉ có splash của Android.

## Change Details

### `U01` — Bố cục
- **Requirement:** đúng bảng bố cục.
- **Acceptance criteria:**
  - [ ] Màn từ 16:9 tới 20:9: không thành phần nào bị cắt hoặc đè nhau.
  - [ ] Back đóng lần lượt popup → panel → về nền.
- **Wireframe / Art:** ảnh màn ở trên.
- **Asks:**
  - **GD:** duyệt doc.
  - **Art:** duyệt bố cục.
  - **Dev:** đã code.
  - **QA:** kiểm tra 3 tỉ lệ màn hình.

### `U02` — Nút hình phím
- **Requirement:** nút cùng góc nhìn với phím chính.
- **Acceptance criteria:**
  - [ ] 3 nút có mặt trên và thành trước, nhấn thì lún.
- **Wireframe / Art:** [key-art](../../art/key-art.md).
- **Asks:**
  - **GD:** —
  - **Art:** duyệt 3 nút.
  - **Dev:** đã code (MTK-8).
  - **QA:** xem trên máy thật.
