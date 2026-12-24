---
title: MTK - Key Art
type: art
status: review
owner: art
summary: Chuẩn vẽ phím nhìn chéo từ trên, kích thước theo cấp, bảng màu đế và thứ tự chạy script art
terms: [key art, angle, keycap art, tier size, icon, art pipeline, phím phụ]
links: [docs/features/2-meta/collection.md, docs/features/1-main-gameplay/merge-board.md, docs/features/4-others/app-icon.md]
---

# MTK - Key Art

- **Figma / Reference:** TBD - chưa có file Figma; chuẩn hiện tại là ảnh phím vịt vàng PO gửi ngày 24/12/2026.
- **Target folder:** `public/assets/`, `public/assets/new/`, `android/app/src/main/res/`
- **Nguồn vẽ:** `Tools/art/` (không sửa trực tiếp file PNG)

## Open Decisions
| ID | When | Current / Proposal | Options | Decider | Status |
| --- | --- | --- | --- | --- | --- |
| `EC-01` | Dáng phím chính | Nhìn chéo từ trên, thành trước cao. PO chọn lại ngày 24/12/2026, thay cho bản bẹt | — | PO | decided |
| `EC-02` | Phím phụ, đẩy cao dần theo cấp | TBD - cần xác nhận: phím phụ là gì, nằm ở đâu, mở khi nào. Game chưa có phím phụ | A: thêm phím nhỏ cạnh phím chính / B: bỏ ý này | PO | open |
| `EC-03` | Nét vẽ cấp 6, 7 | Duyệt bộ mèo trước, xem [collection](../features/2-meta/collection.md) | — | PO | open |

## Visual / Audio Direction

![Phím ở stage 2](../img/tap-core/two-keys.png)

### Góc nhìn
- Mọi phím, switch và nút hình phím: nhìn chéo từ trên, thấy mặt trên và thành trước.
- Tỉ lệ theo bề ngang của đế: đế cao `1.12`, thành trước của đế `0.23`, cap nhô lên trên mép sau `0.2`.
- Thành trước của cap: `0.32` bề ngang cap.
- Viền: màu `#010d47`, bo tròn, dày đều.
- 2 cạnh thành trước: một cạnh sáng, một cạnh tối.

### Màu đế
| Đế | Mặt trên | Thành trước |
| --- | --- | --- |
| Trắng | `#fff8ea` | `#ecc9ae` |
| Mint | `#cdffe7` | `#86cba8` |
| Pink | `#ffbdd5` | `#e685a8` |
| Wood | `#efb260` | `#c98a42` |

### To dần theo cấp
| Cấp | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Phần ô được lấp | 43% | 51% | 59% | 67% | 75% | 83% | 92% |

- Script `boxes.py` đo phần có hình của từng PNG, nên hình trống viền bao nhiêu cũng hiện đúng cỡ.
- Hình luôn nằm giữa ô.

### Switch theo cấp
1. Cần gạt.
2. Vỏ mở.
3. Vỏ có lò xo.
4. Thêm cần gạt trên lò xo.
5. Switch hoàn chỉnh, chân vàng.

## Naming & Export Rules
- **Format:** PNG nền trong; cap và đế trên khung `384 × 384`, đế 2 phím ngang `540`.
- **Naming convention:** `<item>_t1` … `<item>_t4` là các mảnh, `<item>` là cấp 5, `<item>_l6` và `<item>_l7` là cấp 6, 7.
- **Chân cap:** luôn ở `y = 292` để cap và đế khớp nhau.
- **Thứ tự chạy:**
  1. `square_keys.py`, `draw_keys.py`, `draw_switches.py`
  2. `draw_levels.py`, `draw_icon.py`, `draw_story.py`
  3. `draw_shop.py`, cuối cùng `boxes.py`
- **Kiểm tra:** `npm test` báo lỗi khi thiếu hình hoặc cấp cao không to hơn cấp thấp.
- Đổi đế thì xem lại vị trí móc treo `.chm` trong `src/platform.css`.

## Việc còn lại cho Art
- Duyệt nét bộ mèo (EC-03), sau đó 14 hình cấp 6 và 7 cho 7 cap còn lại.
- Góp ý hình 9 gói trong shop và 6 lọ màu.
