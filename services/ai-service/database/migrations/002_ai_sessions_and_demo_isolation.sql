-- =============================================================================
-- Migration 002: Camera Sessions Lifecycle & Demo AI Isolation (INT04/INT05)
-- Database: ai_db
-- Additive & non-breaking on top of 001_initial_ai_persistence.sql.
-- Policy:   NEVER store raw video, frames, or model weights in PostgreSQL.
--           DEMO_VIDEO and SAMPLE_15S rows are strictly flagged is_demo = TRUE.
-- =============================================================================

CREATE TABLE IF NOT EXISTS ai_camera_sessions (
    session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    camera_id VARCHAR(100) NOT NULL,
    farm_id VARCHAR(100),
    zone_id VARCHAR(100),
    source_mode VARCHAR(32) NOT NULL CHECK (
        source_mode IN (
            'CONFIGURED',
            'LAN_CAMERA',
            'LOCAL_CAMERA',
            'UPLOADED_VIDEO',
            'DEMO_VIDEO',
            'SAMPLE_15S'
        )
    ),
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    model_version VARCHAR(128) NOT NULL DEFAULT 'yolo26n-best',
    tracker_type VARCHAR(64) NOT NULL DEFAULT 'bytetrack',
    status VARCHAR(24) NOT NULL CHECK (
        status IN ('STARTING', 'RUNNING', 'COMPLETED', 'STOPPED', 'ERROR', 'INTERRUPTED')
    ),
    processed_frames BIGINT NOT NULL DEFAULT 0 CHECK (processed_frames >= 0),
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_sessions_camera_started_desc
    ON ai_camera_sessions (camera_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_sessions_active
    ON ai_camera_sessions (status)
    WHERE status IN ('STARTING', 'RUNNING');

-- Extend ai_count_updates with session & demo isolation columns
ALTER TABLE ai_count_updates
    ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES ai_camera_sessions(session_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS source_mode VARCHAR(32) NOT NULL DEFAULT 'CONFIGURED',
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_count_updates_camera_window_frame
    ON ai_count_updates (camera_id, window_started_at, frame_id, recorded_at);

CREATE INDEX IF NOT EXISTS idx_ai_count_updates_prod_camera_recorded
    ON ai_count_updates (camera_id, recorded_at DESC)
    WHERE is_demo = FALSE;

-- Extend ai_events with session & demo isolation columns
ALTER TABLE ai_events
    ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES ai_camera_sessions(session_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS source_mode VARCHAR(32) NOT NULL DEFAULT 'CONFIGURED',
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_ai_events_prod_farm_detected
    ON ai_events (farm_id, detected_at DESC)
    WHERE is_demo = FALSE;

INSERT INTO schema_migrations (version, description)
VALUES (
    '002_ai_sessions_and_demo_isolation',
    'Add ai_camera_sessions table and session_id/source_mode/is_demo columns for demo isolation and idempotency'
)
ON CONFLICT (version) DO NOTHING;
