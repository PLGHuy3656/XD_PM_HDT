# SwiftletCare

**Intelligent Swiftlet Farm Management System**

SwiftletCare is an academic object-oriented software engineering project providing automated environmental monitoring, IoT-assisted farm control, AI-assisted computer vision monitoring, event-driven alerting, operational analytics, and technician field workflows for swiftlet farming.

> **System vs. Web Branding:** **SwiftletCare** is the name of the overall platform, backend microservices, IoT firmware, and AI pipeline. Within the React Web application (`frontend/`, package `swiftletcare-web`), user-facing interface elements use the **NestMate** brand identity.

---

## Project Overview

Swiftlet farming requires stable microclimate conditions (temperature, relative humidity, and attraction audio) along with timely detection of equipment faults and predator threats. Manual farm inspection is labor-intensive and prone to delayed responses when environmental parameters drift or hardware fails.

SwiftletCare addresses these challenges through a modular, microservice-based architecture designed for three primary user groups:

- **Farm Owner** — Registers swiftlet farms, monitors zone-level microclimate telemetry, controls environmental actuators, reviews bird-count and predator alerts, and inspects analytics trends.
- **Technician** — Executes guided device installation and registration on assigned farms, configures zones, runs diagnostics, handles technical alerts, and processes work requests.
- **Administrator** — Manages user accounts and roles, reviews and approves or rejects farm registrations, assigns technicians to approved farms, and oversees system-wide operations.

This repository is submitted as an **academic software engineering deliverable** for the Object-Oriented Software Engineering course. It demonstrates end-to-end architectural integration, automated regression testing, and containerized deployment within the approved academic scope rather than a production-readiness certification.

---

## Key Features

### Farm Owner and Administrator
- JWT-based authentication with Role-Based Access Control (`ADMIN`, `FARM_OWNER`, `TECHNICIAN`).
- Farm registration and administrative approval workflow (`PENDING` → `APPROVED` / `REJECTED`), with automatic `farm_code` (`FARM-XXXXXX`) and `zone_code` (`Z-XXXXXX`) generation.
- Zone management, zone-isolated telemetry display, and honest offline device status reporting.
- User management and technician-to-farm assignment scoped to approved farms.

### Technician
- Assigned-farm access scoping and technician operational workspace.
- Five-stage device installation, provisioning acknowledgment, and hardware registration workflow (`node_id` binding and zone assignment).
- Device diagnostics, technical alerts, and work-request management.

### IoT Monitoring and Control
- ESP32 environmental controller firmware (`firmware/esp32/`) supporting DHT22 temperature/humidity sensing, analog attraction-audio level monitoring, and four relay outputs (misting, ventilation fan, heater, and alarm).
- Local autonomous threshold control and offline resilience on the ESP32 node.
- Runtime Wi-Fi configuration portal recovery (`WiFiManager`) and MQTT over TLS (port `8883`) with Root CA certificate verification and NTP time synchronization.
- MQTT telemetry, heartbeat, and command/ACK handling in `iot-service`, paired with an atomic presence watchdog and a Python ESP32 simulator (`firmware/esp32_simulator.py`) for local verification.

### AI Computer Vision
- Swiftlet detection, multi-object tracking, and line-crossing entry/exit counting powered by YOLO26 (`ultralytics`) and ByteTrack (`ai-pipeline/` and `services/ai-service/`).
- Predator/threat detection with RabbitMQ event publishing for downstream alerting.
- Camera session management, metadata resolution against `management-service`, PostgreSQL persistence (`ai_db`), and demo-video count export to the analytics pipeline.

### Notification
- Event-driven alert center consuming domain and predator events from RabbitMQ (`swiftlet.domain.events`).
- Tenant-scoped recipient resolution for predator, threshold, and device-offline alerts.
- Firebase Cloud Messaging (FCM) backend delivery module, Web Push support, and optional SMTP email delivery channel.

### Analytics and Reporting
- Automated data ingestion via Apache NiFi HTTP ETL flows into an isolated analytics database (`analytics_db`).
- Farm-level and zone-level environmental and bird-count rollups with farm-zone ownership enforcement.
- Farm statistics API and PDF report generation (`reportlab`).

---

## System Architecture

SwiftletCare uses a microservice architecture separating synchronous API traffic from asynchronous event and data-engineering pipelines:

