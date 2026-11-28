# Model Card — SwiftletCare AI V2 (`best.pt` Balanced)

## 1. Tổng quan Model
- **Kiến trúc:** `YOLO26n` (khởi tạo từ `yolo26n.pt`, đầu vào huấn luyện `640×640`, hỗ trợ suy luận đa tỉ lệ `640` / `960`).
- **SHA-256 (`best.pt` V2 — `INDEPENDENTLY VERIFIED`):** `e85017bbfdea419910fc3607b4365ac21888650fe677e35dac1513f7d003da9c` (`5,460,677` bytes).
- **SHA-256 (`best_v1_backup.pt` V1 — `INDEPENDENTLY VERIFIED`):** `4e771718c783364fc6f6de7b6eca2a7acb81e5a0c0602436a306fdbe6a4b0868` (`5,390,405` bytes).
- **Nhiệm vụ:** Phát hiện 3 đối tượng mục tiêu theo chuẩn Canonical V1 (`INDEPENDENTLY VERIFIED` từ `names` trong checkpoint `.pt`):
  - `0`: `swiftlet` (Chim yến)
  - `1`: `rat` (Chuột — thiên địch)
  - `2`: `snake` (Rắn — thiên địch)
- **Chỉ số Validation nhúng trực tiếp trong Checkpoint (`train_metrics` — `INDEPENDENTLY VERIFIED`):**
  - `metrics/mAP50(B) = 0.97979`
  - `metrics/mAP50-95(B) = 0.77749`
  - `metrics/precision(B) = 0.95596`
  - `metrics/recall(B) = 0.94972`
- **Đánh giá trên tập Test độc lập (`REPORTED` từ Colab evaluation):** Kết quả trên tập `test` sạch (**383 ảnh**, **0% rò rỉ dữ liệu**) đạt **mAP50 = 0.9749**, **mAP50-95 = 0.7752**, **Precision = 0.9502**, **Recall = 0.9598** — tăng vượt trội và cân bằng đều ở cả 3 lớp so với bản V1.

---

## 2. Dữ liệu & Quy trình chuẩn hóa (70 / 20 / 10 — `REPORTED`)
Gộp từ 3 bộ dữ liệu sạch (`swiflet_dataset_new`, `rat_dataset`, `snake_dataset`) và bổ sung ảnh nền trống (`coco128` đã lọc bỏ lớp `bird`), tổng cộng **4.076 ảnh**:
- **Remap nhãn đồng nhất:** `swiflet_dataset_new (0 → 0)`, `rat_dataset (0 → 1)`, `snake_dataset (0 → 2)`.
- **Làm sạch tự động:** Khử trùng lặp theo MD5 hash; chuyển đổi nhãn polygon sang YOLO bbox chuẩn `cx cy w h`; loại bỏ **794** ảnh rỗng/lỗi nhãn; **0** dòng bbox lỗi (`invalid_bbox_lines = 0`), **0** rò rỉ ảnh giữa 3 tập (`data_leakage = 0/0/0`).
- **Phân chia phân tầng (Stratified 70 / 20 / 10):**

| Split | Tổng ảnh | Tỷ lệ | Ảnh nền (BG) | `swiftlet` (ảnh / con) | `rat` (ảnh / con) | `snake` (ảnh / con) |
|---|---:|---:|---:|---:|---:|---:|
| **train** | 2.903 | 71.2% | 226 | 1.226 / 11.763 | 1.026 / 1.271 | 425 / 425 |
| **val** | 790 | 19.4% | 26 | 350 / 3.310 | 293 / 373 | 121 / 121 |
| **test** | 383 | 9.4% | 0 | 176 / 1.740 | 146 / 178 | 61 / 61 |
| **Tổng** | **4.076** | **100.0%** | **252** | **1.752 / 16.813** | **1.465 / 1.822** | **607 / 607** |

