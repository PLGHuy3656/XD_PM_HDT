import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.mqtt.client import MQTTManager


def test_mqtt_manager_start_and_stop_without_broker():
    """Verifies that starting and stopping the MQTT manager does not crash

    even if the MQTT broker is not reachable locally.
    """
    manager = MQTTManager()
    manager.start()
    assert manager.is_running is True

    manager.stop()
    assert manager.is_running is False


def test_fastapi_lifespan_and_health_with_test_client():
    """Verifies that FastAPI starts up with lifespan and GET /health returns 200

    independently from MQTT broker availability.
    """
    with TestClient(app) as client:
        response = client.get("/health")
        assert response.status_code == 200
        data = response.json()
        assert data == {
            "status": "ok",
            "service": "iot-service",
        }
        # Explicit check: no MQTT credentials leaked in health check
        assert "username" not in data
        assert "password" not in data
        assert "mqtt_broker_host" not in data


def test_int05_mqtt_auth_and_tls_strict_verification(monkeypatch):
    """INT05-D: Verifies MQTTManager configures username/password and strict TLS (CERT_REQUIRED, tls_insecure_set(False))."""
    import ssl
    from app.config import settings
    import app.mqtt.client as client_mod

    recorded = {"username": None, "password": None, "tls": None, "insecure": None}

    class FakePahoClient:
        def __init__(self, *args, **kwargs):
            self.on_connect = None
            self.on_disconnect = None
            self.on_message = None

        def username_pw_set(self, username, password=None):
            recorded["username"] = username
            recorded["password"] = password

        def tls_set(self, ca_certs=None, cert_reqs=None, tls_version=None):
            recorded["tls"] = {"ca_certs": ca_certs, "cert_reqs": cert_reqs, "tls_version": tls_version}

        def tls_insecure_set(self, value):
            recorded["insecure"] = value

        def connect_async(self, host, port, keepalive=60):
            pass

        def loop_start(self):
            pass

        def loop_stop(self):
            pass

        def disconnect(self):
            pass

    monkeypatch.setattr(client_mod.mqtt, "Client", FakePahoClient)
    monkeypatch.setattr(settings, "mqtt_username", "swiftlet_esp32")
    monkeypatch.setattr(settings, "mqtt_password", "StrongSecret_123")
    monkeypatch.setattr(settings, "mqtt_tls_enabled", True)
    monkeypatch.setattr(settings, "mqtt_tls_ca_certs", "/certs/ca.crt")

    manager = MQTTManager()
    manager.start()
    assert manager.is_running is True
    assert recorded["username"] == "swiftlet_esp32"
    assert recorded["password"] == "StrongSecret_123"
    assert recorded["tls"] == {
        "ca_certs": "/certs/ca.crt",
        "cert_reqs": ssl.CERT_REQUIRED,
        "tls_version": ssl.PROTOCOL_TLS_CLIENT,
    }
    assert recorded["insecure"] is False
    manager.stop()

