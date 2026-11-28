#!/bin/sh
# INT05: Complete reproducible database initialization for management ($POSTGRES_DB),
# notification_db, and analytics_db on a fresh PostgreSQL volume.
set -e

echo "[INT05-PG-INIT] 1. Initializing Management schema, migrations (001..004), and demo seed in $POSTGRES_DB..."
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /docker-entrypoint-initdb.d/mgmt_schema.sql.in
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /docker-entrypoint-initdb.d/mgmt_migration_003.sql.in
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /docker-entrypoint-initdb.d/mgmt_migration_004.sql.in
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -f /docker-entrypoint-initdb.d/mgmt_seed.sql.in

# Ensure INT01/INT05 primary simulator node SWC-INT01-NODE-01 is also seeded alongside SWC-DEMO-NODE-001/002 and CAM-01/02
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'EOSQL'
INSERT INTO devices (id, node_id, farm_id, zone_id, name, device_type, firmware_version, ip_address, is_active, metadata_version)
VALUES (
    '8f9e4139-227c-41a6-a69e-6937e8496c1f',
    'SWC-INT01-NODE-01',
    'a18d8eee-cb1a-4b00-b375-d505eb8128d7',
    '7122bcb8-9ce9-46bc-a640-a1060788b809',
    'Node ESP32 Nhà yến 01 - Tầng 1',
    'ENVIRONMENT_NODE',
    'v1.4.2-esp32',
    '192.168.10.21',
    TRUE,
    1
)
ON CONFLICT (node_id) DO NOTHING;
EOSQL

echo "[INT05-PG-INIT] 2. Creating and initializing notification_db..."
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -c "CREATE DATABASE notification_db;"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname notification_db -f /docker-entrypoint-initdb.d/notification_schema.sql.in

echo "[INT05-PG-INIT] 3. Creating and initializing analytics_db..."
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -c "CREATE DATABASE analytics_db;"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname analytics_db -f /docker-entrypoint-initdb.d/analytics_schema.sql.in

echo "[INT05-PG-INIT] All 3 INT05 databases initialized successfully."
