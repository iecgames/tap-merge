---
title: MTK - Boss Fight
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Điều kiện mở boss, trận 30 giây, HP và sát thương theo loop, thưởng và reset khi qua stage
terms: [boss, banana, melon, HP, damage, stage reset, retry, prep bar]
links: [docs/features/1-main-gameplay/tap-core.md, docs/features/2-meta/collection.md, docs/features/3-monet/iaa/rewarded-ads.md, docs/features/3-monet/iaa/interstitial-ads.md]
---

# MTK - Boss Fight

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../0-overview/version-control.md)
- **Nguồn:** `src/game/game.js`, `src/game/economy.ts`, mô phỏng `Tools/sim`

## Summary of Changes (v10)
- `U01`: Đặc tả boss, thưởng và reset.
- `U02`: Tham số `boss.perkDmg` để chỉnh độ khó từ xa.

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Người chơi kẹt boss | Hiện `boss.perkDmg = 0`: Collection không tăng sát thương. Đề xuất: **B** | A: `0` / B: `1` / C: `0.5` | PO | open |
| `EC-02` | Boss cap đã cấp 7 mà thắng tiếp | Thưởng thêm `20` kim cương, đang ghi cứng trong code. Đề xuất: đưa vào config | A: giữ / B: đưa vào config | GD | open |
| `EC-03` | Thua boss nhiều lần | Đánh lại bằng ads không giới hạn. Đề xuất: giữ, theo dõi số lần thử mỗi stage | A: giữ / B: giới hạn số lần | GD | open |

### Số liệu cho EC-01
Mô phỏng 14 ngày, trung bình 20 lượt; người chơi đều tay, không phải dự báo. Số boss đã thắng:

| Kiểu chơi | `perkDmg` | Ngày 3 | Ngày 7 | Ngày 14 |
| --- | --- | --- | --- | --- |
| Ít: 10 phút, 3 tap/s, 1 ads/ngày | `0` | 1 | 1 | 1 (kẹt) |
| | `0.5` | 1 | 2 | 5 |
| | `1` | 1 | 3 | 8 |
| Vừa: 20 phút, 4 tap/s, 3 ads/ngày | `0` | 3 | 5 | 5 (kẹt) |
| | `0.5` | 3 | 11 | 11 |
| | `1` | 3 | 13 | 15 |
| Nhiều: 45 phút, 5 tap/s, 6 ads/ngày | `0` | 9 | 9 | 9 (kẹt) |
| | `0.5` | 13 | 15 | 15 |
| | `1` | 17 | 19 | 19 |

## Full Specification

![Trận boss](../../img/boss-fight/boss.png)

### Mở boss
1. Mỗi stage cần `2` món mới vào Collection (còn ít món hơn thì cần ít hơn).
2. Đủ món: bar chính đổi thành thanh boss.
3. Thanh boss = `30` × số tap của 1 bar ở stage đó; tap tay, Auto và Mega đều cộng theo sức tap, coin vẫn ra bình thường.
4. Thanh đầy: chữ `BOSS – Tap to fight`, tap tay kế tiếp vào trận.

### Trận đấu
- Thời gian `30 s`, bắt đầu đếm từ tap đầu tiên.
- Chỉ tap tay gây sát thương; Auto không đánh boss.
- Đồng hồ dừng khi có popup mở.
- HP = HP gốc × `1.25` mỗi loop.
- Sát thương 1 tap = `(1 + 2% × số món đang gắn)` × `(1 + 15% × loop)` × `(1 + bonus tap × perkDmg)`.
- Bonus tap: xem [collection](../2-meta/collection.md).

| Boss | Stage | HP gốc |
| --- | --- | --- |
| Banana | 1 | `140` |
| Melon | 2 | `170` |

Tốc độ tay cần có để thắng khi gắn 4 món, `perkDmg = 0`:

| Level | 1 | 2 | 3 | 4 | 5 | 6 | 8 | 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| tap/s | 4.3 | 5.2 | 4.7 | 5.7 | 5.2 | 6.3 | 7.1 | 8.0 |

### Thắng
- `+10` kim cương.
- Lần đầu thắng boss nào: nhận cap của boss đó vào Collection.
- Các lần sau: cap đó lên cấp 6, rồi cấp 7; đã cấp 7 thì EC-02.
- `+1` lọ màu, xem [cap-paint](../2-meta/cap-paint.md).
- Cộng heo đất, xem [piggy-bank](../3-monet/iap/piggy-bank.md).

### Qua stage: reset và giữ
- Reset về 0: coin, cấp Income, Keys, Auto, bar.
- Giữ: kim cương, Collection, bàn merge, hàng đã mở, lọ màu.
- Đế không hợp core mới thì tự đổi về đế trắng.

### Thua hoặc thoát
- Hết giờ: popup `You lose` với 2 nút Quit và Watch ad (đánh lại với HP đầy).
- Quit: hỏi lại 1 lần; đồng ý thì thanh boss về `0`.

## Remote Config
| Key (`MTK_Game_Parameters`) | Default | Override |
| --- | --- | --- |
| `boss.perkDmg` | `0` | — |
| `gems.bossWin` | `10` | — |

## Change Details

### `U01` — Trận boss
- **Requirement:** đúng Full Specification.
- **Acceptance criteria:**
  - [ ] Thắng Banana lần đầu: nhận Banana keycap, 10 kim cương, 1 lọ màu, sang core 2 phím.
  - [ ] Sau khi qua stage: coin = 0, 3 nâng cấp = Lv 0, bàn merge còn nguyên.
  - [ ] Mở popup thoát giữa trận: đồng hồ dừng.
  - [ ] Không có ads: popup `No ad right now`, sau đó quay lại popup `You lose`.
- **Wireframe / Art:** ảnh trận boss ở trên.
- **Asks:**
  - **GD:** duyệt doc, chốt EC-02, EC-03.
  - **Art:** không cần thêm.
  - **Dev:** đã code; EC-02 chờ chốt.
  - **QA:** chạy acceptance criteria.

### `U02` — Độ khó chỉnh từ xa
- **Requirement:** đổi `boss.perkDmg` không cần build mới.
- **Acceptance criteria:**
  - [ ] Đặt `1` trên Remote Config, mở lại app: sát thương 1 tap tăng theo bonus tap trong Collection.
- **Wireframe / Art:** không cần art (chỉ là tham số).
- **Asks:**
  - **GD:** —
  - **Art:** không cần.
  - **Dev:** đã code (MTK-4).
  - **QA:** kiểm tra với giá trị `0` và `1`.