```text
                       +-----------------------------+
                       |   Web Frontend (React/Nginx)|
                       |      (NestMate Web UI)      |
                       +--------------+--------------+
                                      | HTTP / WebSocket (/api/*)
                                      v
                       +--------------+--------------+
                       |    API Gateway (FastAPI)    |
                       |   JWT Auth, RBAC, Proxy     |
                       +---+----+----+----+----+-----+
                           |    |    |    |    |
          +----------------+    |    |    |    +-----------------+
          v                     v    |    v                      v
 +-----------------+  +---------+--+ | +--+---------------+  +---+---------------+
 |   Management    |  |    IoT     | | |   Notification   |  |     Analytics     |
 |    Service      |  |  Service   | | |     Service      |  |      Service      |
 | (management_db) |  |  (iot_db)  | | |(notification_db) |  |  (analytics_db)   |
 +--------+--------+  +---+----+---+ | +----+--------+----+  +---------+---------+
          |               |    ^     v      ^        |                 ^
          |               |    |  +--+------+--+     |                 |
          |               |    |  | AI Service |     | (Optional)      | HTTP ETL
          |               |    |  |  (ai_db)   |     v                 |
          |               |    |  +-----+------+  Firebase FCM /  +----+--------+
          |               |    |        |         SMTP Email      | Apache NiFi |
          |               v    |        |                         +-------------+
          |         +-----+----+--+     |
          |         | MQTT Broker |     |
          |         | (Mosquitto  |     |
          |         | / Cloud TLS)|     |
          |         +------+------+     |
          |                ^            |
          |                |            v
          |         +------+------+  +--+--------------------+
          +-------->|   ESP32 /   |  | RabbitMQ (AMQP)       |
                    |  Simulator  |  | swiftlet.domain.events|
                    +-------------+  +-----------------------+

Shared Infrastructure:
- PostgreSQL 16 (5 isolated service databases with least-privilege roles)
- Redis 7.2 (Gateway/service state and caching)
- Prometheus & Grafana (Operational metrics scraping and dashboards)
```

### Communication Patterns
- **Synchronous (HTTP/REST & WebSocket):** The Web Frontend communicates exclusively through the API Gateway, which validates JWTs, enforces RBAC, injects internal service tokens, and routes requests to the five backend services.
- **Asynchronous (MQTT):** ESP32 nodes and the Python simulator publish telemetry/heartbeats and receive actuator commands over MQTT (local Mosquitto on port `1883` for local stacks, or external Cloud MQTT over TLS on port `8883`).
- **Asynchronous (RabbitMQ):** Services publish and consume domain events (e.g., predator detections, environmental threshold alerts, device offline events) via the `swiftlet.domain.events` topic exchange.
- **Data Engineering (Apache NiFi):** Scheduled NiFi flows extract operational data and push normalized records to the Analytics Service HTTP ingest API, preserving database isolation.
- **Observability (Prometheus & Grafana):** Backend services and the API Gateway expose `/metrics` endpoints scraped by Prometheus and visualized in Grafana dashboards.

---

## Technology Stack

| Layer | Technologies & Verified Versions |
|---|---|
| **Frontend** | React (`^19.2.8`), React Router (`^7.18.4`), Vite (`^8.3.0`), Firebase Web SDK (`^13.4.0`), Node.js 20 (`node:20-alpine` build), Nginx (`nginx:alpine`) |
| **Backend** | Python 3.11 (`python:3.11-slim`), FastAPI (`>=0.110.0`), Uvicorn, Pydantic v2, `psycopg` v3 (`psycopg[binary]`), `PyJWT`, `pwdlib[argon2]`, `httpx`, `reportlab` (`>=4.1.0`), `firebase-admin`, `pywebpush` |
| **AI / Computer Vision** | Ultralytics YOLO26 (`ultralytics>=8.4.174,<8.5`), ByteTrack (`lap>=0.5.12`), OpenCV (`opencv-python-headless>=4.9.0.80`), NumPy, SciPy, PyYAML |
| **IoT & Firmware** | ESP32 (Arduino / FreeRTOS), DHT22, `WiFiManager`, `PubSubClient`, `ArduinoJson`, MQTT over TLS (port `8883`, Root CA verification, NTP time synchronization), `paho-mqtt`, Python ESP32 simulator |
| **Database & Cache** | PostgreSQL 16 (`postgres:16-alpine`, 5 isolated databases), Redis 7.2 (`redis:7.2-alpine`) |
| **Messaging** | RabbitMQ 3.13 (`rabbitmq:3.13-management`), Eclipse Mosquitto 2 (`eclipse-mosquitto:2` / `2.0`), `aio-pika`, `pika` |
| **Data Engineering** | Apache NiFi 1.25.0 (`apache/nifi:1.25.0`) |
| **Monitoring** | Prometheus v2.51.0 (`prom/prometheus:v2.51.0`), Grafana 10.4.0 (`grafana/grafana:10.4.0`), `prometheus-fastapi-instrumentator` (`>=7.0.0,<8.0.0`) |
| **Deployment** | Docker, Docker Compose v2 |

