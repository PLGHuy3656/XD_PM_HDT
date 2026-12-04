-- INT05-R3 FR-ALT-07 / BR-09: predator event -> configured alarm action, opt-in per farm + device.
-- Operating values (duration, cooldown, confidence, override window) have NO defaults on purpose:
-- the SRS does not define them, so an operator must set every one explicitly when opting a device in.

CREATE TABLE IF NOT EXISTS predator_alarm_policies (
    farm_id VARCHAR(64) NOT NULL,
    device_id VARCHAR(100) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    max_activation_seconds INTEGER NOT NULL CHECK (max_activation_seconds BETWEEN 1 AND 3600),
    cooldown_seconds INTEGER NOT NULL CHECK (cooldown_seconds >= 0),
    manual_override_seconds INTEGER NOT NULL CHECK (manual_override_seconds >= 0),
    min_confidence DOUBLE PRECISION NOT NULL CHECK (min_confidence >= 0 AND min_confidence <= 1),
    updated_by VARCHAR(100),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (farm_id, device_id)
);

-- One row per (source event, device): the UNIQUE key is the duplicate/replay guard.
-- device_id '*' records event-level decisions (automation disabled, no opt-in, invalid/demo source).
CREATE TABLE IF NOT EXISTS predator_alarm_audit (
    id BIGSERIAL PRIMARY KEY,
    source_event_id VARCHAR(100) NOT NULL,
    farm_id VARCHAR(64),
    device_id VARCHAR(100) NOT NULL,
    decision VARCHAR(40) NOT NULL,
    reason TEXT,
    confidence DOUBLE PRECISION,
    on_command_id VARCHAR(64),
    off_command_id VARCHAR(64),
    off_due_at TIMESTAMPTZ,
    off_sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (source_event_id, device_id)
);

CREATE INDEX IF NOT EXISTS idx_predator_audit_device_created ON predator_alarm_audit (device_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_predator_audit_off_due ON predator_alarm_audit (off_due_at)
    WHERE off_sent_at IS NULL AND off_due_at IS NOT NULL;
