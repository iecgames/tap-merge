---
title: QA Areas & Smoke Plan
type: qa
status: review
owner: qa
summary: Khu vực kiểm tra và 24 ca smoke cho bản 1.0.0 - core, merge, boss, ads, IAP, save
terms: [areas, qa, smoke, test plan]
code: [src/**, index.html, public/assets/**, android/app/src/main/**]
---

# QA Areas & Smoke Plan

## Scope
- Bản `1.0.0`, Android 7.0 trở lên.
- Chi tiết mong đợi nằm trong mục Acceptance criteria của từng doc tính năng.
- Bản debug mở được `chrome://inspect`; biến `window.__kc` cho phép chỉnh save khi test.

## Khu vực
| Khu vực | Doc | Mức rủi ro |
| --- | --- | --- |
| IAP | [iap-packs](../features/3-monet/iap/iap-packs.md), [shop](../features/3-monet/iap/shop.md) | Cao, chưa thử giao dịch thật |
| Ads | [rewarded-ads](../features/3-monet/iaa/rewarded-ads.md), [interstitial-ads](../features/3-monet/iaa/interstitial-ads.md) | Cao |
| Save | [boss-fight](../features/1-main-gameplay/boss-fight.md) (qua stage) | Cao |
| Merge | [merge-board](../features/1-main-gameplay/merge-board.md), [gift-box](../features/1-main-gameplay/gift-box.md) | Vừa |
| Hiệu ứng | [tap-effects](../features/1-main-gameplay/tap-effects.md) | Vừa, máy yếu |
| FTUE | [ftue](../features/1-main-gameplay/ftue.md) | Vừa |
| Còn lại | [collection](../features/2-meta/collection.md), [cap-paint](../features/2-meta/cap-paint.md), [settings](../features/4-others/settings.md) | Thấp |

## Test Cases
| ID | Scenario | Steps | Expected Result | Platform |
| --- | --- | --- | --- | --- |
| `QA-01` | Cài mới | 1. Cài app 2. Chơi hết intro | Vào màn chính, phím không nhảy vị trí | Android |
| `QA-02` | Bar đầu tiên | 1. Tap 20 lần | Coin rơi ra 1 lượt | all |
| `QA-03` | Mở khoá Keys | 1. Income Lv 2 2. Mua Keys Lv 1 3. Đầy 5 bar | Có vật phẩm đầu tiên, popup `First item!` | all |
| `QA-04` | Quà đầu | 1. Mở Merge lần đầu 2. Mở quà | Có ít nhất 1 cặp ghép được | all |
| `QA-05` | Ghép | 1. Kéo 2 món cùng cấp vào nhau | Ra món cấp kế tiếp, to hơn | all |
| `QA-06` | Đổi chỗ | 1. Kéo món lên món khác loại | 2 món đổi chỗ, không mất món | all |
| `QA-07` | Hàng khoá | 1. Có 10 kim cương 2. Mở hàng 1 | Trừ 10, thêm 6 ô | all |
| `QA-08` | Dải cấp | 1. Chạm từng loại món | Hình thẳng hàng, to dần | all |
| `QA-09` | Thiếu coin | 1. Bấm nâng cấp khi thiếu ít coin | Popup có nút ads và kim cương | Android |
| `QA-10` | Thắng boss 1 | 1. Hạ Banana | Nhận cap, 10 kim cương, 1 lọ màu, sang core 2 phím | all |
| `QA-11` | Qua stage | 1. Sau QA-10 xem ví và bàn merge | Coin và 3 nâng cấp về 0, bàn còn nguyên | all |
| `QA-12` | Thua boss | 1. Để hết 30 s 2. Watch ad | Đánh lại, HP đầy | Android |
| `QA-13` | Thoát boss | 1. Bấm X 2. Quit | Thanh boss về 0 | all |
| `QA-14` | BOOM | 1. Tap tay 300 lần | Nổ, cộng coin | all |
| `QA-15` | Hiệu ứng kẹt | 1. Gắn từng cap 2. Tap nhanh rồi mở Merge, Shop | Không còn hình kẹt | all |
| `QA-16` | Dùng thử | 1. Bấm TRY 2. Xem ads 3. Tắt mở app | Cap thử còn, đồng hồ đúng | Android |
| `QA-17` | Lọ màu | 1. Sơn 1 cap 2. Tắt mở app | Màu còn nguyên | all |
| `QA-18` | Không có mạng | 1. Tắt mạng 2. Bấm mọi nút ads | `No ad right now`, không treo | Android |
| `QA-19` | Interstitial | 1. Đặt `MinPlayTimeSec` = 0 2. Thắng boss | Hiện sau khi bấm Next stage | Android |
| `QA-20` | Vắng mặt | 1. Để nền 5 phút 2. Quay lại | Popup Welcome back | Android |
| `QA-21` | Mua gói nhiều lần | 1. Mua Diamonds $0.99 2 lần | Mỗi lần +20, không cộng thừa | Bản Google Play |
| `QA-22` | Mua rồi tắt app | 1. Trả tiền 2. Tắt app ngay 3. Mở lại | Nhận đủ, đúng 1 lần | Bản Google Play |
| `QA-23` | Khôi phục | 1. Mua No ad breaks 2. Cài lại | Gói còn hiệu lực | Bản Google Play |
| `QA-24` | Remote Config | 1. Đặt `{"gems":{"bossWin":20}}` 2. Mở app 2 lần 3. Thắng boss | Nhận 20 kim cương | Android |
