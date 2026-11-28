# SwiftletCare

**SwiftletCare: An Automated Environmental Control and Multi-Modal Health Monitoring System for Swiftlet Farming**

**SwiftletCare: Hệ thống tự động hóa điều khiển môi trường và giám sát sức khỏe nhà yến đa phương thức**

## Overview

SwiftletCare là hệ thống hỗ trợ giám sát và tự động hóa vận hành nhà yến thông qua IoT, Computer Vision, AI và các dịch vụ phần mềm.

Hệ thống hướng đến việc giải quyết các vấn đề chính trong quá trình vận hành nhà yến:

- Giám sát nhiệt độ, độ ẩm và các thông số môi trường.
- Điều khiển thiết bị môi trường ở chế độ tự động và thủ công.
- Theo dõi trạng thái và tình trạng hoạt động của thiết bị IoT.
- Đếm số lượng chim yến ra/vào bằng Computer Vision.
- Phát hiện các mối đe dọa như động vật săn mồi.
- Phân tích tín hiệu âm thanh và các bất thường.
- Cảnh báo và gửi thông báo đến người dùng.
- Lưu trữ dữ liệu lịch sử và hỗ trợ phân tích xu hướng.
- Hỗ trợ Technician cài đặt, cấu hình, chẩn đoán và xử lý các vấn đề kỹ thuật của hệ thống.

## System Actors

Hệ thống xác định ba nhóm người dùng chính:

| Actor | Responsibility |
|---|---|
| Farm Owner | Theo dõi và quản lý hoạt động nhà yến, môi trường, thiết bị, cảnh báo và dữ liệu giám sát |
| Technician | Cài đặt, cấu hình, kiểm tra, chẩn đoán và hỗ trợ vận hành thiết bị tại các nhà yến được phân công |
| Administrator | Quản lý người dùng, nhà yến, thiết bị, phân công Technician và cấu hình hệ thống |

## Main Modules

SwiftletCare được tổ chức thành các nhóm chức năng chính:

- **Frontend / Mobile** — Web dashboard và ứng dụng phục vụ Farm Owner, Technician và Administrator.
- **Backend** — API, business logic, authentication/authorization, realtime communication, data management và các service nghiệp vụ.
- **Technician Service** — Backend phục vụ nghiệp vụ Technician, bao gồm assigned farm access, device installation/configuration, diagnostics, technical alerts, work requests và tích hợp dữ liệu kỹ thuật từ IoT/AI.
- **IoT / Firmware** — Sensor acquisition, actuator control, device telemetry, local automatic control và offline operation.
- **AI Pipeline** — Swiftlet detection, object tracking, entry/exit counting, threat/anomaly detection và AI event processing.
- **Integration** — Kết nối Frontend, Backend, IoT và AI thông qua API, MQTT và các event/data contracts.
- **Documentation** — SRS, Use Case, UML, architecture, integration contracts và các tài liệu thiết kế.

## System Integration

Luồng tích hợp tổng quát của hệ thống:

```text
IoT / ESP32 ──────┐
                  │
                  ▼
             Backend Services
                  │
AI Pipeline ──────┤
                  │
                  ▼
          API / Realtime Layer
                  │
                  ▼
          Web / Mobile Frontend
```

Đối với nghiệp vụ Technician, Technician Service đóng vai trò xử lý business logic và tổng hợp dữ liệu kỹ thuật từ IoT và AI để phục vụ Device Management, Installation, Diagnostics, Technical Alerts và Work Requests.

## Repository Structure

```text
XD_PM_HDT/
├── ai-pipeline/            # AI / Computer Vision pipeline (Python, YOLO26 + ByteTrack)
│   ├── configs/
│   ├── docs/
│   ├── models/
│   └── src/
│
├── swiftletcare-backend/   # Backend services and MQTT telemetry worker (Python, FastAPI, PostgreSQL)
│   ├── app/
│   └── requirements.txt
│
├── firmware/               # ESP32 / IoT firmware (Arduino / FreeRTOS)
│   └── esp32/
│
├── frontend/               # React + Vite Web application (Farm Owner, Technician, Administrator)
│   ├── src/
│   ├── public/
│   └── package.json
│
├── docs/                   # Project documentation (SRS, UML, Conventions, Context)
│   ├── planning/
│   ├── requirements/
│   └── uml/
│
└── README.md
```

Các module chính của hệ thống đã được khởi tạo và đang được phát triển song song bởi các thành viên trong nhóm:

