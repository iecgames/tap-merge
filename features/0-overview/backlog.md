---
title: MTK - Backlog
type: backlog
status: current
owner: gd
summary: Ý tưởng tính năng và A/B test chưa xếp lịch của My Tiny Keycap, chấm điểm ICE
terms: [backlog, ab-test, roadmap]
---

# MTK - Backlog

- Score = `Impact × Confidence / Effort` (thang 1–5).
- Điểm dưới đây là đề xuất của Dev, GD / PO chưa duyệt.
- Submitter `Dev` = rút ra khi làm code và chạy mô phỏng.

## AB Test Ideas
| ID | Idea | Area | Impact | Confidence | Effort | Priority | Submitter | Date | Target | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `AB-01` | `boss.perkDmg` 0 / 0.5 / 1 | Main Gameplay | 5 | 4 | 1 | P1 | Dev | 24/12/2026 | — | todo | Score 20. Số mô phỏng ở [boss-fight](../1-main-gameplay/boss-fight.md) |
| `AB-02` | `sra.minutes` 2 / 3 | Economy | 4 | 3 | 1 | P1 | Dev | 24/12/2026 | — | todo | Score 12. Đo SRA / người / ngày |
| `AB-03` | `offer.moreAfter` 3 / 5 / 8 | IAP | 3 | 3 | 1 | P2 | Dev | 24/12/2026 | — | todo | Score 9. Đo tỉ lệ mua và tỉ lệ đóng popup |
| `AB-04` | `MinPlayTimeSec` 2400 / 1200 | IAA | 4 | 2 | 1 | P2 | Dev | 24/12/2026 | — | todo | Score 8. Theo dõi retention ngày 1 |

## Feature & Content Backlog
| ID | Area | Item | Impact | Confidence | Effort | Priority | Submitter | Date | Target | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `BL-01` | Art | Hình cấp 6, 7 cho 7 cap còn lại | 4 | 4 | 3 | P1 | PO | 24/12/2026 | — | blocked | Score 5.3. Chờ duyệt nét bộ mèo, xem [collection](../2-meta/collection.md) |
| `BL-02` | IAP | Gửi doanh thu IAP sang Adjust | 4 | 5 | 1 | P1 | Dev | 24/12/2026 | — | todo | Score 20. Cần trước khi chạy UA |
| `BL-03` | IAP | Kiểm tra giao dịch trên server | 3 | 3 | 4 | P3 | Dev | 24/12/2026 | — | todo | Score 2.3 |
| `BL-04` | Gameplay | Phím phụ, đẩy cao dần theo cấp | 3 | 2 | 4 | P3 | PO | 24/12/2026 | — | todo | Score 1.5. Chưa rõ thiết kế, xem [key-art](../../art/key-art.md) |
| `BL-05` | Audio | Tiếng merge, quà, mua, thắng boss | 3 | 4 | 2 | P2 | Dev | 24/12/2026 | — | todo | Score 6 |
| `BL-06` | Others | Notifications nhắc quay lại | 4 | 3 | 3 | P2 | Dev | 24/12/2026 | — | todo | Score 4. Game chưa có |
| `BL-07` | Meta | Thêm món LED | 2 | 3 | 2 | P3 | Dev | 24/12/2026 | — | todo | Score 3. LED mới có 1 món |
| `BL-08` | IAA | Bật banner | 3 | 2 | 2 | P2 | Dev | 24/12/2026 | — | todo | Score 3. Cần test máy thật, xem [banner-ads](../3-monet/iaa/banner-ads.md) |
| `BL-09` | FTUE | Nút Skip intro | 2 | 3 | 1 | P2 | Dev | 24/12/2026 | — | todo | Score 6. Xem [ftue](../1-main-gameplay/ftue.md) |
