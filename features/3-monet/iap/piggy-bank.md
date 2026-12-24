---
title: MTK - Piggy Bank
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Heo đất tích kim cương từ ads, boss và bar, mức mở, mức đầy
terms: [piggy bank, heo đất, savings]
links: [docs/features/3-monet/iap/iap-packs.md, docs/features/3-monet/iap/shop.md]
---

# MTK - Piggy Bank

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../../0-overview/version-control.md)
- **Nguồn:** `src/game/game.js` (`feedPiggy`), `src/game/config.ts` (`iap`)

## Summary of Changes (v10)
- `U01`: Heo đất (MTK-9).

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Heo đầy | Ngừng cộng, không nhắc người chơi. Đề xuất: **B** | A: giữ / B: popup nhắc 1 lần khi đầy | GD | open |

## Full Specification
| Nguồn | Kim cương cộng vào heo |
| --- | --- |
| Xem hết 1 rewarded | `2` |
| Thắng 1 boss | `15` |
| Mỗi `40` bar đầy | `1` |

- Mở được từ `40` kim cương, đầy ở `120`.
- Mua xong: nhận toàn bộ kim cương trong heo, heo về `0` và tích lại.
- Kim cương trong heo không tiêu được khi chưa mua.
- Giá và product ID: [iap-packs](iap-packs.md).

## Remote Config
| Key (`MTK_Game_Parameters`) | Default | Override |
| --- | --- | --- |
| `iap.piggyMin` | `40` | — |
| `iap.piggyMax` | `120` | — |
| `iap.piggyPerSra` | `2` | — |
| `iap.piggyPerBoss` | `15` | — |
| `iap.piggyPerBars` | `40` | — |

## Change Details

### `U01` — Heo đất
- **Requirement:** tích và mở đúng bảng trên.
- **Acceptance criteria:**
  - [ ] Thắng boss: heo tăng 15; xem 1 rewarded: tăng 2.
  - [ ] Dưới 40: nút xám, bấm hiện `From 40 diamonds`.
  - [ ] Mua ở 57: nhận 57 kim cương, heo về 0.
- **Wireframe / Art:** hình `shop_piggy` (đã có).
- **Asks:**
  - **GD:** duyệt số, chốt EC-01.
  - **Art:** không cần thêm.
  - **Dev:** đã code; EC-01 chờ chốt.
  - **QA:** chạy acceptance criteria.
