"""INT05-R3 regression: /api/v1/notifications must reach the path the Notification Service serves.

Root cause: Gateway forwarded to upstream /api/v1/notifications, which the Notification Service does
not expose (it serves /api/notifications, scoped by the forwarded JWT) -> Web bell returned 404.
"""
from tests.conftest import make_jwt_token
from tests.test_audit_repro import OWNER_A_ID, OWNER_B_ID, repro_test_env  # noqa: F401  (fixture)


def test_notification_list_forwards_to_service_path_with_caller_token(repro_test_env):  # noqa: F811
    client = repro_test_env["client"]
    headers = {"Authorization": f"Bearer {make_jwt_token(OWNER_A_ID, ['FARM_OWNER'])}"}
    resp = client.get(f"/api/v1/notifications?userId={OWNER_A_ID}", headers=headers)
    assert resp.status_code == 200, resp.text
    echoed = resp.json()["echo"]
    assert "/api/notifications?" in echoed and "/api/v1/notifications" not in echoed
    assert f"userId={OWNER_A_ID}" in echoed


def test_notification_list_still_rejects_other_users_id(repro_test_env):  # noqa: F811
    client = repro_test_env["client"]
    headers = {"Authorization": f"Bearer {make_jwt_token(OWNER_A_ID, ['FARM_OWNER'])}"}
    resp = client.get(f"/api/v1/notifications?userId={OWNER_B_ID}", headers=headers)
    assert resp.status_code == 403
    assert repro_test_env["hits"]["notification"] == 0
