---
title: MTK - Banner Ads
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Banner đáy màn chính - đã code nhưng đang tắt vì chưa tải được trên máy ảo
terms: [banner, MAX banner]
links: [docs/features/3-monet/iaa/interstitial-ads.md, docs/features/3-monet/iap/iap-packs.md]
---

# MTK - Banner Ads

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../../0-overview/version-control.md)
- **Nguồn:** `src/main.ts` (`BANNER_ON`), `src/platform/ads.ts`

## Summary of Changes (v10)
- `U01`: Banner đã code, đang tắt.

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Bật banner ở bản 1.0.0 | Đang tắt trong code; trên máy ảo MAX không trả lời khi tải banner. Đề xuất: test máy thật rồi mới quyết | A: tắt / B: bật nếu máy thật chạy | PO | open |
| `EC-02` | Người mua gói No ad breaks | Code chưa ẩn banner với người mua. Đề xuất: **A** | A: ẩn luôn banner / B: chỉ bỏ interstitial | PO | open |

## Full Specification
- Trạng thái ở bản này: **tắt**, không có Remote Config để bật.
- Khi bật: nằm ở đáy, nền trắng, chỉ ở màn chính khi không có popup hoặc panel.
- Chỗ của banner được giữ lại khi banner ẩn, màn chơi không bị nhảy.

## Change Details

### `U01` — Banner
- **Requirement:** không hiện banner ở bản này.
- **Acceptance criteria:**
  - [ ] Không có banner ở mọi màn.
- **Wireframe / Art:** không cần art.
- **Asks:**
  - **GD:** —
  - **Art:** không cần.
  - **Dev:** thử banner trên máy thật; làm EC-02 khi chốt.
  - **QA:** kiểm tra lại khi bật.
