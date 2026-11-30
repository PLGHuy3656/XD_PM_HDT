# SwiftletCare / NestMate — Mobile IoT UI (PWA)

Giao diện di động (Mobile Web / PWA) chuyên biệt cho phần **IoT Nhà Yến**, đồng bộ 100% bảng màu, nhận diện thương hiệu (`NestMate`) và API Gateway (`/api/*`) với giao diện Web `frontend/`.

## Tính năng chính
- **Đăng nhập** đồng bộ JWT với API Gateway (`http://localhost:48000`) + chế độ **Xem thử Offline (Demo IoT)** khi chưa bật Docker.
- **Tổng quan IoT:** Trạng thái Node ESP32 trực tuyến, cường độ Wi-Fi (RSSI), nguồn dữ liệu (`PHYSICAL` / `SIMULATED`), 4 chỉ số môi trường, trạng thái 4 Relay và cảnh báo gần đây.
- **Giám sát Môi trường:** 4 thẻ cảm biến (Nhiệt độ, Độ ẩm, CO₂, Ánh sáng — hiển thị `--` và nhãn `Không có cảm biến` khi không lắp phần cứng), biểu đồ xu hướng SVG theo khung `6 giờ` / `24 giờ` / `7 ngày`.
- **Điều khiển thiết bị & Ngưỡng:** Chuyển đổi `AUTO / MANUAL`, bật/tắt 4 Relay (`misting`, `fan`, `heater`, `alarm`) gửi lệnh MQTT `SET_RELAY`, chỉnh ngưỡng Nhiệt độ & Độ ẩm lưu xuống Flash NVS của ESP32 (`UPDATE_THRESHOLDS`), xem thông số phần cứng (Device ID, RSSI, Free Heap).
- **Cảnh báo:** Lọc `Tất cả / Đang mở / Đã xử lý`, xác nhận (`Acknowledge`) và xử lý xong (`Resolve`).

## Cách chạy nhanh
```bash
cd mobile-iot
npm install
npm run dev
```
Hoặc nhấp đúp `chay_mobile_iot.bat` → truy cập `http://localhost:43002` (hoặc `http://<IP_LAN>:43002` từ điện thoại).
