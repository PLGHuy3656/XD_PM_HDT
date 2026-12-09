from pathlib import Path
from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    service_name: str = "iot-service"
    service_host: str = Field(
        default="127.0.0.1",
        validation_alias=AliasChoices("service_host", "SERVICE_HOST", "IOT_SERVICE_HOST"),
    )
    service_port: int = Field(
        default=8002,
        validation_alias=AliasChoices("service_port", "SERVICE_PORT", "IOT_SERVICE_PORT"),
    )

    # MQTT Broker Configuration (Local Mosquitto or Remote Authenticated/TLS Broker for INT05-D)
    mqtt_broker_host: str = Field(
        default="127.0.0.1",
        validation_alias=AliasChoices("mqtt_broker_host", "MQTT_BROKER_HOST"),
    )
    mqtt_broker_port: int = Field(
        default=1883,
        validation_alias=AliasChoices("mqtt_broker_port", "MQTT_BROKER_PORT"),
    )
    mqtt_client_id: str = Field(
        default="swiftletcare-iot-service",
        validation_alias=AliasChoices("mqtt_client_id", "MQTT_CLIENT_ID"),
    )
    mqtt_username: str | None = Field(
        default=None,
        validation_alias=AliasChoices("mqtt_username", "MQTT_USERNAME"),
    )
    mqtt_password: str | None = Field(
        default=None,
        repr=False,
        validation_alias=AliasChoices("mqtt_password", "MQTT_PASSWORD"),
    )
    mqtt_tls_enabled: bool = Field(
        default=False,
        validation_alias=AliasChoices("mqtt_tls_enabled", "MQTT_TLS_ENABLED"),
    )
    mqtt_tls_ca_certs: str | None = Field(
        default=None,
        validation_alias=AliasChoices("mqtt_tls_ca_certs", "MQTT_TLS_CA_CERTS"),
    )
    mqtt_keepalive: int = 60
    mqtt_qos: int = 1
    mqtt_auto_start: bool = True

    # Device Presence Configuration
    device_stale_timeout_seconds: int = 90
    presence_stale_sweep_interval_seconds: float = Field(
        default=15.0,
        gt=0,
        le=300,
        validation_alias=AliasChoices(
            "presence_stale_sweep_interval_seconds",
            "PRESENCE_STALE_SWEEP_INTERVAL_SECONDS",
        ),
    )
    presence_stale_sweeper_enabled: bool = Field(
        default=True,
        validation_alias=AliasChoices(
            "presence_stale_sweeper_enabled",
            "PRESENCE_STALE_SWEEP_ENABLED",
            "PRESENCE_STALE_SWEEPER_ENABLED",
        ),
    )

    # Telemetry In-Memory Retention (Ring Buffer + TTL) — applies ONLY to InMemoryTelemetryRepository
    telemetry_max_records_per_device: int = Field(
        default=2000,
        ge=1,
        validation_alias=AliasChoices("telemetry_max_records_per_device", "TELEMETRY_MAX_RECORDS_PER_DEVICE"),
    )
    telemetry_retention_seconds: int = Field(
        default=86400,
        ge=0,
        validation_alias=AliasChoices("telemetry_retention_seconds", "TELEMETRY_RETENTION_SECONDS"),
    )

    # Authoritative Management Service Internal Metadata Lookup (INT01)
    management_service_url: str = Field(
        default="",
        validation_alias=AliasChoices("management_service_url", "MANAGEMENT_SERVICE_URL"),
    )
    internal_service_key: str = Field(
        default="",
        repr=False,
        validation_alias=AliasChoices(
            "internal_service_key",
            "INTERNAL_SERVICE_KEY",
            "MANAGEMENT_INTERNAL_SERVICE_KEY",
            "INTERNAL_SERVICE_TOKEN",
        ),
    )
    metadata_cache_ttl_seconds: float = Field(
        default=10.0,
        validation_alias=AliasChoices("metadata_cache_ttl_seconds", "METADATA_CACHE_TTL_SECONDS"),
    )
    metadata_negative_cache_ttl_seconds: float = 5.0

    # INT01-R1: Inbound service-to-service authentication for /api/iot/* and /ws/iot.
    # The same INT01 internal service key (INTERNAL_SERVICE_TOKEN) is presented by the
    # API Gateway and Management Service in the X-Internal-Service-Key header.
    # Fail-closed: when required and no key is configured, every protected route returns 503.
    internal_api_auth_required: bool = Field(
        default=True,
        validation_alias=AliasChoices("internal_api_auth_required", "IOT_INTERNAL_API_AUTH_REQUIRED"),
    )

    # INT01-R1: Server-authoritative command ACK deadline and runtime TIMEOUT sweeper.
    command_ack_timeout_seconds: int = Field(
        default=15,
        ge=3,
        le=300,
        validation_alias=AliasChoices("command_ack_timeout_seconds", "COMMAND_ACK_TIMEOUT_SECONDS"),
    )
    command_timeout_sweep_interval_seconds: float = Field(
        default=1.0,
        gt=0,
        le=30,
        validation_alias=AliasChoices(
            "command_timeout_sweep_interval_seconds", "COMMAND_TIMEOUT_SWEEP_INTERVAL_SECONDS"
        ),
    )
    command_timeout_sweeper_enabled: bool = Field(
        default=True,
        validation_alias=AliasChoices("command_timeout_sweeper_enabled", "COMMAND_TIMEOUT_SWEEP_ENABLED", "COMMAND_TIMEOUT_SWEEPER_ENABLED"),
    )

    # PostgreSQL Durable Persistence Configuration (INT04/INT05 — iot_db)
    iot_database_url: str = Field(
        default="",
        repr=False,
        validation_alias=AliasChoices("iot_database_url", "IOT_DATABASE_URL", "DATABASE_URL"),
    )
    iot_db_pool_min_size: int = Field(
        default=1,
        ge=1,
        le=32,
        validation_alias=AliasChoices("iot_db_pool_min_size", "IOT_DB_POOL_MIN_SIZE"),
    )
    iot_db_pool_max_size: int = Field(
        default=8,
        ge=1,
        le=64,
        validation_alias=AliasChoices("iot_db_pool_max_size", "IOT_DB_POOL_MAX_SIZE"),
    )
    iot_auto_migrate: bool = Field(
        default=True,
        validation_alias=AliasChoices("iot_auto_migrate", "IOT_AUTO_MIGRATE"),
    )

    # Retention policy configuration (cleanup disabled by default per Safety Gate)
    iot_telemetry_retention_days: int = Field(
        default=30,
        ge=1,
        validation_alias=AliasChoices("iot_telemetry_retention_days", "IOT_TELEMETRY_RETENTION_DAYS"),
    )
    iot_command_retention_days: int = Field(
        default=90,
        ge=1,
        validation_alias=AliasChoices("iot_command_retention_days", "IOT_COMMAND_RETENTION_DAYS"),
    )
    iot_retention_cleanup_enabled: bool = Field(
        default=False,
        validation_alias=AliasChoices("iot_retention_cleanup_enabled", "IOT_RETENTION_CLEANUP_ENABLED"),
    )


settings = Settings()
