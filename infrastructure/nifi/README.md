# SwiftletCare INT04-B — Apache NiFi Data Integration / ETL

## Architecture (SRS CON-07 / SW-08)

Apache NiFi serves as the dedicated data integration & ETL layer feeding `analytics-service` (`analytics_db`) without cross-database access and strictly separated from RabbitMQ realtime alerting:

1. **Flow 1 — Dimensions Sync (`60s`):**
   `GET management-service:8001/internal/v1/analytics/dimensions` -> `POST analytics-service:8005/internal/v1/analytics/ingest/dimensions`
2. **Flow 2 — IoT Telemetry ETL (`15s`):**
   `GET iot-service:8002/api/iot/analytics/telemetry-snapshot` -> `POST analytics-service:8005/internal/v1/analytics/ingest/telemetry`
3. **Flow 3 — Operational Alerts ETL (`30s`):**
   `GET notification-service:8004/internal/v1/analytics/alerts-snapshot` -> `POST analytics-service:8005/internal/v1/analytics/ingest/alerts`
4. **Flow 4 — AI Line-Crossing Bird Counts ETL (`15s`):**
   `GET ai-service:8003/api/v1/ai/cameras/analytics/counts-snapshot` -> `POST analytics-service:8005/internal/v1/analytics/ingest/counts`

All connections enforce backpressure (`1000` FlowFiles / `100 MB`, `1 hour` expiration), and `Failure` / `No Retry` relationships route to `Log_ETL_Failure_DLQ`. Idempotency is enforced atomically in `analytics_db` via `stg_event_dedup_ledger` and `stg_count_updates`.

## Provisioning

Run `provision_int04_flows.py` inside the `swiftletcare-int04` network with `NIFI_USERNAME`, `NIFI_PASSWORD`, and `INTERNAL_SERVICE_TOKEN` from `.env.int04`. Never commit credentials or tokens.
