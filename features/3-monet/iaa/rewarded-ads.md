---
title: MTK - Rewarded Ads (SRA)
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: 7 vị trí rewarded ads, phần thưởng từng vị trí, luật Mega và cách xử lý khi không có ads
terms: [rewarded, SRA, mega, boss_retry, free_gem, offline_x2, ad placement]
links: [docs/features/3-monet/economy/economy.md, docs/features/3-monet/iap/offer-popup.md, docs/features/3-monet/iaa/interstitial-ads.md]
---

# MTK - Rewarded Ads (SRA)

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../../0-overview/version-control.md)
- **Nguồn:** `src/game/game.js` (`fakeAd`), `src/platform/ads.ts`

## Summary of Changes (v10)
- `U01`: 7 vị trí rewarded.

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Số SRA tối đa mỗi ngày | Không giới hạn. Đề xuất: giữ, xem số SRA / người / ngày trước khi đặt trần | A: giữ / B: đặt trần theo ngày | PO | open |
| `EC-02` | Đóng ads giữa chừng | Không thưởng, không mất gì | — | GD | decided |

## Full Specification

### Vị trí
| Placement | Ở đâu | Thưởng |
| --- | --- | --- |
| `mega` | Nút MEGA bay ngang màn chính | Mega `10 s` |
| `coins` | Popup thiếu coin | Coin của 1 SRA, xem [economy](../economy/economy.md) |
| `trial` | Popup dùng thử cap | Xem [tap-effects](../../1-main-gameplay/tap-effects.md) |
| `jar` | Collection, hết lọ màu | 1 lọ màu đang chọn |
| `boss_retry` | Popup thua boss | Đánh lại ngay |
| `free_gem` | Shop | Kim cương, xem [economy](../economy/economy.md) |
| `offline_x2` | Popup Welcome back | Gấp đôi coin |

### Mega
- Bắt đầu có sau vật phẩm đầu tiên.
- Nút xuất hiện sau `45–60 s`, bay qua màn trong `8 s`, bỏ lỡ thì chờ lượt sau.
- Không hiện khi đang boss, đang có popup hoặc đang mở Merge.
- Tác dụng: tự tap `15` lần/giây trong `10 s`.

### Luật chung
- Mỗi lần xem hết: cộng heo đất, xem [piggy-bank](../iap/piggy-bank.md).
- Mỗi lần xem hết: đặt lại cooldown của [interstitial](interstitial-ads.md).
- Không có ads: popup `No ad right now`, không trừ gì.
- Gói No ad breaks không tắt rewarded.
- Mạng quảng cáo: AppLovin MAX.

## Change Details

### `U01` — Rewarded
- **Requirement:** đủ 7 vị trí, thưởng đúng bảng.
- **Acceptance criteria:**
  - [ ] Xem hết ads ở từng vị trí: nhận thưởng đúng 1 lần.
  - [ ] Tắt mạng: hiện `No ad right now`, game chơi tiếp bình thường.
  - [ ] Xem ads xong không hiện popup Welcome back.
- **Wireframe / Art:** không cần art (icon ads đã có).
- **Asks:**
  - **GD:** duyệt doc.
  - **Art:** không cần.
  - **Dev:** đã code.
  - **QA:** kiểm tra 7 vị trí trên máy thật.
