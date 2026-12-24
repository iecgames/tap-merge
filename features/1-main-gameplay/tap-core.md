---
title: MTK - Tap & Phím
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Màn tap chính - tap phím đầy bar ra coin và vật phẩm, core 1 phím và 2 phím, coin rơi quanh phím
terms: [tap, bar, core, stage, loop, level, loot, coin drop, tap strength]
links: [docs/features/1-main-gameplay/boss-fight.md, docs/features/1-main-gameplay/merge-board.md, docs/features/1-main-gameplay/tap-effects.md, docs/features/3-monet/economy/economy.md]
---

# MTK - Tap & Phím

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../0-overview/version-control.md)
- **Nguồn:** `src/game/game.js`, `src/game/economy.ts`, `src/game/drops.ts`

## Summary of Changes (v10)
- `U01`: Đặc tả màn tap, bar, core 1 phím / 2 phím.

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Quanh phím đã có 30 món chưa nhặt | Coin cũ nhất tự vào ví để nhường chỗ | — | GD | decided |
| `EC-02` | Bar vượt mức trong 1 tap | Phần dư giữ sang bar sau | — | GD | decided |

## Full Specification

![Core 2 phím ở stage 2](../../img/tap-core/two-keys.png)

### Vòng chơi
1. Tap phím, mỗi tap cộng `sức tap` vào bar.
2. Bar đầy: ra coin và có cơ hội ra vật phẩm, xem [merge-board](merge-board.md).
3. Coin mua 3 nâng cấp Income / Keys / Auto, xem [economy](../3-monet/economy/economy.md).
4. Vật phẩm đem merge, xong 1 món thì vào [Collection](../2-meta/collection.md).
5. Đủ món mới thì mở thanh boss, xem [boss-fight](boss-fight.md).

### Stage, loop, level
- Stage 1 = core 1 phím, stage 2 = core 2 phím.
- Thắng boss stage 1 → sang stage 2; thắng boss stage 2 → về stage 1 và cộng 1 loop.
- Level dùng trong báo cáo = `loop × 2 + stage` (loop đầu = 0).

### Bar
| Stage | Số tap đầy bar | Mỗi loop | Tối đa |
| --- | --- | --- | --- |
| 1 | `20` | `+5` | `50` |
| 2 | `30` | `+5` | `50` |

- Sức tap gốc = `1`, cộng thêm theo Collection, xem [collection](../2-meta/collection.md).
- Tap tay, Auto và Mega đều cộng vào bar.
- Bar đầy: coin trả theo công thức ở [economy](../3-monet/economy/economy.md).

### Core 2 phím
- Chạm gần phím nào thì phím đó lún.
- Auto và Mega nhấn luân phiên 2 phím.
- Mỗi phím gắn 1 cap riêng; đế, switch, charm và LED dùng chung.

### Coin và vật phẩm rơi quanh phím
- Coin của 1 bar tách thành tối đa `7` đồng.
- Nhặt bằng cách chạm hoặc vuốt ngang qua.
- Coin tự vào ví sau `10–20 s`.
- Vật phẩm nằm chờ tới khi người chơi nhặt.
- Tối đa `30` món nằm trên sàn (EC-01).

### Chỉ số trên màn
- Tổng số tap từ đầu.
- `taps/sec`: số tap trong 1 giây gần nhất, gồm cả Auto và Mega.
- Thanh tích tụ, xem [tap-effects](tap-effects.md).

## Change Details

### `U01` — Màn tap chính
- **Requirement:** đúng các quy tắc ở Full Specification.
- **Acceptance criteria:**
  - [ ] Save mới, stage 1: 20 tap tay ra đúng 1 lần trả coin.
  - [ ] Stage 2: chạm phím trái chỉ phím trái lún, chạm phím phải chỉ phím phải lún.
  - [ ] Không nhặt coin: sau 20 s mọi coin đã vào ví, vật phẩm vẫn nằm lại.
- **Wireframe / Art:** góc nhìn phím theo [key-art](../../art/key-art.md).
- **Asks:**
  - **GD:** duyệt doc.
  - **Art:** không cần thêm (dùng bộ phím hiện có).
  - **Dev:** đã code (MTK-1, MTK-8).
  - **QA:** chạy acceptance criteria trên máy thật.
