-- =============================================================================
-- Migration 001: Initial IoT Service Durable Persistence Schema (INT04)
-- Database: iot_db
-- Tables:   schema_migrations, iot_device_presence,
--           iot_telemetry_readings, iot_device_commands
-- Note:     No cross-database FKs and no independent Farm/Device master table.
--           Management Service remains the sole authority for Farm/Device registry.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(64) PRIMARY KEY,
    description TEXT NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1. Durable Device Presence (1 row per device_id, UPSERT on heartbeat/status)
CREATE TABLE IF NOT EXISTS iot_device_presence (
    device_id VARCHAR(100) PRIMARY KEY,
    status VARCHAR(16) NOT NULL CHECK (status IN ('ONLINE', 'OFFLINE', 'STALE')),
    last_seen TIMESTAMPTZ,
    last_heartbeat_at TIMESTAMPTZ,
    last_status_at TIMESTAMPTZ,
    uptime_seconds BIGINT CHECK (uptime_seconds IS NULL OR uptime_seconds >= 0),
    ip_address VARCHAR(64),
    free_heap INTEGER CHECK (free_heap IS NULL OR free_heap >= 0),
    mock_mode BOOLEAN,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_iot_presence_status_last_seen
    ON iot_device_presence (status, last_seen DESC);

-- 2. Durable Telemetry Readings (append-only, idempotent on device_id + received_at)
CREATE TABLE IF NOT EXISTS iot_telemetry_readings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id VARCHAR(100) NOT NULL,
    farm_id VARCHAR(100),
    temperature DOUBLE PRECISION NOT NULL CHECK (temperature >= -40.0 AND temperature <= 85.0),
    humidity DOUBLE PRECISION NOT NULL CHECK (humidity >= 0.0 AND humidity <= 100.0),
    co2 DOUBLE PRECISION CHECK (co2 IS NULL OR co2 >= 0.0),
    lux DOUBLE PRECISION CHECK (lux IS NULL OR lux >= 0.0),
    audio_rms DOUBLE PRECISION CHECK (audio_rms IS NULL OR audio_rms >= 0.0),
    audio_healthy BOOLEAN,
    actuator_misting BOOLEAN NOT NULL,
    actuator_fan BOOLEAN NOT NULL,
    actuator_heater BOOLEAN NOT NULL,
    actuator_alarm BOOLEAN NOT NULL,
    control_mode VARCHAR(16) NOT NULL CHECK (control_mode IN ('AUTO', 'MANUAL')),
    network_rssi INTEGER CHECK (network_rssi IS NULL OR (network_rssi >= -120 AND network_rssi <= 0)),
    free_heap INTEGER CHECK (free_heap IS NULL OR free_heap >= 0),
    provenance JSONB,
    received_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_iot_telemetry_device_received UNIQUE (device_id, received_at)
);

CREATE INDEX IF NOT EXISTS idx_iot_telemetry_device_received_desc
    ON iot_telemetry_readings (device_id, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_iot_telemetry_farm_received_desc
    ON iot_telemetry_readings (farm_id, received_at DESC)
    WHERE farm_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_iot_telemetry_received_desc
    ON iot_telemetry_readings (received_at DESC);

-- 3. Durable Command Tracking (atomic state machine transitions)
CREATE TABLE IF NOT EXISTS iot_device_commands (
    command_id UUID PRIMARY KEY,
    device_id VARCHAR(100) NOT NULL,
    action VARCHAR(32) NOT NULL CHECK (action IN ('SET_RELAY', 'UPDATE_THRESHOLDS')),
    payload JSONB NOT NULL,
    status VARCHAR(16) NOT NULL CHECK (
        status IN ('PENDING', 'PUBLISHED', 'SUCCESS', 'FAILED', 'ERROR', 'TIMEOUT')
    ),
    created_at TIMESTAMPTZ NOT NULL,
    published_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    acknowledged_at TIMESTAMPTZ,
    ack_status VARCHAR(16) CHECK (ack_status IS NULL OR ack_status IN ('SUCCESS', 'FAILED', 'ERROR')),
    ack_message TEXT,
    ack_mode VARCHAR(16) CHECK (ack_mode IS NULL OR ack_mode IN ('AUTO', 'MANUAL')),
    late_ack_status VARCHAR(16) CHECK (late_ack_status IS NULL OR late_ack_status IN ('SUCCESS', 'FAILED', 'ERROR')),
    late_ack_at TIMESTAMPTZ,
    late_ack_message TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_iot_commands_device_created_desc
    ON iot_device_commands (device_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_iot_commands_active_expires
    ON iot_device_commands (expires_at)
    WHERE status IN ('PENDING', 'PUBLISHED');

INSERT INTO schema_migrations (version, description)
VALUES (
    '001_initial_iot_persistence',
    'Initial INT04 IoT durable persistence tables (iot_device_presence, iot_telemetry_readings, iot_device_commands)'
)
ON CONFLICT (version) DO NOTHING;
