# SwiftletCare 

Tài liệu này mô tả **cách dùng** và **danh sách file theo từng module** để đưa vào Git repository của nhóm (giữ nguyên toàn bộ API V1, Canonical schema và chế độ `USE_MOCK=true`).

---

## 1. Cấu trúc file theo module

### A. Module AI (`ai-pipeline/`, `services/ai-service/`)
- `ai-pipeline/models/best.pt`: Trọng số mô hình nhận diện 3 đối tượng (`swiftlet`, `rat`, `snake`).
- `ai-pipeline/configs/pipeline.yaml`: Cấu hình inference (`imgsz: 960`), `ByteTrack` và ngưỡng cảnh báo thiên địch.
- `ai-pipeline/data/samples/15s.mp4`: Video mẫu bổ sung phục vụ kiểm thử trực tiếp trên giao diện.
- `services/ai-service/app/main.py`: Khởi tạo ứng dụng AI Service và nạp router.
- `services/ai-service/app/api/cameras.py`: Endpoint điều khiển camera, stream MJPEG `/stream`, nhận frame `/frame` và lọc nhiễu `/filter`.
- `services/ai-service/app/runtime/detection_guard.py`: Bộ tiền xử lý ánh sáng tối (LAB CLAHE 2 cấp), lọc 3 lớp chuẩn và Class-Agnostic NMS.
- `services/ai-service/app/runtime/camera_pipeline.py`: Pipeline `detect -> track -> predator`, giữ khung cho vật thể bay nhanh và đồng bộ frame MJPEG.
- `services/ai-service/app/runtime/manager.py`: Quản lý vòng đời pipeline theo từng `camera_id` và xử lý `push_frame`.

### B. Module Gateway, Hạ tầng & Frontend (`gateway/`, `infrastructure/`, `services/management-service/`, `frontend/`)
- `gateway/app/routes.py`: Proxy luồng MJPEG `/stream`, điều khiển `/start`, `/stop`, `/frame`, `/filter`, `/audio/analyze` và WebSocket `/ws/ai`, `/ws/telemetry`.
- `services/management-service/app/repositories/device_repository.py`: Xử lý an toàn trường `presence_info` khi thiết bị chưa có heartbeat.
- `infrastructure/mosquitto/mosquitto.conf`: Cấu hình broker MQTT cho môi trường chạy Docker cục bộ.
- `docker-compose.integrated.ai.yml`: File compose chạy đầy đủ các service tích hợp (kèm `AI_REDIS_URL` cho `ai-service`).
- `frontend/src/features/cameras/hooks/useCameras.js`: Hook quản lý danh sách camera, WebSocket `/ws/ai`, render trực tiếp kết quả `POST /frame` và chống nhấp nháy khung 250ms.
- `frontend/src/components/features/farm-owner/swiftlets/LiveCameraCard.jsx`: Khung xem Camera AI thống nhất 1 kiểu bounding box vàng/đỏ, tự kẹp nhãn chống tràn mép, chọn nguồn (Webcam, Ảnh/Video từ máy, RTSP, Video mẫu `10s`/`15s`/`38s`, Ảnh thiên địch) và nút *Lọc nhiễu: Chuẩn / Chặt*.
- `frontend/src/components/features/farm-owner/swiftlets/AudioAttractionPanel.jsx`: Giao diện 2 kênh loa nhà yến (**Loa gọi đàn** & **Loa ru trong nhà**) kèm nút nghe thử trực tiếp trên trình duyệt (tự ưu tiên `/audio/call.wav`, `/audio/lullaby.wav` nếu có, hoặc phát mô phỏng Web Audio API).
- `frontend/src/pages/farm-owner/Swiftlets/SwiftletsPage.jsx` & `SwiftletsPage.css`: Trang *Giám sát chim yến* tích hợp `LiveCameraCard` và `AudioAttractionPanel`.

---

## 2. Cách sử dụng

### Khởi chạy hệ thống Docker
```powershell
docker compose -p swiftletcare_ai -f docker-compose.integrated.ai.yml up -d --build
```
Truy cập giao diện tại `http://localhost:3000`, mở trang **Giám sát chim yến**.

### Sử dụng AI Camera & Video
1. Chọn **Nhà yến / Khu vực / Camera**.
2. Chọn nguồn đầu vào ở danh sách thả xuống:
   - **Webcam**: Dùng trực tiếp camera máy tính (cấp quyền trình duyệt).
   - **Ảnh / Video từ máy**: Tải lên ảnh hoặc video bất kỳ từ máy để kiểm thử.
   - **Video mẫu `10s` / `15s` / `38s`** hoặc **Ảnh mẫu thiên địch**: Chạy trực tiếp dữ liệu mẫu có sẵn trong `ai-pipeline/data/samples/`.
   - **Camera thực (RTSP)**: Kết nối luồng RTSP qua `rtsp://mediamtx:8554/cam01`.
3. Bấm **Bắt đầu AI**:
   - Dùng **Lọc nhiễu: Chuẩn** cho video tối, mờ hoặc chim bay nhanh.
   - Chuyển sang **Lọc nhiễu: Chặt** khi quay trong môi trường nhiều vật thể gây nhiễu.
   - Bật/tắt **ByteTrack & Khung** để ẩn/hiện bounding box và quỹ đạo di chuyển, **Âm báo: Bật/Tắt** để bật/tắt còi cảnh báo khi phát hiện chuột/rắn.

### Sử dụng Hệ thống Âm thanh Nhà yến
- **Loa gọi đàn (Loa ngoài):** Bật/tắt công tắc, chỉnh khung giờ phát (mặc định `05:30 – 19:00`) và bấm **Nghe thử tiếng gọi đàn**.
- **Loa ru trong nhà (Loa trong):** Bật/tắt công tắc (chế độ `24/24`) và bấm **Nghe thử tiếng ru**.
- Nếu có file âm thanh thật, đặt tại `frontend/public/audio/call.wav` và `frontend/public/audio/lullaby.wav`; hệ thống sẽ tự động phát thay cho âm thanh mô phỏng.
