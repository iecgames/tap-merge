---
title: Project Onboarding
type: guide
status: current
owner: team
summary: Chạy, test và build game My Tiny Keycap trên máy mới
terms: [onboarding, guide, build, setup, run]
---

# Project Onboarding

## Prerequisites
- Node `22.18` trở lên.
- JDK `21` (JDK 25 đi kèm Android Studio không chạy được).
- Android SDK, `targetSdk 36`, `minSdk 24`.
- Chi tiết kỹ thuật: `README.md` ở gốc nhánh code.

## Steps
1. `npm ci`
2. `npm run dev`: chơi trên trình duyệt ở `http://localhost:5173`, ads và IAP là bản giả.
3. `npm test`: chạy test tự động.
4. `npm run sync`: build web và chép vào `android/`.
5. `cd android && ./gradlew assembleDebug`: ra APK debug.

## Code nằm ở đâu
| Phần | File |
| --- | --- |
| Game | `src/game/game.js`, `src/game/game.css`, `index.html` |
| Số cân bằng | `src/game/config.ts` |
| Công thức | `src/game/economy.ts` |
| Rơi vật phẩm, quà | `src/game/drops.ts` |
| Danh sách món | `src/game/items.ts` |
| Gói IAP | `src/game/iap.ts`, `Billing.java` |
| Ads | `src/platform/ads.ts`, `src/platform/sfa.ts` |
| Art | `Tools/art/`, xem [key-art](../art/key-art.md) |
| Mô phỏng 14 ngày | `Tools/sim/` |

## Build release
- CI chỉ chạy khi đẩy lên nhánh `release/**`.
- Thiếu keystore trên CI: bản build ký bằng debug key, không tải lên Play được.
- `versionCode` = số lần chạy của workflow.

## Troubleshooting
- Gradle báo sai Java: trỏ Gradle JDK về JDK 21.
- Shop báo `Packs are not available right now.`: Play Console chưa có product, hoặc app không cài từ Google Play.
- Đổi hình phím mà game không đổi: chạy lại script trong `Tools/art/`, cuối cùng là `boxes.py`.
