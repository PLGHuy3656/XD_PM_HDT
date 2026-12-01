# SwiftletCare Mobile

Ứng dụng mobile **React Native (Expo)** cho hệ thống quản lý nhà yến SwiftletCare.

## Yêu cầu

- Node.js >= 18
- npm hoặc yarn
- **Expo CLI**: `npm install -g expo-cli`
- **Expo Go** trên điện thoại (Android/iOS) để test nhanh

## Cài đặt

```bash
cd XD_PM_HDT/mobile
npm install
```

## Chạy ứng dụng

```bash
# Khởi động Expo dev server
npm start

# Hoặc chạy trực tiếp trên platform
npm run android    # Android emulator
npm run ios        # iOS simulator (macOS only)
npm run web        # Trình duyệt web
```

Sau khi chạy, quét QR code bằng **Expo Go** trên điện thoại thật.

---

## Cấu hình API & Chế độ Mock/Live

Mở `src/api/config.js` hoặc chỉnh trực tiếp trên ứng dụng tại màn hình **Đăng nhập** (`Live API / Mock Demo`) và **Cài đặt tài khoản**:

```js
// Mặc định kết nối Backend thật qua API Gateway (có thể bật Mock trong ứng dụng)
export const DEFAULT_API_BASE_URL = 'http://localhost:8000' // hoặc http://10.0.2.2:8000 trên Android emulator
export let USE_MOCK = false
```

> ⚠️ Khi test trên điện thoại thật, **phải dùng IP LAN của máy tính** (ví dụ `http://192.168.1.X:8000`) và đảm bảo API Gateway lắng nghe `0.0.0.0` (không chỉ `127.0.0.1`).

---

## Tài khoản kiểm thử

### Chế độ Mock Demo (khi bật Mock trong app)
| Role | Email | Mật khẩu |
|---|---|---|
| 🌾 Chủ nhà yến | `owner@nestmate.dev` | `123456` |
| 🔧 Kỹ thuật viên | `tech@nestmate.dev` | `123456` |
| ⚙️ Quản trị | `admin@nestmate.dev` | `123456` |

### Chế độ Live API (Seed Database Backend)
| Role | Email | Mật khẩu |
|---|---|---|
| 🌾 Chủ nhà yến | `owner.a.demo@nestmate.dev` | `owner_demo_password_2026` |

---

## Cấu trúc dự án

```
mobile/
├── app/                      # Expo Router screens
│   ├── _layout.jsx           # Root layout (AuthProvider)
│   ├── index.jsx             # Route guard → redirect theo role
│   ├── (auth)/               # Màn hình đăng nhập
│   │   └── login.jsx
│   ├── (owner)/              # Farm Owner screens
│   │   ├── _layout.jsx       # Bottom tab navigator (xanh lá)
│   │   ├── dashboard.jsx     # Tổng quan + telemetry + alerts
│   │   ├── farms.jsx         # Danh sách nhà yến + khu vực
│   │   ├── environment.jsx   # Giám sát môi trường realtime
│   │   ├── swiftlets.jsx     # Camera + đếm chim + AI events
│   │   ├── alerts.jsx        # Danh sách cảnh báo + xử lý
│   │   └── analytics.jsx     # Phân tích + xu hướng
│   ├── (technician)/         # Technician screens
│   │   ├── _layout.jsx       # Bottom tab navigator (xanh dương)
│   │   ├── dashboard.jsx     # Tổng quan thiết bị + cảnh báo
│   │   ├── devices.jsx       # Danh sách thiết bị + filter
│   │   ├── environment.jsx   # Môi trường (view only)
│   │   ├── diagnostics.jsx   # Chẩn đoán thiết bị
│   │   └── alerts.jsx        # Cảnh báo
│   └── (admin)/              # Admin screens
│       ├── _layout.jsx       # Bottom tab navigator (tím)
│       ├── dashboard.jsx     # Tổng quan hệ thống
│       ├── users.jsx         # Quản lý người dùng
│       ├── farms.jsx         # Danh sách nhà yến
│       ├── devices.jsx       # Thiết bị
│       └── system.jsx        # Trạng thái services + monitoring
├── src/
│   ├── api/                  # API layer (giống web frontend)
│   │   ├── config.js         # API_BASE_URL, USE_MOCK
│   │   ├── client.js         # HTTP client với JWT auth
│   │   ├── endpoints.js      # Tất cả API endpoints
│   │   └── modules/          # API theo từng domain
│   │       ├── authApi.js
│   │       ├── farmsApi.js
│   │       ├── devicesApi.js
│   │       ├── telemetryApi.js
│   │       ├── alertsApi.js
│   │       ├── analyticsApi.js
│   │       ├── camerasApi.js
│   │       └── usersApi.js
│   ├── context/
│   │   └── AuthContext.jsx   # Auth state (AsyncStorage + JWT)
│   ├── components/ui/        # Shared UI components
│   │   ├── Card.jsx
│   │   ├── MetricCard.jsx
│   │   ├── StatusBadge.jsx
│   │   ├── SectionHeader.jsx
│   │   ├── EmptyState.jsx
│   │   └── LoadingScreen.jsx
│   └── constants/
│       ├── Colors.js         # Design tokens theo role
│       └── index.js
├── app.json                  # Expo config
├── babel.config.js
└── package.json
```

---

## Tính năng theo Role

### 🌾 Farm Owner
- **Dashboard**: Telemetry realtime, danh sách nhà yến, cảnh báo gần đây
- **Nhà yến**: Danh sách farms + zones, trạng thái
- **Môi trường**: Nhiệt độ, độ ẩm, CO₂, ánh sáng — realtime WebSocket/polling + lịch sử 12h
- **Chim yến**: Camera status, đếm entry/exit, AI events (phát hiện động vật)
- **Cảnh báo**: Lọc theo status/severity, acknowledge, resolve
- **Phân tích**: KPI (vào/ra/net), xu hướng 7/30 ngày, trung bình môi trường

### 🔧 Technician
- **Dashboard**: Tổng thiết bị online/offline, thiết bị cần chú ý
- **Thiết bị**: Danh sách + filter online/offline, loại thiết bị
- **Môi trường**: Giám sát (read-only)
- **Chẩn đoán**: Chạy kiểm tra kết nối, MQTT, telemetry, firmware, uptime
- **Cảnh báo**: Xem và xử lý

### ⚙️ Admin
- **Dashboard**: Tổng hợp toàn hệ thống (farms, users, devices, alerts)
- **Người dùng**: Danh sách, toggle active/inactive
- **Nhà yến**: Toàn bộ farms
- **Thiết bị**: Toàn bộ devices
- **Hệ thống**: Trạng thái microservices, monitoring stack info

---

## Kết nối với Backend thật

1. Khởi động Backend Docker (`docker-compose.integrated.yml` cổng `8000` hoặc `docker-compose.standalone.yml` cổng `18000`).

2. Mở app trên Expo và nhấn nút **`Live API / Mock Demo`** ngay ở màn hình Đăng nhập (hoặc trong **Cài đặt tài khoản**) để nhập đúng `API Gateway Base URL` và tắt chế độ Mock.

3. Khởi động Expo: `npm start` (hoặc `npm run web` để xem nhanh trên trình duyệt).

---

## Build APK/IPA

```bash
# Cài Expo EAS CLI
npm install -g eas-cli

# Build Android APK
eas build --platform android --profile preview

# Build iOS IPA (cần Apple Developer Account)
eas build --platform ios --profile preview
```