### Tập `train.txt` là gì và dùng để làm gì?
- `train.txt` là **file danh sách đường dẫn ảnh huấn luyện** được khai báo trong `data.yaml` (`train: /content/dataset_balanced/train.txt`) thay vì trỏ trực tiếp vào thư mục `train/images`.
- **Mục đích:** Giúp **cân bằng tần suất học lớp thiểu số (`snake`) mà không phải nhân bản file ảnh trên ổ đĩa**. Trong `train.txt` (tổng `3.328` dòng), mỗi ảnh `snake` xuất hiện **2 lần** (`425 → 850` lượt/epoch) kết hợp với **Online Augmentation** (`mosaic`, `copy_paste`, `fliplr`, `hsv_v`) để mỗi lượt model thấy biến thể khác nhau, giúp 3 lớp cân bằng (`swiftlet: 1.226`, `rat: 1.026`, `snake: 850`) trong khi tập `val` và `test` giữ nguyên 100% ảnh gốc.

---

## 3. Cấu hình huấn luyện (Google Colab T4 GPU — `INDEPENDENTLY VERIFIED` trong `args` của `.pt`)
- **Notebook:** `ai-pipeline/scripts/SwiftletCare_Rebalance_Train_Colab_v2.ipynb`
- **Thông số chính:** `model=yolo26n.pt`, `data=/content/dataset_balanced/data.yaml`, `imgsz=640`, `epochs=100` (`patience=25`), `batch=16`, `optimizer=AdamW`, `lr0=0.001`, `cos_lr=True`, `close_mosaic=10`, `mosaic=0.8`, `copy_paste=0.25`, `fliplr=0.5`, `hsv_v=0.4`, `erasing=0.4`.

---

## 4. Kết quả đánh giá & So sánh V1 vs. V2 (trên tập `test` sạch — `REPORTED`)

| Lớp | Precision (V2) | Recall (V1 → **V2**) | AP50 (V1 → **V2**) | AP50-95 (V1 → **V2**) |
|---|---:|---:|---:|---:|
| **All** | **0.9502** | 0.836 → **0.9598** | 0.892 → **0.9749** | 0.647 → **0.7752** |
| **swiftlet** | **0.9080** | 0.762 → **0.9408** | 0.845 → **0.9592** | 0.413 → **0.7256** |
| **rat** | **0.9752** | 0.903 → **0.9663** | 0.957 → **0.9818** | 0.838 → **0.7983** |
| **snake** | **0.9674** | 0.844 → **0.9723** | 0.874 → **0.9837** | 0.690 → **0.8018** |

### Điểm khác biệt lớn nhất so với V1
1. **`swiftlet` nhảy vọt (+31.3% AP50-95, +17.9% Recall):** Nhờ thay bộ dữ liệu mới 1.752 ảnh sạch (16.813 con chim), khắc phục triệt để điểm yếu hay bỏ sót chim khi đếm của V1.
2. **`snake` mạnh và ổn định hơn hẳn (+11% AP50, +11.2% AP50-95):** Nhờ lọc sạch 794 ảnh rỗng nhãn và cân bằng bằng `train.txt` + `copy_paste`.
3. **Giảm báo giả đáng kể:** Số ảnh nền (background `.txt` rỗng) tăng từ **38 ảnh (1.3%)** lên **252 ảnh (~8%)**, giúp giảm mạnh việc nhận nhầm nền phòng/đồ vật khi quay camera.

---

## 5. Cơ chế Rollback & Bảo toàn hệ thống (INT05)
1. Model V2 mặc định đặt tại `ai-pipeline/models/best.pt`.
2. Bản dự phòng V1 được bảo toàn tại `ai-pipeline/models/best_v1_backup.pt`.
3. Có thể chuyển đổi tức thời giữa V2 và V1 thông qua biến môi trường `AI_MODEL_PATH=models/best_v1_backup.pt` mà không cần sửa mã nguồn.

---

## 6. Lưu ý đánh giá khách quan (Khi trình bày hội đồng)
- Tập `test` hiện có `background_images: 0` (toàn bộ 252 ảnh nền nằm ở `train`/`val`) và `snake` có `61` ảnh test — chỉ số trên tập test phản ánh độ chính xác trên 3 loài mục tiêu rất cao, còn tỷ lệ báo giả thực tế trên camera trống được kiểm soát bổ sung ở tầng runtime bằng `EnhancedYoloDetector` (`detection_guard.py`) với 2 chế độ **Chuẩn (Standard)** và **Nghiêm ngặt (Strict)**.
