"""GAP-34 Gateway CORS configuration and origin allowlist regression tests."""
from fastapi.testclient import TestClient
from app.config import GatewaySettings
from app.main import create_gateway_app


def test_cors_settings_supports_allowed_origins_and_legacy_cors_origins(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", "cp06-cors-test-secret-key-at-least-32b!")
    monkeypatch.delenv("ALLOWED_ORIGINS", raising=False)
    monkeypatch.setenv("CORS_ORIGINS", "http://localhost:59080,http://127.0.0.1:59080")
    s1 = GatewaySettings(_env_file=None)
    assert s1.allowed_origins == "http://localhost:59080,http://127.0.0.1:59080"

    # ALLOWED_ORIGINS takes precedence over CORS_ORIGINS when both are set
    monkeypatch.setenv("ALLOWED_ORIGINS", "http://localhost:13000")
    s2 = GatewaySettings(_env_file=None)
    assert s2.allowed_origins == "http://localhost:13000"


def test_cors_allows_configured_origin_and_rejects_untrusted_origin(monkeypatch):
    from app import main as main_module

    monkeypatch.setattr(
        main_module.settings,
        "allowed_origins",
        "http://localhost:59080,http://127.0.0.1:59080",
    )
    client = TestClient(create_gateway_app())

    r_ok = client.options(
        "/api/auth/login",
        headers={
            "Origin": "http://localhost:59080",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Authorization,Content-Type",
        },
    )
    assert r_ok.status_code == 200
    assert r_ok.headers.get("access-control-allow-origin") == "http://localhost:59080"
    assert r_ok.headers.get("access-control-allow-credentials") == "true"

    r_evil = client.options(
        "/api/auth/login",
        headers={
            "Origin": "https://evil.example.com",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert r_evil.headers.get("access-control-allow-origin") is None


def test_cors_wildcard_never_enables_credentials(monkeypatch):
    from app import main as main_module

    monkeypatch.setattr(main_module.settings, "allowed_origins", "*")
    client = TestClient(create_gateway_app())

    r = client.options(
        "/api/auth/login",
        headers={
            "Origin": "https://any.example.com",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert r.headers.get("access-control-allow-credentials") is None
