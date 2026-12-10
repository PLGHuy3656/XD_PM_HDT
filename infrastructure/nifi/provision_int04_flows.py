"""
SwiftletCare INT04-B — Apache NiFi Flow Provisioner & Sanitized Flow Exporter.

Provisions the 3 INT04 ETL flows inside Apache NiFi via NiFi REST API:
  1. Dimensions Sync: Management Service -> Analytics Service (/ingest/dimensions)
  2. IoT Telemetry ETL: IoT Service -> Analytics Service (/ingest/telemetry)
  3. Operational Alerts ETL: Notification Service -> Analytics Service (/ingest/alerts)

All secrets (NIFI_USERNAME, NIFI_PASSWORD, INTERNAL_SERVICE_TOKEN) are read
from environment variables and redacted before exporting the versioned flow JSON.
"""
import json
import os
from pathlib import Path
import sys
import httpx

NIFI_API = os.getenv("NIFI_API_URL", "https://nifi:8443/nifi-api").rstrip("/")
NIFI_USER = os.getenv("NIFI_USERNAME", "swiftlet_nifi")
NIFI_PASS = os.getenv("NIFI_PASSWORD", "")
INTERNAL_KEY = os.getenv("INTERNAL_SERVICE_TOKEN", "")
EXPORT_PATH = os.getenv("NIFI_EXPORT_PATH", "")

PG_NAME = "SwiftletCare INT04 ETL"


