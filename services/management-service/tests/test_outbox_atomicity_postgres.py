"""PostgreSQL regression for the business/outbox transaction (disposable DB only)."""
import os
from concurrent.futures import ThreadPoolExecutor
from uuid import UUID, uuid4

import psycopg
import pytest
from fastapi import HTTPException

from app import events
from app.config import settings
from app.database import atomic_operation, get_connection
from app.migrations import apply_additive_migrations
from app.routes import farm_routes, inspection_routes, technician_routes
from app.schemas.farm import FarmCreateRequest
from app.schemas.inspection import InspectionRequestCreate

OWNER = "d632d08d-2a47-46f0-8798-83fd733024c3"
ADMIN = "574e1fc8-85f3-4a1e-972b-18aaf31e1044"
TECH = UUID("15e6f30f-350a-4c66-b4be-e22ab03b85dc")
OWNER_USER = {"id": OWNER, "roles": ["FARM_OWNER"]}
ADMIN_USER = {"id": ADMIN, "roles": ["ADMIN"]}


@pytest.fixture
def disposable_db(monkeypatch):
    url = os.getenv("MANAGEMENT_OUTBOX_DISPOSABLE_DATABASE_URL")
    if not url:
        pytest.skip("requires an explicitly provided disposable Management PostgreSQL with demo seed")
    monkeypatch.setattr(settings, "database_url", url)
    monkeypatch.setattr(settings, "events_enabled", True)
    monkeypatch.setattr(settings, "auto_apply_additive_migrations", True)
    apply_additive_migrations()


def rows(sql, params=()):
    with get_connection() as conn:
        return conn.execute(sql, params).fetchall()


def create(code, caller=OWNER_USER):
    return farm_routes.create_farm(
        FarmCreateRequest(farm_code=code, farm_name=code, owner_id=OWNER),
        current_user=caller,
    )


def farm_rows(code):
    return rows("SELECT id FROM farms WHERE farm_code = %s", (code,))


def event_rows(code):
    return rows(
        """SELECT id, status, envelope FROM management_event_outbox
           WHERE envelope #>> '{payload,farmCode}' = %s""",
        (code,),
    )


def unique_code():
    return f"ATOMIC-{uuid4().hex[:10]}"


def test_outbox_and_farm_commit_together_and_survive_before_publisher(disposable_db):
    code = unique_code()
    created = create(code)
    assert str(farm_rows(code)[0][0]) == created["farm_id"]
    [(event_id, status, envelope)] = event_rows(code)
    assert status == "PENDING"
    assert envelope["eventId"] == str(event_id)
    assert envelope["eventType"] == "management.farm.approval_requested"
    assert envelope["payload"]["recipientUserIds"] == [ADMIN]
    events._mark(str(event_id), False, 1, "broker unavailable")
    assert rows(
        """SELECT status, attempts, next_attempt_at > NOW()
           FROM management_event_outbox WHERE id = %s""",
        (event_id,),
    ) == [("PENDING", 1, True)]


def test_outbox_insert_failure_rolls_back_farm(disposable_db):
    code = unique_code()
    with get_connection() as conn:
        conn.execute(
            """ALTER TABLE management_event_outbox ADD CONSTRAINT atomicity_probe
               CHECK (event_type <> 'management.farm.approval_requested') NOT VALID"""
        )
    try:
        with pytest.raises(psycopg.errors.CheckViolation):
            create(code)
        assert farm_rows(code) == [] and event_rows(code) == []
    finally:
        with get_connection() as conn:
            conn.execute("ALTER TABLE management_event_outbox DROP CONSTRAINT atomicity_probe")


def test_business_failure_creates_no_orphan_and_rollback_removes_both(disposable_db):
    code = unique_code()
    create(code)
    with pytest.raises(HTTPException) as err:
        create(code)
    assert err.value.status_code == 409
    assert len(farm_rows(code)) == len(event_rows(code)) == 1

    rolled_back = unique_code()

    @atomic_operation
    def interrupt_before_commit():
        create(rolled_back)
        raise RuntimeError("abort before commit")

    with pytest.raises(RuntimeError, match="abort before commit"):
        interrupt_before_commit()
    assert farm_rows(rolled_back) == [] and event_rows(rolled_back) == []


def test_concurrent_and_sequential_same_assignment_enqueue_once(disposable_db):
    code = unique_code()
    farm = UUID(create(code, ADMIN_USER)["farm_id"])

    def assign():
        return technician_routes.assign_technician(TECH, farm, True, current_user=ADMIN_USER)

    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(assign)
        second = pool.submit(assign)
        first.result(timeout=15)
        second.result(timeout=15)
    assign()
    [(event_id, status, envelope)] = event_rows(code)
    assert status == "PENDING" and envelope["eventId"] == str(event_id)
    assert envelope["eventType"] == "management.technician.assigned"
    assert rows(
        """SELECT is_active FROM technician_assignments
           WHERE farm_id = %s AND technician_id = %s""",
        (farm, TECH),
    ) == [(True,)]



def test_unassign_rolls_back_assignment_requeue_history_and_events(disposable_db):
    code = unique_code()
    farm = UUID(create(code, ADMIN_USER)["farm_id"])
    technician_routes.assign_technician(TECH, farm, True, current_user=ADMIN_USER)
    request = inspection_routes.create_inspection_request(
        InspectionRequestCreate(farm_id=str(farm), title="Check atomic requeue"),
        current_user=OWNER_USER,
    )
    request_id = request["id"]
    before = event_rows(code)
    with get_connection() as conn:
        conn.execute(
            """ALTER TABLE management_event_outbox ADD CONSTRAINT atomicity_probe
               CHECK (event_type <> 'management.inspection_request.requeued') NOT VALID"""
        )
    try:
        with pytest.raises(psycopg.errors.CheckViolation):
            technician_routes.unassign_technician(TECH, farm, current_user=ADMIN_USER)
        assert event_rows(code) == before
        assert rows(
            "SELECT is_active FROM technician_assignments WHERE farm_id = %s AND technician_id = %s",
            (farm, TECH),
        ) == [(True,)]
        assert rows(
            "SELECT status, assigned_technician_id FROM inspection_requests WHERE id = %s",
            (request_id,),
        ) == [("NEW", TECH)]
        assert rows(
            "SELECT action FROM inspection_request_history WHERE request_id = %s",
            (request_id,),
        ) == [("CREATE",)]
    finally:
        with get_connection() as conn:
            conn.execute("ALTER TABLE management_event_outbox DROP CONSTRAINT atomicity_probe")
