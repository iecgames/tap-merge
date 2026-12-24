---
title: MTK - Interstitial Ads (SFA)
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Điều kiện hiện interstitial sau khi thắng boss, cooldown và tham số Remote Config
terms: [interstitial, SFA, cooldown, app open, no ad breaks]
links: [docs/features/3-monet/iaa/rewarded-ads.md, docs/features/3-monet/iap/iap-packs.md, docs/features/4-others/remote-config.md]
---

# MTK - Interstitial Ads (SFA)

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../../0-overview/version-control.md)
- **Nguồn:** `src/platform/sfa.ts`, `src/platform/ads.ts`, `src/main.ts`

## Summary of Changes (v10)
- `U01`: Luật interstitial theo chuẩn studio.

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Interstitial đầu tiên | Sau 40 phút chơi cộng dồn. Đề xuất: giữ mặc định studio, chỉnh qua Remote Config khi có retention | A: 40 phút / B: sớm hơn | PO | open |

## Full Specification

### Khi nào hiện
- Sau khi bấm nút ở popup `Boss defeated!`.
- Phải đủ tất cả điều kiện:
  1. Tổng thời gian chơi từ lúc cài ≥ `2400 s`.
  2. Cách rewarded gần nhất hơn `120 s`.
  3. Cách interstitial gần nhất ít nhất `120 s`.
  4. Số boss thắng trong ngày đạt mức yêu cầu của ngày đó (mặc định không yêu cầu).
  5. Ads đã tải xong.
- Cooldown tính lại từ đầu mỗi lần mở app.

### Tuỳ chọn, mặc định tắt
- `IntervalWinSfa` > 0: cứ N lần thắng trong ngày thì hiện, bỏ qua các điều kiện trên.
- `AppOpenSfa`: hiện khi mở app, từ level 2 trở đi, theo điều kiện 1–3 và 5.

### Không hiện
- Đã mua gói No ad breaks, xem [iap-packs](../iap/iap-packs.md).

## Remote Config
| Key (`MTK_SFA_Parameters`) | Default | Override |
| --- | --- | --- |
| `MinPlayTimeSec` | `2400` | — |
| `TimeCooldownSfa1` | `120` | — |
| `TimeCooldownSfaAfterRa1` | `120` | — |
| `StartingSFAWinRequirementsByDays` | `{}` | — |
| `IntervalWinSfa` | `-1` | — |
| `AppOpenSfa` | `false` | — |
| `ABVersion` | `"Default"` | — |

## Change Details

### `U01` — Interstitial
- **Requirement:** đúng luật ở trên.
- **Acceptance criteria:**
  - [ ] Dưới 40 phút chơi: thắng boss không có interstitial.
  - [ ] Vừa xem rewarded xong dưới 120 s: không có interstitial.
  - [ ] Có gói No ad breaks: không bao giờ có interstitial.
- **Wireframe / Art:** không cần art.
- **Asks:**
  - **GD:** duyệt doc.
  - **Art:** không cần.
  - **Dev:** đã code, test tự động `test/sfa.test.mjs`.
  - **QA:** hạ `MinPlayTimeSec` qua Remote Config để test nhanh.
