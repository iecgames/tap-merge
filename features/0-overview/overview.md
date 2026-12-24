---
title: MTK - Game Overview
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: My Tiny Keycap - game idle tap phím kết hợp merge, vòng chơi chính và bản đồ tài liệu
terms: [overview, game-overview, my tiny keycap, core loop, MTK]
links: [docs/features/0-overview/version-control.md, docs/features/0-overview/backlog.md]
---

# MTK - Game Overview

- **Doc version:** `v10` (24/12/2026)
- **Build:** `1.0.0`
- **Version Control:** [version-control](version-control.md)
- **Backlog:** [backlog](backlog.md)

## Summary of Changes (v10)
- `U01`: Bộ doc đầu tiên, viết từ code ngày 24/12/2026.

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Tên game | App và Settings ghi `My Tiny Keycap`, `doc-keeper.json` ghi `My Tiny Keycaps`. Đề xuất: dùng `My Tiny Keycap` | A: Keycap / B: Keycaps | PO | open |

## Game
- **Thể loại:** idle tap kết hợp merge.
- **Nền tảng:** Android 7.0 trở lên, màn dọc.
- **Ngôn ngữ trong game:** tiếng Anh.
- **Package:** `com.my.tiny.keycap`.

## Vòng chơi
1. Tap phím đầy bar → ra coin và vật phẩm.
2. Coin mua Income, Keys, Auto → bar ra nhiều hơn.
3. Merge vật phẩm → món mới vào Collection → tap mạnh hơn, hiệu ứng đẹp hơn.
4. Đủ món mới → đánh boss 30 giây.
5. Thắng → đổi core 1 phím / 2 phím, coin và nâng cấp về 0, bar và boss khó dần.

## Bản đồ tài liệu
| Nhóm | Tài liệu |
| --- | --- |
| Main Gameplay | [tap-core](../1-main-gameplay/tap-core.md), [merge-board](../1-main-gameplay/merge-board.md), [gift-box](../1-main-gameplay/gift-box.md), [boss-fight](../1-main-gameplay/boss-fight.md), [tap-effects](../1-main-gameplay/tap-effects.md), [ftue](../1-main-gameplay/ftue.md) |
| Meta Game | [home-screen](../2-meta/home-screen.md), [collection](../2-meta/collection.md), [cap-paint](../2-meta/cap-paint.md) |
| Monet · Economy | [economy](../3-monet/economy/economy.md) |
| Monet · IAA | [rewarded-ads](../3-monet/iaa/rewarded-ads.md), [interstitial-ads](../3-monet/iaa/interstitial-ads.md), [banner-ads](../3-monet/iaa/banner-ads.md) |
| Monet · IAP | [iap-packs](../3-monet/iap/iap-packs.md), [shop](../3-monet/iap/shop.md), [piggy-bank](../3-monet/iap/piggy-bank.md), [offer-popup](../3-monet/iap/offer-popup.md) |
| Others | [remote-config](../4-others/remote-config.md), [settings](../4-others/settings.md), [audio](../4-others/audio.md), [app-icon](../4-others/app-icon.md) |
| Art, QA, Dev | [key-art](../../art/key-art.md), [areas](../../qa/areas.md), [onboarding](../../guides/onboarding.md) |

## Chưa có trong project
- Level thiết kế tay, Level Unlock, Helper / Booster, Editor.
- Profile, bảng xếp hạng, đăng nhập, lưu cloud (save chỉ nằm trên máy).
- Notifications.
- Nhạc nền.
- iOS.
- Doc Event Tracking: event đã có trong code, bảng event do người phụ trách tracking giữ.

## Versions

Each released version is a git tag `docs/<build>-<docVer>` (created by `vc-new … --push` or `vc-tag`). Compare two versions with `vc-diff <from> [<to>]` or `doc-diff <slug> <from> [<to>]`.

| Build | Doc Ver | Tag | Date | Compare |
| --- | --- | --- | --- | --- |
