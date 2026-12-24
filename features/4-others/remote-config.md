---
title: MTK - Remote Config
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: 2 key Remote Config của game, cách ghi đè và nơi mô tả từng nhóm tham số
terms: [remote config, MTK_Game_Parameters, MTK_SFA_Parameters, config, tuning]
links: [docs/features/3-monet/iaa/interstitial-ads.md, docs/features/3-monet/economy/economy.md]
---

# MTK - Remote Config

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../0-overview/version-control.md)
- **Nguồn:** `src/game/config.ts`, `src/platform/sfa.ts`, `src/main.ts`

## Summary of Changes (v10)
- `U01`: Mọi số cần cân bằng nằm ở 1 key.

## Full Specification

### 2 key trên Firebase
| Key | Nội dung | Có hiệu lực |
| --- | --- | --- |
| `MTK_Game_Parameters` | Số cân bằng của game | Từ lần mở app kế tiếp |
| `MTK_SFA_Parameters` | Luật [interstitial](../3-monet/iaa/interstitial-ads.md) | Ngay khi tải về |

### Cách ghi đè
- Giá trị là JSON, chỉ ghi các số cần đổi.
- Ví dụ: `{"sra":{"minutes":3},"gift":{"pityAfter":4}}`
- Tên sai, sai kiểu hoặc số âm: bỏ qua, dùng số mặc định.
- Mảng rỗng cũng bị bỏ qua.
- Để trống key: về mặc định.

### Nhóm trong `MTK_Game_Parameters`
| Nhóm | Mô tả và giá trị mặc định ở |
| --- | --- |
| `sra`, `gems.freeAd`, `gems.freeEveryHours` | [economy](../3-monet/economy/economy.md) |
| `gems.bossWin`, `boss` | [boss-fight](../1-main-gameplay/boss-fight.md) |
| `offer` | [offer-popup](../3-monet/iap/offer-popup.md) |
| `board` | [merge-board](../1-main-gameplay/merge-board.md) |
| `gift` | [gift-box](../1-main-gameplay/gift-box.md) |
| `jar` | [cap-paint](../2-meta/cap-paint.md) |
| `rage`, `trial` | [tap-effects](../1-main-gameplay/tap-effects.md) |
| `iap` (gói) | [iap-packs](../3-monet/iap/iap-packs.md) |
| `iap.piggy…` | [piggy-bank](../3-monet/iap/piggy-bank.md) |

### Lưu ý
- Giá tiền của gói đặt trên Play Console, không nằm trong Remote Config.
- `board.open` nên là bội số của 6, vì bàn có 6 cột.

## Change Details

### `U01` — Một key cho mọi số
- **Requirement:** chỉnh số không cần build mới.
- **Acceptance criteria:**
  - [ ] Đặt ví dụ ở trên lên Firebase, mở app 2 lần: lần 2 dùng số mới.
  - [ ] Đặt JSON hỏng: game chạy với số mặc định.
- **Wireframe / Art:** không cần art.
- **Asks:**
  - **GD:** tạo 2 key trên Firebase khi cần chỉnh.
  - **Art:** không cần.
  - **Dev:** đã code.
  - **QA:** chạy acceptance criteria.
