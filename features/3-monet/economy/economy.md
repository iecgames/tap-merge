---
title: MTK - Economy
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Coin, kim cương, 3 nâng cấp Income Keys Auto, giá trị 1 SRA bằng 2 phút chơi và coin khi vắng mặt
terms: [economy, coin, diamond, gem, income, keys, auto, SRA value, offline, welcome back, top-up]
links: [docs/features/3-monet/iap/offer-popup.md, docs/features/1-main-gameplay/tap-core.md, docs/features/1-main-gameplay/boss-fight.md]
---

# MTK - Economy

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../../0-overview/version-control.md)
- **Nguồn:** `src/game/economy.ts`, `src/game/config.ts`, `src/game/game.js`

## Summary of Changes (v10)
- `U01`: Coin, kim cương, nâng cấp, coin khi vắng mặt.
- `U02`: 1 SRA = 2 phút chơi, 1 kim cương = 1 SRA (MTK-4).

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Quy đổi phút chơi ra coin | Giả định người chơi tap `4` lần/giây. Đề xuất: giữ, chỉnh theo số đo thật sau 1–2 tuần | A: giữ / B: chỉnh theo tracking | GD | open |
| `EC-02` | Tham số coin khi vắng mặt (8 giờ, 50%) | Đang ghi cứng trong code. Đề xuất: đưa vào config | A: giữ / B: đưa vào config | GD | open |

## Full Specification

### Coin
- Coin mỗi bar = `coin gốc` × `1.6` (chỉ ở stage 2) × `2` (nếu có gói [Double coins](../iap/iap-packs.md)).
- Coin gốc: Income Lv 0–1 = `1`; mỗi cấp sau `+0.5`.
- Coin về 0 khi qua stage, xem [boss-fight](../../1-main-gameplay/boss-fight.md).

### 3 nâng cấp (tối đa Lv 30)
| Nâng cấp | Tác dụng | Giá lên cấp kế tiếp |
| --- | --- | --- |
| Income | Coin mỗi bar | `5 × 1.25^Lv` |
| Keys | Mở rơi vật phẩm; lucky `5%`, thêm `1.5%` mỗi cấp, tối đa `60%` | `8 × 1.22^Lv` |
| Auto | Lv 1 = `0.5` tap/s, mỗi cấp thêm `0.25` | `25`, sau đó `30 × 1.22^Lv` |

| Mua lên Lv | Income | Keys | Auto | Coin/bar | Lucky | Auto tap/s |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 5 | 8 | 25 | 1 | 6.5% | 0.5 |
| 2 | 6.3 | 9.8 | 36.6 | 1.5 | 8% | 0.75 |
| 6 | 15.3 | 21.6 | 81.1 | 3.5 | 14% | 1.75 |
| 11 | 46.6 | 58.4 | 219.1 | 6 | 21.5% | 3 |
| 16 | 142.1 | 157.9 | 592.3 | 8.5 | 29% | 4.25 |
| 21 | 433.7 | 426.9 | 1600.7 | 11 | 36.5% | 5.5 |
| 30 | 3231.2 | 2555.8 | 9584.2 | 15.5 | 50% | 7.75 |

- Coin/bar trong bảng là coin gốc, chưa nhân.

### Kim cương
| Nguồn | Số lượng |
| --- | --- |
| Thắng boss | xem [boss-fight](../../1-main-gameplay/boss-fight.md) |
| Shop, xem ads | `1` mỗi `4` giờ |
| Mua gói, heo đất | xem [iap-packs](../iap/iap-packs.md), [piggy-bank](../iap/piggy-bank.md) |

| Tiêu vào | Giá |
| --- | --- |
| Hàng khoá trên bàn merge | xem [merge-board](../../1-main-gameplay/merge-board.md) |
| Bù coin thiếu | `1` kim cương = 1 SRA |
| Dùng thử cap | xem [tap-effects](../../1-main-gameplay/tap-effects.md) |
| Lọ màu | xem [cap-paint](../../2-meta/cap-paint.md) |

### Giá trị 1 SRA (U02)
- 1 SRA trả coin bằng `2` phút chơi ở thời điểm đó.
- Coin 1 SRA = `120 s × (4 + Auto tap/s) × sức tap ÷ số tap đầy bar × coin mỗi bar`.
- Ví dụ stage 1, loop đầu, chưa có Collection:

| Income / Auto | Coin 1 SRA |
| --- | --- |
| Lv 0 / Lv 0 | 24 |
| Lv 5 / Lv 3 | 90 |
| Lv 10 / Lv 8 | 206 |

- Thiếu coin khi mua nâng cấp: mở [offer-popup](../iap/offer-popup.md).

### Coin khi vắng mặt (Welcome back)
- Vắng từ `60 s` trở lên, tính tối đa `8` giờ.
- Số tap = thời gian × Auto tap/s (tối thiểu `0.1`) × sức tap × `50%`.
- Nút Claim nhận 1 lần, nút `x2 (ad)` nhận gấp đôi (có sau vật phẩm đầu tiên).

## Remote Config
| Key (`MTK_Game_Parameters`) | Default | Override |
| --- | --- | --- |
| `sra.minutes` | `2` | — |
| `sra.tapsPerSec` | `4` | — |
| `sra.gemPerSra` | `1` | — |
| `gems.freeAd` | `1` | — |
| `gems.freeEveryHours` | `4` | — |

## Change Details

### `U01` — Coin, kim cương, nâng cấp
- **Requirement:** đúng công thức ở trên.
- **Acceptance criteria:**
  - [ ] Giá hiện trên thẻ khớp bảng ở Lv 1, 2, 6.
  - [ ] Vắng 10 phút với Auto Lv 1: popup Welcome back hiện coin, `x2 (ad)` cộng đúng gấp đôi.
- **Wireframe / Art:** không cần art.
- **Asks:**
  - **GD:** duyệt công thức, chốt EC-02.
  - **Art:** không cần.
  - **Dev:** đã code; EC-02 chờ chốt.
  - **QA:** chạy acceptance criteria.

### `U02` — 1 SRA = 2 phút chơi
- **Requirement:** 1 SRA bằng 2 phút chơi và chỉnh được từ xa.
- **Acceptance criteria:**
  - [ ] Đổi `sra.minutes` thành `3`: từ lần mở app sau, coin 1 SRA tăng 1.5 lần.
- **Wireframe / Art:** không cần art.
- **Asks:**
  - **GD:** theo dõi EC-01.
  - **Art:** không cần.
  - **Dev:** đã code (MTK-4).
  - **QA:** kiểm tra với 2 giá trị config.