---

## Repository Structure

```text
XD_PM_HDT/
├── frontend/                        # React + Vite Web application (NestMate UI)
├── gateway/                         # FastAPI API Gateway (Auth, RBAC, reverse proxy)
├── services/
│   ├── management-service/          # Users, roles, farms, zones, devices, technicians
│   ├── iot-service/                 # MQTT telemetry/command bridge, presence watchdog
│   ├── ai-service/                  # Camera sessions, YOLO26 + ByteTrack API, AI persistence
│   ├── notification-service/        # Alert center, RabbitMQ consumer, FCM/SMTP delivery
│   └── analytics-service/           # HTTP ETL ingest, farm/zone rollups, PDF reports
├── ai-pipeline/                     # Standalone YOLO26 + ByteTrack vision library & scripts
├── firmware/                        # ESP32 Arduino firmware (esp32/) and Python simulator
├── infrastructure/                  # PostgreSQL init SQL, Mosquitto, NiFi, RabbitMQ, monitoring configs
├── observability/                   # Standalone Prometheus & Grafana compose and dashboards
├── docs/                            # Supporting architecture, messaging, and UML repository docs
├── tests/                           # Cross-service topology tests
├── mobile/                          # Existing Expo / React Native source (outside verified scope)
├── docker-compose.standalone.yml    # Minimal local deployment (Web + Gateway + Management + DB + Redis)
├── docker-compose.int05.yml         # Full integrated local stack (15 containers)
├── docker-compose.int05.fcm.yml     # Optional Firebase FCM credentials overlay
├── .env.standalone.example          # Environment template for standalone deployment
├── .env.int05.example               # Environment template for full integrated deployment
└── README.standalone.md             # Detailed standalone deployment guide
```

> **Mobile Source Scope Note:** The `mobile/` directory contains existing Expo / React Native source code retained in the repository for reference, but it is **outside the final verified operational scope** of this release.

---

## Getting Started

### Prerequisites
- **Git**
- **Docker** and **Docker Compose v2** (`docker compose version`)
- Optional for host-side development or unit tests: **Node.js 20+** and **Python 3.11+**

### 1. Clone the Repository

```bash
git clone https://github.com/PLGHuy3656/XD_PM_HDT.git
cd XD_PM_HDT
```

### 2. Option A — Minimal Supported Local Deployment (Standalone Management Stack)

Use this option to run the Web Frontend, API Gateway, Management Service, PostgreSQL, and Redis without starting IoT, AI, Notification, Analytics, NiFi, or Monitoring containers. See [README.standalone.md](README.standalone.md) for detailed instructions and test-account seeding.

```bash
cp .env.standalone.example .env.standalone
# Edit .env.standalone and set secure random values for passwords, JWT_SECRET, and INTERNAL_SERVICE_TOKEN

docker compose -f docker-compose.standalone.yml --env-file .env.standalone up -d --build
docker compose -f docker-compose.standalone.yml --env-file .env.standalone ps
```

**Default Access URLs (Standalone):**
- Web Frontend: `http://localhost:13000`
- API Gateway: `http://localhost:18000`
- Management Service: `http://localhost:18001`

**Health Verification:**
```bash
curl -s http://localhost:13000/health
curl -s http://localhost:18000/health
curl -s http://localhost:18001/health
```

**Safe Shutdown (preserves database volumes):**
```bash
docker compose -f docker-compose.standalone.yml --env-file .env.standalone down
```

### 3. Option B — Full Integrated Local Stack

Use `docker-compose.int05.yml` to run the full 15-container local stack (PostgreSQL with 5 isolated databases, Redis, RabbitMQ, Mosquitto, all 5 backend services, API Gateway, Web Frontend, ESP32 simulator, Apache NiFi, Prometheus, and Grafana).

```bash
cp .env.int05.example .env.int05
```

Edit `.env.int05` before startup:
- Replace all placeholder database, Redis, RabbitMQ, NiFi (minimum 12 characters), Grafana, `JWT_SECRET`, and `INTERNAL_SERVICE_TOKEN` values with strong local-only secrets.
- Set `INT05_AUDIO_DIR` to a local directory outside the repository containing attraction audio assets (or an empty local folder if audio playback is not needed). Never commit `.env.int05` or real credentials to Git.

