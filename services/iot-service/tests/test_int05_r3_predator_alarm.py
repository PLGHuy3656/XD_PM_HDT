"""INT05-R3 FR-ALT-07 predator alarm safety tests against a REAL PostgreSQL test DB (migrations 001+002).

Set IOT_PREDATOR_TEST_DATABASE_URL to an isolated DB (INT05 stack: iot_r3_test_db). Only the MQTT command
sender, presence and Management resolver are faked; every decision and audit row is real SQL.
"""
import json
import os
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import psycopg
import pytest

from app.services.predator_alarm_service import Policy, PredatorAlarmService

DB = os.getenv("IOT_PREDATOR_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not DB, reason="IOT_PREDATOR_TEST_DATABASE_URL not set")
FARM, OTHER = "farm-r3-test-a", "farm-r3-test-b"
DEV = "SIM-R3-ALARM-001"


class FakeCommands:
    def __init__(self):
        self.sent, self.fail = [], False

    def send_set_relay_command(self, device_id, target, state):
        if self.fail:
            raise RuntimeError("MQTT unavailable")
        cid = str(uuid.uuid4())
        self.sent.append((device_id, target, state, cid))
        return SimpleNamespace(command_id=cid)


class Env:
    def __init__(self, monkeypatch):
        self.clock = [datetime.now(timezone.utc)]
        self.cmds = FakeCommands()
        self.online = {DEV: "ONLINE"}
        self.farm_of = {DEV: FARM}
        monkeypatch.setenv("PREDATOR_ALARM_AUTOMATION_ENABLED", "true")
        monkeypatch.setenv("PREDATOR_ALARM_DEVICE_ALLOWLIST", DEV)
        self.svc = self.new_service()

    def new_service(self):
        presence = SimpleNamespace(get_presence=lambda d: SimpleNamespace(status=self.online[d]) if d in self.online else None)
        resolver = SimpleNamespace(resolve=lambda d: SimpleNamespace(farm_id=self.farm_of[d]) if d in self.farm_of else None)
        return PredatorAlarmService(self.cmds, presence, resolver, connection_factory=lambda: psycopg.connect(DB),
                                    now=lambda: self.clock[0])

    def policy(self, **kw):
        p = dict(farm_id=FARM, device_id=DEV, enabled=True, max_activation_seconds=5, cooldown_seconds=60,
                 manual_override_seconds=30, min_confidence=0.6)
        p.update(kw)
        self.svc.upsert_policy(Policy(**p), "pytest")

    def event(self, conf=0.9, farm=FARM, **payload):
        return {"eventId": str(uuid.uuid4()), "eventVersion": "1.0", "eventType": "ai.predator.detected",
                "payload": {"farmId": farm, "cameraId": "CAM-R3", "confidence": conf, **payload}}

    def audit(self, event):
        with psycopg.connect(DB) as c, c.cursor() as cur:
            cur.execute("SELECT device_id, decision, on_command_id, off_command_id FROM predator_alarm_audit "
                        "WHERE source_event_id=%s ORDER BY device_id", (event["eventId"],))
            return cur.fetchall()


@pytest.fixture
def env(monkeypatch):
    with psycopg.connect(DB) as c, c.cursor() as cur:
        cur.execute("DELETE FROM predator_alarm_audit WHERE farm_id LIKE 'farm-r3-test-%%' OR device_id LIKE 'SIM-R3-%%'")
        cur.execute("DELETE FROM predator_alarm_policies WHERE farm_id LIKE 'farm-r3-test-%%'")
        cur.execute("DELETE FROM iot_device_commands WHERE device_id LIKE 'SIM-R3-%%'")
    return Env(monkeypatch)


def decision(results):
    return [r["decision"] for r in results]


def test_kill_switch_off_never_actuates(env, monkeypatch):
    env.policy()
    monkeypatch.setenv("PREDATOR_ALARM_AUTOMATION_ENABLED", "false")
    ev = env.event()
    assert decision(env.svc.handle_event(ev)) == ["SKIPPED_AUTOMATION_DISABLED"]
    assert env.cmds.sent == [] and env.audit(ev)[0][1] == "SKIPPED_AUTOMATION_DISABLED"


def test_invalid_demo_and_no_opt_in_are_audited_without_command(env):
    bad = env.event()
    bad["eventVersion"] = "9.9"
    assert decision(env.svc.handle_event(bad)) == ["REJECTED_INVALID_EVENT"]
    assert decision(env.svc.handle_event(env.event())) == ["SKIPPED_NO_OPT_IN"]
    env.policy()
    assert decision(env.svc.handle_event(env.event(sourceMode="SAMPLE_15S"))) == ["SKIPPED_DEMO_SOURCE"]
    env.policy(enabled=False)
    assert decision(env.svc.handle_event(env.event())) == ["SKIPPED_NO_OPT_IN"]
    assert env.cmds.sent == []


def test_allowlist_farm_match_confidence_and_offline_gates(env, monkeypatch):
    env.policy()
    monkeypatch.setenv("PREDATOR_ALARM_DEVICE_ALLOWLIST", "SOME-OTHER-DEVICE")
    assert decision(env.svc.handle_event(env.event())) == ["SKIPPED_NOT_ALLOWLISTED"]
    monkeypatch.setenv("PREDATOR_ALARM_DEVICE_ALLOWLIST", DEV)
    env.farm_of[DEV] = OTHER  # device re-assigned to another farm after opt-in
    assert decision(env.svc.handle_event(env.event())) == ["SKIPPED_DEVICE_FARM_MISMATCH"]
    del env.farm_of[DEV]
    assert decision(env.svc.handle_event(env.event())) == ["SKIPPED_DEVICE_UNKNOWN"]
    env.farm_of[DEV] = FARM
    assert decision(env.svc.handle_event(env.event(conf=0.4))) == ["SKIPPED_LOW_CONFIDENCE"]
    assert decision(env.svc.handle_event(env.event(conf=None))) == ["SKIPPED_LOW_CONFIDENCE"]
    env.online[DEV] = "OFFLINE"
    assert decision(env.svc.handle_event(env.event())) == ["SKIPPED_DEVICE_OFFLINE"]
    assert env.cmds.sent == []


def test_wrong_farm_event_does_not_touch_other_farm_devices(env):
    env.policy()
    assert decision(env.svc.handle_event(env.event(farm=OTHER))) == ["SKIPPED_NO_OPT_IN"]
    assert env.cmds.sent == []


def test_activation_duplicate_replay_and_cooldown(env):
    env.policy()
    ev = env.event()
    res = env.svc.handle_event(ev)
    assert decision(res) == ["ACTIVATED"] and env.cmds.sent == [(DEV, "alarm", 1, res[0]["onCommandId"])]
    assert decision(env.svc.handle_event(ev)) == ["DUPLICATE_IGNORED"]          # same message redelivered
    assert decision(env.svc.handle_event(json.loads(json.dumps(ev)))) == ["DUPLICATE_IGNORED"]  # replay
    env.clock[0] += timedelta(seconds=10)
    assert decision(env.svc.handle_event(env.event())) == ["SKIPPED_COOLDOWN"]
    assert len(env.cmds.sent) == 1


def test_manual_override_wins(env):
    env.policy(cooldown_seconds=0)
    with psycopg.connect(DB) as c, c.cursor() as cur:  # operator relay command just now
        cur.execute("INSERT INTO iot_device_commands (command_id, device_id, action, payload, status, created_at, updated_at, expires_at) "
                    "VALUES (%s,%s,'SET_RELAY','{}'::jsonb,'SUCCESS',%s,%s,%s)",
                    (str(uuid.uuid4()), DEV, env.clock[0], env.clock[0], env.clock[0] + timedelta(seconds=15)))
    assert decision(env.svc.handle_event(env.event())) == ["SKIPPED_MANUAL_OVERRIDE"]
    env.clock[0] += timedelta(seconds=31)
    assert decision(env.svc.handle_event(env.event())) == ["ACTIVATED"]


def test_max_duration_off_is_sent_once_and_survives_restart(env):
    env.policy(max_activation_seconds=5)
    ev = env.event()
    env.svc.handle_event(ev)
    assert env.svc.send_due_offs() == 0                    # not due yet
    env.clock[0] += timedelta(seconds=6)
    restarted = env.new_service()                         # new process after a crash/restart
    assert restarted.send_due_offs() == 1
    assert env.cmds.sent[-1][:3] == (DEV, "alarm", 0)
    assert restarted.send_due_offs() == 0                  # never twice
    assert env.audit(ev)[0][3] == env.cmds.sent[-1][3]


def test_off_failure_is_retried(env):
    env.policy(max_activation_seconds=1)
    env.svc.handle_event(env.event())
    env.clock[0] += timedelta(seconds=2)
    env.cmds.fail = True
    env.svc.send_due_offs()
    env.cmds.fail = False
    assert env.svc.send_due_offs() == 1 and env.cmds.sent[-1][2] == 0


def test_emergency_stop_disables_and_switches_off(env):
    env.policy(max_activation_seconds=600)
    env.svc.handle_event(env.event())
    out = env.svc.emergency_stop(FARM, "pytest")
    assert out == {"policiesDisabled": 1, "alarmsSwitchedOff": 1} and env.cmds.sent[-1][2] == 0
    env.clock[0] += timedelta(seconds=700)
    assert decision(env.svc.handle_event(env.event())) == ["SKIPPED_NO_OPT_IN"]


def test_policy_rejects_device_outside_farm_and_command_error_is_fail_safe(env):
    with pytest.raises(ValueError):
        env.svc.upsert_policy(Policy(OTHER, DEV, True, 5, 0, 0, 0.5), "pytest")
    env.policy(cooldown_seconds=0, manual_override_seconds=0)
    env.cmds.fail = True
    assert decision(env.svc.handle_event(env.event())) == ["SKIPPED_ERROR"]
