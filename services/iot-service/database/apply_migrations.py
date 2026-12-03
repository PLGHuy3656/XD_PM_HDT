"""Idempotent SQL migration runner for IoT Service (`iot_db`).

Applies SQL migrations in `services/iot-service/database/migrations/` in sorted
order, recording applied versions in `schema_migrations`.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

import psycopg

SERVICE_ROOT = Path(__file__).resolve().parent.parent
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

_ENSURE_TRACKING_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(64) PRIMARY KEY,
    description TEXT NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
"""


def apply_migrations(database_url: str | None = None) -> list[str]:
    """Applies unapplied SQL migration files in alphabetical order to `iot_db`."""
    if not database_url:
        from app.config import settings

        database_url = os.getenv("IOT_DATABASE_URL") or settings.iot_database_url

    if not database_url:
        raise ValueError("IOT_DATABASE_URL is required to apply IoT migrations")

    migrations_dir = Path(__file__).resolve().parent / "migrations"
    migration_files = sorted(migrations_dir.glob("*.sql"))
    applied: list[str] = []

    with psycopg.connect(database_url, autocommit=True, connect_timeout=5) as conn:
        with conn.cursor() as cur:
            cur.execute(_ENSURE_TRACKING_TABLE_SQL)
            cur.execute("SELECT version FROM schema_migrations")
            existing_versions = {row[0] for row in cur.fetchall()}

            for mig_file in migration_files:
                version = mig_file.stem
                if version in existing_versions:
                    continue
                sql = mig_file.read_text(encoding="utf-8")
                cur.execute(sql)
                cur.execute(
                    "INSERT INTO schema_migrations (version, description) "
                    "VALUES (%s, %s) ON CONFLICT (version) DO NOTHING",
                    (version, f"Applied {mig_file.name}"),
                )
                existing_versions.add(version)
                applied.append(mig_file.name)

    return applied


if __name__ == "__main__":
    applied_files = apply_migrations()
    print(f"[INFO] Applied IoT migrations: {applied_files}")
