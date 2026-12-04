"""INT05-R3 regression: Docker init must create the schema the Notification code writes to.

Root cause (INT05-R3): infrastructure/postgres/sql/notif_schema.sql held a legacy CP schema
(notifications.alert_id, no notification_deliveries), so every insert/delivery failed with
UndefinedTable while the service's own database/schema.sql was never applied.
"""
from pathlib import Path

import pytest

SERVICE_ROOT = Path(__file__).resolve().parents[1]
SERVICE_SCHEMA = SERVICE_ROOT / "database" / "schema.sql"
INFRA_SCHEMA = SERVICE_ROOT.parents[1] / "infrastructure" / "postgres" / "sql" / "notif_schema.sql"


def _norm(p: Path) -> str:
    return p.read_text(encoding="utf-8").replace("\r\n", "\n").strip()


@pytest.mark.skipif(not INFRA_SCHEMA.exists(), reason="infrastructure/ not present (container build context)")
def test_docker_init_notification_schema_matches_service_schema():
    assert _norm(INFRA_SCHEMA) == _norm(SERVICE_SCHEMA)


def test_service_schema_has_tables_and_idempotency_key_used_by_repositories():
    sql = _norm(SERVICE_SCHEMA)
    for table in ("notifications", "notification_deliveries", "notification_fcm_tokens"):
        assert f"CREATE TABLE IF NOT EXISTS {table}" in sql
    # repositories.create_notification relies on ON CONFLICT (event_id, user_id)
    assert "UNIQUE (event_id, user_id)" in sql
    assert "UNIQUE (notification_id, channel)" in sql
