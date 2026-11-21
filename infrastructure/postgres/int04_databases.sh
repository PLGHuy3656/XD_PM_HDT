#!/bin/sh
# INT04: isolated notification_db and analytics_db inside INT04 Postgres (no cross-service FKs).
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -c "CREATE DATABASE notification_db;"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname notification_db -f /docker-entrypoint-initdb.d/notification_schema.sql.in
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -c "CREATE DATABASE analytics_db;"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname analytics_db -f /docker-entrypoint-initdb.d/analytics_schema.sql.in
