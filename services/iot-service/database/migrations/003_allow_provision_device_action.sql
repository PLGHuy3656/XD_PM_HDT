-- =============================================================================
-- SwiftletCare IoT Service — Migration 003
-- Extend iot_device_commands_action_check to allow PROVISION_DEVICE commands
-- Additive, non-destructive: preserves all existing command records.
-- =============================================================================

ALTER TABLE iot_device_commands
    DROP CONSTRAINT IF EXISTS iot_device_commands_action_check;

ALTER TABLE iot_device_commands
    ADD CONSTRAINT iot_device_commands_action_check
    CHECK (action IN ('SET_RELAY', 'UPDATE_THRESHOLDS', 'PROVISION_DEVICE'));