Start the stack:
```bash
docker compose --env-file .env.int05 -f docker-compose.int05.yml up -d --build
docker compose --env-file .env.int05 -f docker-compose.int05.yml ps
```

**Default Local Access URLs (bound to `127.0.0.1`):**

| Component | Local URL |
|---|---|
| Web Frontend (NestMate UI) | `http://localhost:59080` |
| API Gateway | `http://localhost:59000` |
| Management Service | `http://localhost:59001` |
| IoT Service | `http://localhost:59002` |
| AI Service | `http://localhost:59003` |
| Notification Service | `http://localhost:59004` |
| Analytics Service | `http://localhost:59005` |
| RabbitMQ Management UI | `http://localhost:59672` |
| Apache NiFi UI | `https://localhost:59443/nifi` |
| Prometheus | `http://localhost:59090` |
| Grafana | `http://localhost:59300` |

**Health Verification:**
```bash
curl -s http://localhost:59000/health
curl -s http://localhost:59001/health
curl -s http://localhost:59002/health
curl -s http://localhost:59003/health
curl -s http://localhost:59004/health
curl -s http://localhost:59005/health
```

**Safe Shutdown (preserves PostgreSQL, Redis, RabbitMQ, NiFi, and monitoring volumes):**
```bash
docker compose --env-file .env.int05 -f docker-compose.int05.yml down
```

> **Data Safety Warning:** Do not append `-v` when stopping the stack unless you explicitly intend to destroy persisted PostgreSQL databases and demonstration data.

### 4. Optional External Integrations

- **Firebase Cloud Messaging (FCM):** Live push delivery requires an external Firebase project, `VITE_FIREBASE_*` build arguments in `.env.int05`, and a Firebase Service Account JSON stored outside the repository and mounted via `docker-compose.int05.fcm.yml` (`FIREBASE_PROJECT_ID` and `FIREBASE_SERVICE_ACCOUNT_HOST_PATH`).
- **External Cloud MQTT over TLS (Port `8883`):** The repository includes ESP32 TLS firmware (`firmware/esp32/`) with Root CA verification and NTP time synchronization, while local Compose stacks default to the local Mosquitto broker. Connecting `iot-service` to an external Cloud MQTT broker requires supplying broker credentials, ACL configuration, and a private local Compose overlay outside version control (no private Cloud MQTT overlay is tracked in this repository).

---

## Testing and Technical Acceptance

Technical acceptance was completed against the integrated baseline prior to this documentation release.

### Deduplicated Automated Regression Summary

| Component | Passed | Failed | Skipped | Deselected |
|---|---:|---:|---:|---:|
| API Gateway (targeted security) | 12 | 0 | 0 | 0 |
| Management Service | 166 | 0 | 15 | 0 |
| IoT Service | 259 | 0 | 15 | 0 |
| AI Service | 138 | 0 | 10 | 2 |
| Notification Service | 77 | 0 | 6 | 0 |
| Analytics Service | 141 | 0 | 0 | 0 |
| Frontend Web | 7 | 0 | 0 | 0 |
| **Total (Deduplicated)** | **800** | **0** | **46** | **2** |

> An additional 9 targeted Analytics verification tests were executed as repeated verification and are intentionally excluded from the 800-pass deduplicated total.

### Verified Runtime Evidence
- **Container Stack:** 15 containers running with 13 configured health checks healthy.
- **Database Isolation:** 5 isolated PostgreSQL service databases (`management_db`, `iot_db`, `ai_db`, `notification_db`, `analytics_db`) verified with least-privilege database roles.
- **Data & AI Pipelines:** Live Analytics HTTP ETL pipeline verified, live AI PostgreSQL persistence verified, and Apache NiFi flow processing verified.
- **Observability & Frontend:** 8 Prometheus scrape targets `UP`; Frontend production build (`npm run build`) verified.
- **RabbitMQ Qualification:** Live event publishing and broker outage handling were independently verified; post-recovery publishing was reported during testing but was not fully independently verified.

### Verification Scope Qualification
This summary reflects the verified academic acceptance scope. It does **not** claim that every test in the repository was executed (46 skipped and 2 deselected tests remain), that every requirement or business flow was verified end-to-end, or that the system is defect-free or production-ready.

---

## Team and Responsibilities

