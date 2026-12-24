---
title: MTK - Tap Effects
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Hiệu ứng tap riêng của 8 cap, thanh tích tụ 300 tap nổ BOOM và dùng thử cap 2 phút
terms: [tap effect, boom, tap meter, rage, trial, try cap]
links: [docs/features/1-main-gameplay/tap-core.md, docs/features/2-meta/collection.md, docs/features/3-monet/iap/offer-popup.md]
---

# MTK - Tap Effects

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../0-overview/version-control.md)
- **Nguồn:** `src/game/fx.ts`, `src/game/game.js`, `src/game/config.ts` (`rage`, `trial`)

## Summary of Changes (v10)
- `U01`: Mỗi cap một hiệu ứng tap, cấp 6 và 7 mạnh hơn (MTK-7).
- `U02`: Thanh tích tụ và BOOM (MTK-7).
- `U03`: Dùng thử cap 2 phút (MTK-7).

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Mở Merge / Collection / Shop khi hiệu ứng đang chạy | Xoá sạch hiệu ứng, không để hình kẹt lại | — | GD | decided |
| `EC-02` | Tắt app khi đang dùng thử | Thời gian dùng thử vẫn trôi; mở lại còn giờ thì cap vẫn hiện | — | GD | decided |
| `EC-03` | Máy bật "giảm chuyển động" | Không vẽ hiệu ứng tap | — | GD | decided |

## Full Specification

### Hiệu ứng theo cap
| Cap | Tên trong game | Hiệu ứng |
| --- | --- | --- |
| Kitty | Paw prints | Dấu chân đi vòng quanh phím, cấp 7 có dấu vàng |
| Puppy | Bouncy bones | Xương văng lên rồi nảy |
| Frog | Water splash | Giọt nước bắn và vòng sóng |
| Flame | Embers: tap fast to burn | Tàn lửa, tap càng nhanh cháy càng to |
| Ghost | Rising ghosts | Ma mờ bay lên |
| Cloud | Rain and lightning | Mưa, khoảng 10 tap 1 tia sét |
| Banana | Flying peels | Vỏ chuối văng |
| Melon | Seeds and juice | Hạt và nước dưa bắn |

- Phím trơn (chưa gắn cap) không có hiệu ứng.
- Mỗi cấp trên 5: hiệu ứng to hơn `15%` và nhiều mảnh hơn.
- Tối đa `150` mảnh cùng lúc; vượt thì bỏ mảnh cũ nhất.
- Gói [Best effects](../3-monet/iap/iap-packs.md): mọi phím chạy hiệu ứng mức cấp 7, phím trơn ra sao băng.

### Thanh tích tụ và BOOM
- Chỉ tap tay ở màn chính được cộng; tap trong trận boss không cộng.
- Đầy sau `300` tap: nổ to bằng hiệu ứng của cap đang gắn, rung màn, có tiếng.
- Thưởng coin bằng `0.5` phút chơi, tối thiểu `1` coin; cách tính phút chơi ở [economy](../3-monet/economy/economy.md).
- Thanh về `0` và tích lại.

### Dùng thử cap (nút TRY)
1. Nút hiện khi đã có vật phẩm đầu tiên và đủ `150` tap.
2. Cap mời thử: random trong các cap chưa có, hoặc đã có nhưng chưa tới cấp 7.
3. Cap đã có, và Kitty, mời thử ở cấp 7; cap khác mời ở cấp 5.
4. Giá: 1 ads hoặc `1` kim cương, dùng [offer-popup](../3-monet/iap/offer-popup.md).
5. Cap thử nằm trên phím 1 trong `2` phút, nút đếm ngược.
6. Hết giờ: popup nhắc cách lấy cap đó.
7. Lần mời sau cách `6` phút, kể cả khi đóng popup.

## Remote Config
| Key (`MTK_Game_Parameters`) | Default | Override |
| --- | --- | --- |
| `rage.taps` | `300` | — |
| `rage.minutes` | `0.5` | — |
| `trial.minutes` | `2` | — |
| `trial.fromTaps` | `150` | — |
| `trial.everyMin` | `6` | — |

## Change Details

### `U01` — Hiệu ứng tap
- **Requirement:** gắn cap thì tap có hiệu ứng đẹp, để người chơi muốn nâng cấp.
- **Acceptance criteria:**
  - [ ] Đủ 8 cap có hiệu ứng khác nhau; cấp 7 rõ ràng mạnh hơn cấp 5.
  - [ ] Tap liên tục rồi mở Merge hoặc Shop: không còn hình nào kẹt trên màn (EC-01).
  - [ ] Máy yếu: tap nhanh 10 giây không giật.
- **Wireframe / Art:** hiệu ứng vẽ bằng code, không cần file art.
- **Asks:**
  - **GD:** duyệt cảm giác từng hiệu ứng.
  - **Art:** góp ý hình hạt nếu cần.
  - **Dev:** đã code.
  - **QA:** kiểm tra trên 1 máy yếu thật.

### `U02` — BOOM
- **Requirement:** đủ 300 tap tay thì nổ và thưởng coin.
- **Acceptance criteria:**
  - [ ] Để Auto chạy: thanh không tăng.
  - [ ] Tap tay thứ 300: BOOM, coin tăng đúng số hiện trên màn.
- **Wireframe / Art:** không cần art (dùng hiệu ứng của cap).
- **Asks:**
  - **GD:** duyệt doc.
  - **Art:** không cần.
  - **Dev:** đã code.
  - **QA:** chạy acceptance criteria.

### `U03` — Dùng thử cap
- **Requirement:** cho xem trước hiệu ứng mạnh bằng 1 ads.
- **Acceptance criteria:**
  - [ ] Xem hết ads: cap lên phím 1 ngay, đếm từ 2:00.
  - [ ] Tắt app rồi mở lại khi còn giờ: nút vẫn hiện hình cap và giờ còn lại (EC-02).
- **Wireframe / Art:** không cần art mới.
- **Asks:**
  - **GD:** duyệt doc.
  - **Art:** không cần.
  - **Dev:** đã code.
  - **QA:** chạy acceptance criteria.
