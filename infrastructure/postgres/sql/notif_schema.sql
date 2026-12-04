CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(64) PRIMARY KEY,
    description TEXT NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL,
    user_id UUID NOT NULL,
    event_type VARCHAR(150) NOT NULL,
    title VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    category VARCHAR(20) NOT NULL DEFAULT 'info',
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    read_at TIMESTAMPTZ,
    UNIQUE (event_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_recent
    ON notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
    ON notifications (user_id, created_at DESC)
    WHERE read_at IS NULL;

CREATE TABLE IF NOT EXISTS notification_push_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    endpoint TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, endpoint)
);

CREATE TABLE IF NOT EXISTS notification_fcm_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL,
    token TEXT NOT NULL UNIQUE,
    platform VARCHAR(20) NOT NULL
        CHECK (platform IN ('android', 'ios', 'web')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_fcm_tokens_user
    ON notification_fcm_tokens (user_id);

CREATE TABLE IF NOT EXISTS notification_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    notification_id UUID NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
    channel VARCHAR(20) NOT NULL
        CHECK (channel IN ('email', 'web_push', 'fcm')),
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'processing', 'delivered', 'skipped', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    last_error TEXT,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    delivered_at TIMESTAMPTZ,
    UNIQUE (notification_id, channel)
);

CREATE INDEX IF NOT EXISTS idx_notification_deliveries_due
    ON notification_deliveries (next_attempt_at, created_at)
    WHERE status IN ('pending', 'failed');

INSERT INTO schema_migrations (version, description)
VALUES ('001_initial_notification_schema', 'Initial Notification Service isolated persistence schema')
ON CONFLICT (version) DO NOTHING;

-- 002 (INT05-R3): alert lifecycle (BR-10). One alert per alertable IoT/AI source event.
CREATE TABLE IF NOT EXISTS alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_event_id UUID NOT NULL UNIQUE,
    event_type VARCHAR(150) NOT NULL,
    source VARCHAR(20) NOT NULL CHECK (source IN ('IOT', 'AI', 'SYSTEM')),
    severity VARCHAR(20) NOT NULL CHECK (severity IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW')),
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED')),
    farm_id VARCHAR(64) NOT NULL,
    zone_id VARCHAR(64),
    device_id VARCHAR(100),
    camera_id VARCHAR(100),
    title VARCHAR(255) NOT NULL,
    message TEXT NOT NULL,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    acknowledged_at TIMESTAMPTZ,
    acknowledged_by VARCHAR(100),
    resolved_at TIMESTAMPTZ,
    resolved_by VARCHAR(100),
    resolution_note TEXT
);

CREATE INDEX IF NOT EXISTS idx_alerts_farm_created ON alerts (farm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_farm_status ON alerts (farm_id, status);

-- 003: align alert severity with the Analytics/Web 4-level scale (idempotent for DBs created with 002)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'alerts_severity_check'
               AND pg_get_constraintdef(oid) LIKE '%WARNING%') THEN
        ALTER TABLE alerts DROP CONSTRAINT alerts_severity_check;
        UPDATE alerts SET severity = CASE
            WHEN severity = 'CRITICAL' THEN 'CRITICAL'
            WHEN event_type IN ('iot.command.failed', 'iot.device.offline', 'device.offline',
                                'device.sensor.timeout', 'device.actuator.failed') THEN 'HIGH'
            WHEN severity = 'INFO' THEN 'LOW'
            ELSE 'MEDIUM' END;
        ALTER TABLE alerts ADD CONSTRAINT alerts_severity_check
            CHECK (severity IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW'));
    END IF;
END $$;

INSERT INTO schema_migrations (version, description)
VALUES ('003_alert_severity_scale', 'Alert severity CRITICAL/HIGH/MEDIUM/LOW')
ON CONFLICT (version) DO NOTHING;

INSERT INTO schema_migrations (version, description)
VALUES ('002_alerts_lifecycle', 'Alert lifecycle OPEN/ACKNOWLEDGED/RESOLVED (BR-10)')
ON CONFLICT (version) DO NOTHING;