- `frontend/` — Web Frontend cho Farm Owner, Technician và Administrator.
- `swiftletcare-backend/` — Backend services (Python FastAPI), kết nối PostgreSQL và MQTT telemetry subscriber.
- `firmware/` — Firmware cho ESP32, sensor, actuator và giao tiếp IoT.
- `ai-pipeline/` — Computer Vision/AI processing, detection, tracking và event processing.
- `docs/` — Requirement, SRS, Use Case, UML, architecture và tài liệu kỹ thuật.

*(Ghi chú: Ứng dụng `mobile/` nằm trong định hướng mở rộng/kiến trúc mục tiêu của dự án).*

Cấu trúc chi tiết bên trong từng module được quản lý theo phạm vi kỹ thuật của thành viên phụ trách và tiếp tục được hoàn thiện trong quá trình Implementation & Integration.

## Deployment Modes

SwiftletCare hỗ trợ các chế độ triển khai Docker Compose:

- **Standalone Web** (`docker-compose.standalone.yml`, `.env.standalone.example`): Khởi chạy độc lập **Frontend + API Gateway + Management Service + PostgreSQL + Redis** để phát triển hoặc kiểm thử giao diện và nghiệp vụ quản lý nhà yến mà không cần các dịch vụ AI, IoT, Notification hay Analytics. Xem hướng dẫn chi tiết tại [README.standalone.md](README.standalone.md).
- **Full Integrated** (`docker-compose.integrated.yml`, `.env.example`): Khởi chạy toàn bộ hệ thống SwiftletCare (bao gồm Management, IoT, AI, Notification, Analytics, API Gateway, Frontend, RabbitMQ, Mosquitto, PostgreSQL, Redis và Observability stack).
- **INT05 Isolated Full Stack** (`docker-compose.int05.yml`, `.env.int05.example`): Khởi chạy độc lập toàn bộ 15 container của đợt tích hợp **INT05 — AI Detection V2 (`YOLO26n`), Camera 15s Demo (`SAMPLE_15S`), 2-Speaker Local Audio Demo (`LocalSpeakerController`) & Remote ESP32 MQTT Auth/TLS**, kế thừa đầy đủ Analytics Service, Apache NiFi (4 luồng ETL), Prometheus (8 targets + 4 alert rules) và Grafana (3 dashboards) từ INT04 trên dải cổng `5xxxx` độc lập.

### Hướng dẫn khởi chạy nhanh Stack INT05 trên máy mới (Clean Clone)

1. **Tạo file biến môi trường `.env.int05` từ file mẫu (tuyệt đối không commit `.env.int05` lên Git):**
   ```powershell
   Copy-Item .env.int05.example .env.int05
   ```
   Cập nhật các biến mật khẩu/khóa bí mật cục bộ trong `.env.int05`:
   - `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `RABBITMQ_PASSWORD`, `NIFI_PASSWORD` (tối thiểu 12 ký tự), `GRAFANA_ADMIN_PASSWORD`
   - `JWT_SECRET` (tối thiểu 32 ký tự)
   - `INTERNAL_SERVICE_TOKEN` (tối thiểu 43 ký tự)

2. **Build và khởi chạy toàn bộ 15 container (kèm `esp32-simulator`):**
   ```powershell
   docker compose -p swiftletcare-int05 -f docker-compose.int05.yml --env-file .env.int05 --profile simulator up -d --build
   ```
   *Lưu ý khả năng tái lập tự động:* Khi container `swiftletcare-int05-postgres` khởi tạo lần đầu trên volume mới, script `infrastructure/postgres/int05_databases.sh` sẽ tự động tạo đủ 3 cơ sở dữ liệu (`swiftletcare_int05`, `notification_db`, `analytics_db`), chạy đầy đủ schema + migrations (`001..004`) và nạp dữ liệu seed demo chuẩn (tài khoản, nhà yến, vùng nuôi, node cảm biến `SWC-INT01-NODE-01`, `SWC-DEMO-NODE-001/002` và camera `CAM-01`, `CAM-02`).

3. **Khởi tạo tự động 4 luồng ETL trên Apache NiFi (`Flow 1..4`):**
   Sau khi `swiftletcare-int05-nifi` đạt trạng thái `healthy` (~60 giây), chạy script nạp Process Group `SwiftletCare INT04 ETL`:
   ```powershell
   docker cp infrastructure/nifi/provision_int04_flows.py swiftletcare-int05-gateway:/tmp/provision_int04_flows.py
   docker exec -e NIFI_API_URL=https://nifi:8443/nifi-api -e NIFI_USERNAME=swiftlet_nifi -e NIFI_PASSWORD=<NIFI_PASSWORD_TRONG_ENV> -e INTERNAL_SERVICE_TOKEN=<INTERNAL_TOKEN_TRONG_ENV> swiftletcare-int05-gateway python /tmp/provision_int04_flows.py
   ```

4. **Các cổng truy cập cục bộ (`127.0.0.1` — dải cổng `5xxxx` tránh dải cổng khóa của Windows Hyper-V):**
   - **Web Frontend (React + Nginx):** `http://127.0.0.1:54000`
   - **Grafana Monitoring (3 Dashboards):** `http://127.0.0.1:54001`
   - **API Gateway (`/health`, `/docs`):** `http://127.0.0.1:58000`
   - **Management Service:** `http://127.0.0.1:58001`
   - **Apache NiFi UI (HTTPS):** `https://127.0.0.1:58443/nifi`
   - **Prometheus UI (`8/8` targets `UP`):** `http://127.0.0.1:59090`
   - **PostgreSQL 16 / Redis 7.2:** `127.0.0.1:55432` / `127.0.0.1:56379`