def get_token(client: httpx.Client) -> str:
    if not NIFI_PASS:
        raise RuntimeError("NIFI_PASSWORD env var is required")
    r = client.post(
        f"{NIFI_API}/access/token",
        data={"username": NIFI_USER, "password": NIFI_PASS},
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    r.raise_for_status()
    return r.text.strip()


def create_processor(client: httpx.Client, pg_id: str, name: str, proc_type: str, x: float, y: float, props: dict, schedule: str = "0 sec", auto_terminate: list[str] | None = None, dynamic_props: dict | None = None) -> dict:
    all_props = dict(props)
    if dynamic_props:
        all_props.update(dynamic_props)
    payload = {
        "revision": {"version": 0},
        "component": {
            "type": proc_type,
            "name": name,
            "position": {"x": x, "y": y},
            "config": {
                "schedulingPeriod": schedule,
                "schedulingStrategy": "TIMER_DRIVEN",
                "properties": all_props,
                "autoTerminatedRelationships": auto_terminate or [],
                "penaltyDuration": "30 sec",
                "yieldDuration": "1 sec",
                "bulletinLevel": "WARN",
            },
        },
    }
    r = client.post(f"{NIFI_API}/process-groups/{pg_id}/processors", json=payload)
    if r.status_code >= 400:
        raise RuntimeError(f"Failed creating processor {name}: {r.status_code} {r.text}")
    return r.json()


def create_connection(client: httpx.Client, pg_id: str, src_id: str, dst_id: str, relationships: list[str], name: str = "") -> dict:
    payload = {
        "revision": {"version": 0},
        "component": {
            "name": name,
            "source": {"id": src_id, "groupId": pg_id, "type": "PROCESSOR"},
            "destination": {"id": dst_id, "groupId": pg_id, "type": "PROCESSOR"},
            "selectedRelationships": relationships,
            "backPressureObjectThreshold": 1000,
            "backPressureDataSizeThreshold": "100 MB",
            "flowFileExpiration": "1 hour",
        },
    }
    r = client.post(f"{NIFI_API}/process-groups/{pg_id}/connections", json=payload)
    if r.status_code >= 400:
        raise RuntimeError(f"Failed creating connection {name}: {r.status_code} {r.text}")
    return r.json()


def sanitize_snapshot(obj):
    """Recursively redact sensitive tokens/passwords before saving versioned JSON."""
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            if any(s in k.lower() for s in ("key", "token", "password", "secret")):
                out[k] = "${INTERNAL_SERVICE_TOKEN}" if "key" in k.lower() or "token" in k.lower() else "${REDACTED}"
            else:
                out[k] = sanitize_snapshot(v)
        return out
    if isinstance(obj, list):
        return [sanitize_snapshot(i) for i in obj]
    if isinstance(obj, str) and INTERNAL_KEY and INTERNAL_KEY in obj:
        return obj.replace(INTERNAL_KEY, "${INTERNAL_SERVICE_TOKEN}")
    return obj


def configure_auth_headers(client: httpx.Client, token: str) -> None:
    """Attach Bearer auth and NiFi's double-submit CSRF header when issued."""
    headers = {"Authorization": f"Bearer {token}"}
    csrf_token = (
        client.cookies.get("__Secure-Request-Token")
        or client.cookies.get("Request-Token")
    )
    if csrf_token:
        headers["Request-Token"] = csrf_token
    client.headers.update(headers)


def main() -> int:
    if not INTERNAL_KEY:
        raise RuntimeError("INTERNAL_SERVICE_TOKEN env var is required")

    with httpx.Client(verify=False, timeout=20.0) as client:
        token = get_token(client)
        configure_auth_headers(client, token)

        root = client.get(f"{NIFI_API}/flow/process-groups/root").json()
        root_id = root["processGroupFlow"]["id"]

        # Check if Process Group already exists
        existing_pgs = root["processGroupFlow"]["flow"].get("processGroups", [])
        pg = next((p for p in existing_pgs if p["component"]["name"] == PG_NAME), None)

        if pg is not None and os.getenv("NIFI_RECREATE", "").lower() == "true":
            pg_id = pg["id"]
            client.put(f"{NIFI_API}/flow/process-groups/{pg_id}", json={"id": pg_id, "state": "STOPPED"})
            latest_pg = client.get(f"{NIFI_API}/process-groups/{pg_id}").json()
            ver = latest_pg["revision"]["version"]
            client.delete(f"{NIFI_API}/process-groups/{pg_id}?version={ver}").raise_for_status()
            print(f"Removed existing Process Group '{PG_NAME}' ({pg_id}) for recreation")
            pg = None

        if pg is None:
            pg_resp = client.post(
                f"{NIFI_API}/process-groups/{root_id}/process-groups",
                json={
                    "revision": {"version": 0},
                    "component": {
                        "name": PG_NAME,
                        "position": {"x": 200.0, "y": 150.0},
                        "comments": "INT04-B: Dimensions, IoT Telemetry, and Operational Alerts ETL -> Analytics Service",
                    },
                },
            )
            pg_resp.raise_for_status()
            pg = pg_resp.json()
            pg_id = pg["id"]
            print(f"Created Process Group '{PG_NAME}' ({pg_id})")

            invoke_http = "org.apache.nifi.processors.standard.InvokeHTTP"
            log_attr = "org.apache.nifi.processors.standard.LogAttribute"

            # Shared failure / dead-letter sink
            dlq = create_processor(
                client, pg_id, "Log_ETL_Failure_DLQ", log_attr, 1050.0, 420.0,
                props={"Log Level": "warn", "Log Payload": "true"},
                schedule="0 sec",
                auto_terminate=["success"],
            )

            flows = [
                (
                    "Flow1_Dimensions",
                    100.0,
                    "http://management-service:8001/internal/v1/analytics/dimensions",
                    "http://analytics-service:8005/internal/v1/analytics/ingest/dimensions",
                    "60 sec",
                ),
                (
                    "Flow2_IoT_Telemetry",
                    320.0,
                    "http://iot-service:8002/api/iot/analytics/telemetry-snapshot",
                    "http://analytics-service:8005/internal/v1/analytics/ingest/telemetry",
                    "15 sec",
                ),
                (
                    "Flow3_Notification_Alerts",
                    540.0,
                    "http://notification-service:8004/internal/v1/analytics/alerts-snapshot",
                    "http://analytics-service:8005/internal/v1/analytics/ingest/alerts",
                    "30 sec",
                ),
                (
                    "Flow4_AI_Bird_Counts",
                    760.0,
                    "http://ai-service:8003/api/v1/ai/cameras/analytics/counts-snapshot",
                    "http://analytics-service:8005/internal/v1/analytics/ingest/counts",
                    "15 sec",
                ),
            ]

            for label, y_pos, src_url, dst_url, sched in flows:
                fetch_p = create_processor(
                    client, pg_id, f"{label}_Extract", invoke_http, 100.0, y_pos,
                    props={
                        "HTTP Method": "GET",
                        "Remote URL": src_url,
                        "Connection Timeout": "10 secs",
                        "Read Timeout": "15 secs",
                        "send-message-body": "false",
                    },
                    dynamic_props={"X-Internal-Service-Key": INTERNAL_KEY},
                    schedule=sched,
                    auto_terminate=["Original", "Retry"],
                )

                load_p = create_processor(
                    client, pg_id, f"{label}_Load_Analytics", invoke_http, 580.0, y_pos,
                    props={
                        "HTTP Method": "POST",
                        "Remote URL": dst_url,
                        "Content-Type": "application/json",
                        "Connection Timeout": "10 secs",
                        "Read Timeout": "15 secs",
                        "send-message-body": "true",
                    },
                    dynamic_props={"X-Internal-Service-Key": INTERNAL_KEY},
                    schedule="0 sec",
                    auto_terminate=["Original", "Response", "Retry"],
                )

                create_connection(client, pg_id, fetch_p["id"], load_p["id"], ["Response"], f"{label}_Payload")
                create_connection(client, pg_id, fetch_p["id"], dlq["id"], ["Failure", "No Retry"], f"{label}_Extract_Failure")
                create_connection(client, pg_id, load_p["id"], dlq["id"], ["Failure", "No Retry"], f"{label}_Load_Failure")
        else:
            pg_id = pg["id"]
            print(f"Process Group '{PG_NAME}' already exists ({pg_id})")

        # Start Process Group (wait briefly for processor validation after wiring connections)
        import time
        for _ in range(3):
            start_resp = client.put(
                f"{NIFI_API}/flow/process-groups/{pg_id}",
                json={"id": pg_id, "state": "RUNNING"},
            )
            start_resp.raise_for_status()
            time.sleep(1.0)
        print(f"Started Process Group '{PG_NAME}' ({pg_id})")

        # Export sanitized flow snapshot if requested
        if EXPORT_PATH:
            snap = client.get(f"{NIFI_API}/flow/process-groups/{pg_id}").json()
            sanitized = sanitize_snapshot(snap)
            out_file = Path(EXPORT_PATH)
            out_file.parent.mkdir(parents=True, exist_ok=True)
            out_file.write_text(json.dumps(sanitized, indent=2, ensure_ascii=False), encoding="utf-8")
            print(f"Exported sanitized NiFi flow snapshot to {EXPORT_PATH}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
