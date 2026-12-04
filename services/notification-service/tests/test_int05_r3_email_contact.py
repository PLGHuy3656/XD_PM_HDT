"""INT05-R3: email recipient comes from Management's internal contact API, never from a users table here."""
from unittest.mock import patch

import httpx
import pytest

from app import repositories
from app.config import settings

UID = "20000000-0000-4000-8000-000000000001"


def _resp(code, body=None):
    return httpx.Response(code, json=body or {}, request=httpx.Request("GET", "http://m/x"))


@pytest.fixture(autouse=True)
def _cfg(monkeypatch):
    monkeypatch.setattr(settings, "management_service_url", "http://management-service:8001")
    monkeypatch.setattr(settings, "internal_service_token", "svc-key-for-test-0123456789abcdef")


def test_active_user_contact_is_returned_and_request_is_service_authenticated():
    with patch("httpx.get", return_value=_resp(200, {"email": "o@x.dev", "fullName": "Owner", "status": "ACTIVE"})) as g:
        assert repositories.get_user_email(UID) == ("o@x.dev", "Owner")
    url, kwargs = g.call_args.args[0], g.call_args.kwargs
    assert url == f"http://management-service:8001/internal/v1/users/{UID}/contact"
    assert kwargs["headers"] == {"X-Internal-Service-Key": "svc-key-for-test-0123456789abcdef"}


@pytest.mark.parametrize("resp", [_resp(404), _resp(200, {"email": "o@x.dev", "status": "DISABLED"}), _resp(200, {"status": "ACTIVE"})])
def test_unknown_inactive_or_addressless_user_is_skipped(resp):
    with patch("httpx.get", return_value=resp):
        assert repositories.get_user_email(UID) is None


def test_management_failure_raises_so_delivery_is_retried():
    with patch("httpx.get", return_value=_resp(503)):
        with pytest.raises(httpx.HTTPStatusError):
            repositories.get_user_email(UID)


def test_no_users_table_query_remains():
    import inspect
    assert "FROM users" not in inspect.getsource(repositories)
