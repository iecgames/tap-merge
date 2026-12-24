---
title: MTK - FTUE & Intro
type: feature
status: review
owner: gd
doc_version: v10
build_version: 1.0.0
summary: Truyện mở đầu với THE BUTTON và thứ tự mở khoá tính năng trong lần chơi đầu
terms: [ftue, intro, tutorial, story, the button, unlock]
links: [docs/features/1-main-gameplay/merge-board.md, docs/features/1-main-gameplay/gift-box.md, docs/features/2-meta/home-screen.md]
---

# MTK - FTUE & Intro

- **Doc version:** `v10` (24/12/2026)
- **Version Control:** [version-control](../0-overview/version-control.md)
- **Nguồn:** `src/game/game.js` (`startIntro`, `syncUnl`, `fill`)

## Summary of Changes (v10)
- `U01`: Đặc tả intro và thứ tự mở khoá.

## Open Decisions & Edge Cases
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Người chơi muốn bỏ qua intro | Không có nút Skip, nút góc màn chỉ bật / tắt tiếng. Đề xuất: **B** | A: giữ / B: hiện Skip từ cảnh 4 / C: hiện Skip từ đầu | GD | open |
| `EC-02` | Tắt app giữa intro | Lần sau chạy lại từ đầu | — | GD | decided |

## Full Specification

### Intro (chạy 1 lần cho mỗi save mới)
| Cảnh | Nội dung | Chữ trên màn |
| --- | --- | --- |
| 1 | 3 phím Kitty, Puppy, Banana | `In the world of keycaps...` / `...there lived a legend.` |
| 2 | Nút đỏ rơi xuống | `All hail THE BUTTON!` |
| 3 | Nút cười, rung màn | `Hahahahaha!` |
| 4 | Nút thách đấu | `Bet you can't tap me 1,000 times!` |
| 5 | Tap nút đỏ: 4 bar × 20 điểm, mỗi tap `1` / `2` / `5` / `10` điểm | `tap the red button!` |
| 6 | Bộ đếm tự chạy tới 1000 trong `3 s` rồi nổ | `KA-BOOM!` |
| 7 | Phím vàng của người chơi được lắp: đế rơi, tap, cap rơi | `Hey there, tiny keycap!` / `Your tap-tap journey starts now: collect every keycap...` / `...and challenge THE BUTTON!` / `Good luuuuuck!!!` |

- Cảnh 5 cần `36` tap (20 + 10 + 4 + 2).
- Cảnh 7 dựng phím đúng vị trí phím trong game, rồi mờ dần sang màn chính.
- Trong intro không mở popup mua hàng.

### Thứ tự mở khoá
| Mốc | Mở gì |
| --- | --- |
| Bắt đầu | Tap, Income |
| Income Lv `2` | Keys |
| 3–5 bar sau khi mua Keys Lv `1` | Chắc chắn rơi vật phẩm đầu tiên (Aura cấp 1) |
| Nhặt vật phẩm đầu tiên | Merge, Shop đầy đủ, Mega, popup thiếu coin |
| Mở Merge lần đầu | 1 hộp quà, xem [gift-box](gift-box.md) |
| Xong Aura | Auto (có bàn tay chỉ khi đủ coin) |
| Xong Kitty cap | Collection |
| `150` tap | Dùng thử cap, xem [tap-effects](tap-effects.md) |
| Đủ 2 món mới | Boss, xem [boss-fight](boss-fight.md) |

## Change Details

### `U01` — Intro và mở khoá
- **Requirement:** đúng 2 bảng trên.
- **Acceptance criteria:**
  - [ ] Save mới: intro chạy đủ 7 cảnh, kết thúc ở màn chính, không nhảy vị trí phím.
  - [ ] Chưa có vật phẩm: bấm Merge hiện `Unlocks with your first item`.
  - [ ] Mua Keys Lv 1: vật phẩm đầu rơi trong 3–5 bar.
- **Wireframe / Art:** phím trong intro theo góc nhìn ở [key-art](../../art/key-art.md).
- **Asks:**
  - **GD:** duyệt lời thoại, chốt EC-01.
  - **Art:** không cần thêm (đã vẽ lại 24/12/2026, MTK-8).
  - **Dev:** đã code; nút Skip chờ EC-01.
  - **QA:** chạy trên máy cài mới.