5. **Tài khoản kiểm thử (Demo Seed Accounts):**
   - Quản trị viên (`ADMIN`): `admin.demo@nestmate.dev`
   - Chủ nhà yến A (`FARM_OWNER`): `owner.a.demo@nestmate.dev`
   - Chủ nhà yến B (`FARM_OWNER`): `owner.b.demo@nestmate.dev`
   - Kỹ thuật viên A (`TECHNICIAN`): `tech.a.demo@nestmate.dev`
   *(Mật khẩu kiểm thử được cấp qua biến môi trường `SWC_TEST_PASSWORD` hoặc sổ tay cấu hình nội bộ của nhóm; không lưu mật khẩu dạng rõ trong mã nguồn/báo cáo).*

6. **Trạng thái phần cứng & Mô phỏng trong INT05:**
   - **AI Detection V2 & Camera 15s (`SAMPLE_15S`):** Chạy suy luận thật bằng `YOLO26n` V2 (`ai-pipeline/models/best.pt`, có bản sao lưu rollback V1 `best_v1_backup.pt`) trên video hồng ngoại nhà yến thực tế `ai-pipeline/data/samples/15s.mp4`. Sự kiện demo chỉ hiển thị banner cảnh báo trên UI và không gửi FCM thật (`AI_DEMO_PUBLISH_EXTERNAL_ALERTS=false`) cũng như không ghi vào thống kê sản xuất (`AI_ANALYTICS_INCLUDE_DEMO_COUNTS=false`).
   - **Hệ thống Âm thanh 2 Loa (`LOCAL_DEMO`):** Mô phỏng phát âm thanh trực tiếp trên trình duyệt cho 2 kênh **Loa gọi đàn (Loa ngoài)** và **Loa ru trong nhà (Loa trong)** qua `LocalSpeakerController` (không sinh gói tin MQTT/ACK giả).
   - **Kết nối ESP32 từ xa (`INT05-D`):** `iot-service` đã hỗ trợ đầy đủ `MQTT_USERNAME`, `MQTT_PASSWORD`, `MQTT_TLS_ENABLED`, `MQTT_TLS_CA_CERTS`. Việc kiểm thử với mạch ESP32 vật lý thật được giữ ở trạng thái **`PENDING HARDWARE VERIFICATION`** (chờ TV1 kết nối phần cứng).

## Documentation

Các tài liệu chính:

- [Software Requirements Specification](docs/requirements/SRS.md)
- [Project Context](docs/PROJECT_CONTEXT.md)
- [Frontend Conventions](docs/FRONTEND_CONVENTIONS.md)
- [Overall Use Case Diagram](docs/uml/use-case/overall-use-case.puml)

Ngoài repository, project sử dụng Confluence để quản lý các tài liệu phân tích, kiến trúc và thiết kế trong quá trình phát triển.

## Development Team

| Member | Responsibility |
|---|---|
| TV1 – Phạm Lê Gia Huy | Team Leader, Frontend/Mobile, Technician Backend & Integration, Testing |
| TV2 | Backend Services & System Infrastructure |
| TV3 | Embedded IoT / Hardware / Firmware |
| TV4 | AI Pipeline |

### Responsibility Boundaries