| Member | GitHub | Primary Responsibilities |
|---|---|---|
| **TV1** | [VKhamNguyen](https://github.com/VKhamNguyen) | AI Service, AI Pipeline, Computer Vision |
| **TV2** | [LGH206](https://github.com/LGH206) | IoT Service, ESP32 and Firmware, MQTT and Device Integration |
| **TV3** | [HaoHoc](https://github.com/HaoHoc) | Notification Service, Analytics Service, Firebase FCM Backend, Apache NiFi, Monitoring and Observability |
| **TV4 (PM)** | [Foxber3656](https://github.com/Foxber3656) | Frontend Web, Management Service, Technician Workflows, API Gateway, Shared Infrastructure, System Integration and Release Management |

---

## Official Documentation

The authoritative academic documentation is published in the SwiftletCare Confluence space:

| Document | Official Confluence Link |
|---|---|
| Documentation Home | [SwiftletCare Space Home](https://phamlehuy3656.atlassian.net/wiki/spaces/SWC/pages/11468802) |
| Software Requirements Specification (Authoritative SRS) | [SRS (Page 17072192)](https://phamlehuy3656.atlassian.net/wiki/spaces/SWC/pages/17072192) |
| System Architecture | [Architecture (Page 17105415)](https://phamlehuy3656.atlassian.net/wiki/spaces/SWC/pages/17105415) |
| Data Pipeline and Monitoring | [Data Pipeline and Monitoring (Page 19202050)](https://phamlehuy3656.atlassian.net/wiki/spaces/SWC/pages/19202050) |
| Software and Database Design | [Software and Database Design (Page 11829290)](https://phamlehuy3656.atlassian.net/wiki/spaces/SWC/pages/11829290) |
| UML Diagrams (Appendix B: 66-page editable collection) | [UML (Page 17072348)](https://phamlehuy3656.atlassian.net/wiki/spaces/SWC/pages/17072348) |
| Requirements Traceability Matrix | [Requirements Traceability (Page 17137862)](https://phamlehuy3656.atlassian.net/wiki/spaces/SWC/pages/17137862) |
| Testing and Technical Acceptance | [Testing and Acceptance (Page 17105162)](https://phamlehuy3656.atlassian.net/wiki/spaces/SWC/pages/17105162) |
| API and Event Contracts | [API and Event Contracts (Page 21200956)](https://phamlehuy3656.atlassian.net/wiki/spaces/SWC/pages/21200956) |
| Security and Clean Main Acceptance | [Security and Clean Main Acceptance (Page 21233698)](https://phamlehuy3656.atlassian.net/wiki/spaces/SWC/pages/21233698) |

> **Documentation Notes:** Page `17072192` is the sole authoritative SRS (page `294917` is retained only as a historical reference). Appendix B of the UML documentation attaches the 66-page editable UML collection within the approved academic publication scope. Additional repository-local guides include [README.standalone.md](README.standalone.md), [firmware/esp32/README.md](firmware/esp32/README.md), and [ai-pipeline/README.md](ai-pipeline/README.md).

---

## Known Limitations

- **OOP-104 (Deferred FCM Background & Mobile Push Verification):** Backend FCM delivery (`services/notification-service/`) and Web Push integration are implemented, while background push behavior and native Mobile push verification remain deferred.
- **OOP-116 (Deferred Physical Camera RTSP/Webcam Validation):** AI computer vision integration is verified using demo and fixture video sessions; end-to-end validation with physical RTSP/webcam hardware streams remains deferred.
- **OOP-153 (Deferred Standalone ESP32 5V/4G Field Verification):** Cloud MQTT over TLS (port `8883`), Root CA verification, NTP synchronization, and runtime portal recovery are implemented in firmware and verified via static, simulator, and ACL tests; standalone physical ESP32 field verification across independent 5V/4G networks remains deferred.
- **OOP-143 (Security Limitation — FCM Token Ownership Reassignment):** Registering an already-associated FCM device token under a different user account is not yet blocked at the `user_devices` ownership check. This is an open security limitation that **must be remediated before any real-user deployment**; demonstration precautions do not constitute a security fix.
- **Mobile Operational Scope:** Existing React Native / Expo source in `mobile/` is outside the verified operational release scope.
- **External Cloud MQTT Overlay:** No private Cloud MQTT Docker Compose overlay is tracked in this repository; external Cloud MQTT deployment requires local environment and broker configuration.
- **Verification Qualifications:** 46 automated tests were skipped and 2 were deselected; RabbitMQ post-recovery publishing was reported but not fully independently verified; routine Apache NiFi operational bulletins during idle/startup cycles remain an accepted operational qualification within the local academic stack.

---

## License

No open-source license file (`LICENSE`) is currently included in this repository. This codebase is published as an academic software engineering project deliverable.
