"""INT05-R3: GET /internal/v1/users/{id}/contact is service-to-service only and returns minimal contact data."""
from contextlib import contextmanager

import pytest
from fastapi.testclient import TestClient

from app import database
from app.config import settings
from app.main import app

KEY = "test_internal_service_key_secret_2026_xyz_active_32b"
UID = "30000000-0000-4000-8000-000000000003"


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(settings, "internal_service_token", KEY)
    monkeypatch.setattr(settings, "internal_service_tokens", KEY)
    rows = {UID: (UID, "owner@nestmate.dev", "Owner A", "ACTIVE")}

    class Cur:
        def execute(self, _sql, params):
            self.row = rows.get(params[0])

        def fetchone(self):
            return self.row

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    class Conn(Cur):
        def cursor(self):
            return Cur()

    @contextmanager
    def fake_conn():
        yield Conn()

    monkeypatch.setattr(database, "get_connection", fake_conn)
    return TestClient(app)


def test_contact_requires_internal_key(client):
    assert client.get(f"/internal/v1/users/{UID}/contact").status_code == 401
    assert client.get(f"/internal/v1/users/{UID}/contact", headers={"X-Internal-Service-Key": "wrong-key-xxxxxxxxxxxxxxxxxxxxxxxxxx"}).status_code == 401


def test_contact_returns_minimal_fields(client):
    r = client.get(f"/internal/v1/users/{UID}/contact", headers={"X-Internal-Service-Key": KEY})
    assert r.status_code == 200
    assert r.json() == {"userId": UID, "email": "owner@nestmate.dev", "fullName": "Owner A", "status": "ACTIVE"}


def test_contact_unknown_and_invalid_ids(client):
    h = {"X-Internal-Service-Key": KEY}
    assert client.get("/internal/v1/users/40000000-0000-4000-8000-000000000004/contact", headers=h).status_code == 404
    assert client.get("/internal/v1/users/not-a-uuid/contact", headers=h).status_code == 400