**TV1 – Team Leader, Frontend/Mobile, Technician Backend & Integration**
- Phát triển Frontend Web/Mobile.
- Phát triển Technician Service và các API/business logic dành cho Technician.
- Tích hợp Technician Backend với IoT và AI.
- Thực hiện integration và End-to-End testing cho các luồng liên quan.
- Điều phối quá trình phát triển và tích hợp giữa các thành viên.

**TV2 – Backend Services & System Infrastructure**
- Phát triển các Backend Service còn lại của hệ thống.
- Authentication, authorization và data management.
- Realtime communication và các thành phần hạ tầng Backend.
- API Gateway, Redis, Firebase Messaging, Apache NiFi và các thành phần Backend liên quan.

**TV3 – Embedded IoT / Hardware / Firmware**
- ESP32, sensor và actuator.
- Firmware và device telemetry.
- Local automatic control.
- Device connectivity và offline operation.
- Phối hợp thống nhất MQTT/data contract với Backend.

**TV4 – AI Pipeline**
- Computer Vision và AI processing.
- Swiftlet detection và tracking bằng YOLO26 + ByteTrack.
- Entry/exit counting.
- Threat/anomaly detection.
- Cung cấp AI events và processing status cho Backend.

Việc tích hợp IoT và AI vào Backend được thực hiện phối hợp giữa TV1 với TV3 và TV4; ownership của firmware/hardware vẫn thuộc TV3 và AI model/pipeline vẫn thuộc TV4.

## Technology & Architecture

### Current Implementation (Đã triển khai trong Repository)

- **Frontend:** React, Vite, React Router, Plain CSS (giao diện cho 3 vai trò: Farm Owner, Technician, Administrator).
- **Backend:** Python, FastAPI (`swiftletcare-backend/`).
- **Database:** PostgreSQL (Supabase-compatible) kết nối qua `psycopg` v3 (`psycopg[binary]`).
- **IoT & Messaging:** ESP32 (Arduino / FreeRTOS dual-core), giao tiếp MQTT (`PubSubClient` trên ESP32 và `paho-mqtt` trên Backend/AI).
- **AI / Computer Vision:** Python, YOLO26 (`ultralytics`), ByteTrack, OpenCV (`ai-pipeline/`).
- **API Documentation (Cơ bản):** FastAPI built-in OpenAPI / Swagger (`/docs`) và tài liệu contract AI (`ai-pipeline/docs/ai-interface.md`).

### Planned / Target Course Architecture (Kiến trúc mục tiêu của học phần)

Các công nghệ và thành phần hạ tầng mục tiêu sẽ được tích hợp trong các giai đoạn tiếp theo:

- **Cache:** Redis Cache.
- **Notification:** Firebase Cloud Messaging (FCM).
- **Data Synchronization & Flow:** Apache NiFi.
- **Architecture Style:** Microservices.
- **API Management:** API Gateway.
- **Deployment:** Docker.
- **API Documentation (Hoàn chỉnh):** OpenAPI / Swagger đầy đủ cho toàn bộ các domain service.
- **Mobile & Audio AI:** React Native Mobile App và mô-đun phân tích âm thanh bất thường.

## Development Workflow

Project sử dụng:

- **Confluence** — Requirement analysis, architecture và project documentation.
- **Jira** — Planning, backlog, task assignment và progress tracking.
- **GitHub** — Source code, version control, branch management, Pull Request và collaboration.

Quy trình phát triển tổng quát:

```text
Requirements
    ↓
SRS
    ↓
Use Cases
    ↓
System Design & UML
    ↓
Architecture & Integration Contracts
    ↓
Product Backlog & Planning
    ↓
Implementation
    ↓
Testing
    ↓
Integration & Validation
```

Các module được phát triển theo branch và được tích hợp thông qua Pull Request sau khi hoàn thành các checkpoint chức năng và kiểm tra build.

## Current Status

Project hiện đang trong giai đoạn:

**Implementation → Integration → Testing**

Các tài liệu Requirement, SRS, Use Case và kiến trúc cơ bản đã được xây dựng và tiếp tục được cập nhật khi có thay đổi được nhóm thống nhất.

Frontend đã hoàn thiện giao diện cho cả 3 actor (`Farm Owner`, `Technician`, `Administrator`) và đang được tích hợp dần với Backend Python FastAPI + PostgreSQL. Các integration contract giữa Backend, IoT và AI tiếp tục được đồng bộ và hoàn thiện trong quá trình triển khai và kiểm thử End-to-End.
