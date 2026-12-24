---
title: MTK - Version Control 1.0.0 / v10
type: version-control
status: current
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Phạm vi và tiến độ từng part của My Tiny Keycap bản 1.0.0, doc v10
terms: [v10, release, version-control]
code_commit: ""
---

# MTK - Version Control 1.0.0 / v10

- **Doc Version:** `v10`
- **Build Version:** 1.0.0
- **Target Date:** TBD - cần xác nhận

## Scope & Progress

Valid statuses: `todo` | `in_progress` | `done` | `verified` | `blocked` | `na` | `recheck`.
Change values: `Giữ` | `Đổi` | `Mới` | `A/B test` | `Mốc v0`.
Rule: Dev / Art / QA work starts once `GD` is `done` / `verified` (or `na`).
A part cell is `status`, `status · PIC` or `status · PIC · dd/mm/yyyy` (deadline; `status · · dd/mm/yyyy` without a PIC).
One table per group (Overview, Main Gameplay, Meta Game, Monet · Economy / IAA / IAP, Others); `AB Test · vN` blocks come last.
This file always holds the latest version only: older versions are git tags `docs/<build>-<docVer>` (see the overview's Versions).

### Overview

| Item | Change | Doc | Doc Ver | GD | Art | Dev | QA | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Game Overview | Mới | [overview](overview.md) | v10 | todo | na | na | na | Chờ GD duyệt |

### Main Gameplay

| Item | Change | Doc | Doc Ver | GD | Art | Dev | QA | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Tap & Phím | Mới | [tap-core](../1-main-gameplay/tap-core.md) | v10 | todo | na | todo | todo | MTK-1, MTK-8. [dev: code xong, chờ GD duyệt doc] |
| Merge Board | Mới | [merge-board](../1-main-gameplay/merge-board.md) | v10 | todo | na | todo | todo | MTK-5, MTK-8. [dev: code xong, chờ GD duyệt doc] |
| Gift Box | Mới | [gift-box](../1-main-gameplay/gift-box.md) | v10 | todo | na | todo | todo | MTK-5. [dev: code xong, chờ GD duyệt doc] |
| Boss Fight | Mới | [boss-fight](../1-main-gameplay/boss-fight.md) | v10 | todo | na | todo | todo | MTK-4; EC-01 chờ PO chốt. [dev: code xong, chờ GD duyệt doc] |
| Tap Effects | Mới | [tap-effects](../1-main-gameplay/tap-effects.md) | v10 | todo | todo | todo | todo | MTK-7. [dev: code xong, chờ GD duyệt doc] |
| FTUE & Intro | Mới | [ftue](../1-main-gameplay/ftue.md) | v10 | todo | todo | todo | todo | MTK-8. [dev: code xong, chờ GD duyệt doc] |

### Meta Game

| Item | Change | Doc | Doc Ver | GD | Art | Dev | QA | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Home Screen | Mới | [home-screen](../2-meta/home-screen.md) | v10 | todo | todo | todo | todo | MTK-8. [dev: code xong, chờ GD duyệt doc] |
| Collection | Mới | [collection](../2-meta/collection.md) | v10 | todo | todo | todo | todo | MTK-6; [art: còn 14 hình cấp 6-7, chờ PO duyệt bộ mèo]. [dev: code xong, chờ GD duyệt doc] |
| Lọ màu | Mới | [cap-paint](../2-meta/cap-paint.md) | v10 | todo | todo | todo | todo | MTK-6. [dev: code xong, chờ GD duyệt doc] |

### Monet · Economy

| Item | Change | Doc | Doc Ver | GD | Art | Dev | QA | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Economy | Mới | [economy](../3-monet/economy/economy.md) | v10 | todo | na | todo | todo | MTK-4. [dev: code xong, chờ GD duyệt doc] |

### Monet · IAA

| Item | Change | Doc | Doc Ver | GD | Art | Dev | QA | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Rewarded Ads (SRA) | Mới | [rewarded-ads](../3-monet/iaa/rewarded-ads.md) | v10 | todo | na | todo | todo | MTK-4, MTK-7. [dev: code xong, chờ GD duyệt doc] |
| Interstitial Ads (SFA) | Mới | [interstitial-ads](../3-monet/iaa/interstitial-ads.md) | v10 | todo | na | todo | todo | Luật có sẵn từ trước, MTK-9 thêm gói No ad breaks. [dev: code xong, chờ GD duyệt doc] |
| Banner Ads | Mới | [banner-ads](../3-monet/iaa/banner-ads.md) | v10 | todo | na | todo | todo | Code có sẵn nhưng đang tắt; EC-01 chờ PO chốt. [dev: có sẵn từ trước, chờ GD duyệt doc] |

### Monet · IAP

| Item | Change | Doc | Doc Ver | GD | Art | Dev | QA | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| IAP Packs | Mới | [iap-packs](../3-monet/iap/iap-packs.md) | v10 | todo | todo | todo | todo | MTK-9; [qa: cần 11 product trên Play Console, chưa thử giao dịch thật]. [dev: code xong, chờ GD duyệt doc] |
| Shop | Mới | [shop](../3-monet/iap/shop.md) | v10 | todo | todo | todo | todo | MTK-9. [dev: code xong, chờ GD duyệt doc] |
| Piggy Bank | Mới | [piggy-bank](../3-monet/iap/piggy-bank.md) | v10 | todo | na | todo | todo | MTK-9. [dev: code xong, chờ GD duyệt doc] |
| Offer Popup | Mới | [offer-popup](../3-monet/iap/offer-popup.md) | v10 | todo | na | todo | todo | MTK-4, MTK-9. [dev: code xong, chờ GD duyệt doc] |

### Others

| Item | Change | Doc | Doc Ver | GD | Art | Dev | QA | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Remote Config | Mới | [remote-config](../4-others/remote-config.md) | v10 | todo | na | todo | todo | MTK-4. [dev: code xong, chờ GD duyệt doc] |
| Settings | Mới | [settings](../4-others/settings.md) | v10 | todo | na | todo | todo | EC-01: nút Reset trên bản release. [dev: có sẵn từ trước, chờ GD duyệt doc] |
| Audio | Mới | [audio](../4-others/audio.md) | v10 | todo | na | todo | todo | Chưa có tiếng merge, quà, mua. [dev: có sẵn từ trước, chờ GD duyệt doc] |
| App Icon & Store | Mới | [app-icon](../4-others/app-icon.md) | v10 | todo | todo | todo | todo | MTK-8; EC-01, EC-02 chờ PO. [dev: code xong, chờ GD duyệt doc] |

## AB Test

Planned variants: none. Add a variant block with `new-version <slug> <vN> --ab`.

## Release Gate
- [ ] All active items `done` across GD, Art, Dev, QA
- [ ] `.doc-keeper/doc-keeper.bat lint` and `vc-check` pass with 0 errors
- [ ] QA impact & smoke check passed ([areas](../../qa/areas.md))
- [ ] Tagged `docs/1.0.0-v10` (the next `vc-new <vN> --build <x.y.z> --push` tags it)

## Feature Status

Is each Scope item finished and in a build? Kept by `vc-feature` (`vc-feature sync` refreshes it); QA's own result stays in the QA column.
- `done (auto)`: GD, Art and Dev are `done` / `verified` / `na` and a build has the Dev commit (no build needed when Dev is `na`); `na (auto)`: Art, Dev and QA are all `na`; else `todo (auto)`.
- GD or PO may override a status: `<status> · <GD or PO> <name> · <dd/mm/yyyy>`, the reason in Notes. It wins until `vc-feature <item> --clear-override`.
- Build `<ver> (<n>)` is the tag `build-<platform>/<ver>/<n>`; Dev commit names the commit(s) of the item.

| Item | Status | Build | Dev commit | Notes |
| --- | --- | --- | --- | --- |
| Game Overview | na (auto) | — | — | — |
| Tap & Phím | todo (auto) | — | 7c14c7f, 9c70993 | — |
| Merge Board | todo (auto) | — | 7275551, 4fc52cb | — |
| Gift Box | todo (auto) | — | 7275551 | — |
| Boss Fight | todo (auto) | — | c68bacf | — |
| Tap Effects | todo (auto) | — | 0c12934, c68411d, 8b2519d | — |
| FTUE & Intro | todo (auto) | — | b7a068c | — |
| Home Screen | todo (auto) | — | b7a068c | — |
| Collection | todo (auto) | — | b6ef11f, 9c70993 | — |
| Lọ màu | todo (auto) | — | b6ef11f | — |
| Economy | todo (auto) | — | c68bacf | — |
| Rewarded Ads (SRA) | todo (auto) | — | c68bacf, 0c12934 | — |
| Interstitial Ads (SFA) | todo (auto) | — | 633e923 | — |
| Banner Ads | todo (auto) | — | — | — |
| IAP Packs | todo (auto) | — | 633e923 | — |
| Shop | todo (auto) | — | 633e923 | — |
| Piggy Bank | todo (auto) | — | 633e923 | — |
| Offer Popup | todo (auto) | — | c68bacf, 633e923 | — |
| Remote Config | todo (auto) | — | c68bacf | — |
| Settings | todo (auto) | — | — | — |
| Audio | todo (auto) | — | — | — |
| App Icon & Store | todo (auto) | — | b7a068c | — |
