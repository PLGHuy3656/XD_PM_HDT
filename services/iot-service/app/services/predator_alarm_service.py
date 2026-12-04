"""INT05-R3 FR-ALT-07 / BR-09: predator event -> safe, opt-in alarm command through the normal command lifecycle.

Safety contract (audit/INT05_R3_PREDATOR_IOT_SAFETY_CONTRACT.md), enforced in this order, every step audited:
  1. Global kill switch PREDATOR_ALARM_AUTOMATION_ENABLED (default false) -> SKIPPED_AUTOMATION_DISABLED
  2. Valid V1 envelope with farmId; demo sources never actuate          -> REJECTED_INVALID_EVENT / SKIPPED_DEMO_SOURCE
  3. Explicit per farm+device opt-in (policy.enabled)                   -> SKIPPED_NO_OPT_IN
  4. Device allowlist PREDATOR_ALARM_DEVICE_ALLOWLIST (default empty)   -> SKIPPED_NOT_ALLOWLISTED
  5. Device really belongs to the event's farm (Management metadata)    -> SKIPPED_DEVICE_FARM_MISMATCH / _UNKNOWN
  6. confidence >= policy.min_confidence                                -> SKIPPED_LOW_CONFIDENCE
  7. Duplicate / replayed event (UNIQUE source_event_id + device)       -> no second row, no command
  8. Cooldown since the last activation                                 -> SKIPPED_COOLDOWN
  9. Manual override: a recent operator relay command wins              -> SKIPPED_MANUAL_OVERRIDE
 10. Device must be ONLINE (no queued actuation for offline devices)    -> SKIPPED_DEVICE_OFFLINE
 11. SET_RELAY alarm=1 via DeviceCommandService (15 s ACK/TIMEOUT)      -> ACTIVATED
 12. Automatic OFF after policy.max_activation_seconds (persisted, so a restart still sends it)
Any unexpected error is audited as SKIPPED_ERROR and never actuates (fail-safe).
"""
from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

logger = logging.getLogger(__name__)

DEMO_SOURCES = {"DEMO_VIDEO", "SAMPLE_15S", "UPLOADED_VIDEO"}
_AUDIT_COLS = ("id, source_event_id, farm_id, device_id, decision, reason, confidence, on_command_id, "
               "off_command_id, off_due_at, off_sent_at, created_at")


@dataclass
class Policy:
    farm_id: str
    device_id: str
    enabled: bool
    max_activation_seconds: int
    cooldown_seconds: int
    manual_override_seconds: int
    min_confidence: float


def automation_enabled() -> bool:
    return os.getenv("PREDATOR_ALARM_AUTOMATION_ENABLED", "false").strip().lower() == "true"


def device_allowlist() -> set[str]:
    return {d.strip() for d in os.getenv("PREDATOR_ALARM_DEVICE_ALLOWLIST", "").split(",") if d.strip()}


class PredatorAlarmService:
    def __init__(self, command_service: Any, presence_service: Any, resolver: Any,
                 connection_factory: Callable | None = None, now: Callable[[], datetime] | None = None):
        self.commands = command_service
        self.presence = presence_service
        self.resolver = resolver
        self._conn = connection_factory
        self._now = now or (lambda: datetime.now(timezone.utc))

    def _connect(self):
        if self._conn is not None:
            return self._conn()
        from app.database import get_connection
        return get_connection()

    # ---------------------------------------------------------------- audit helpers
    def _audit(self, event_id: str, farm_id: str | None, device_id: str, decision: str, reason: str,
               confidence: float | None = None) -> bool:
        """Insert one audit row; False if (event, device) was already decided (duplicate/replay)."""
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                "INSERT INTO predator_alarm_audit (source_event_id, farm_id, device_id, decision, reason, confidence) "
                "VALUES (%s,%s,%s,%s,%s,%s) ON CONFLICT (source_event_id, device_id) DO NOTHING RETURNING id",
                (event_id, farm_id, device_id, decision, reason, confidence),
            )
            row = cur.fetchone()
            conn.commit()
            return row is not None

    def _set_decision(self, event_id: str, device_id: str, decision: str, reason: str, **cols: Any) -> None:
        sets = ", ".join([f"{k}=%s" for k in cols] + ["decision=%s", "reason=%s", "updated_at=NOW()"])
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(f"UPDATE predator_alarm_audit SET {sets} WHERE source_event_id=%s AND device_id=%s",
                        (*cols.values(), decision, reason, event_id, device_id))
            conn.commit()

    # ---------------------------------------------------------------- policies
    def upsert_policy(self, p: Policy, actor: str | None) -> Policy:
        loc = self.resolver.resolve(p.device_id)
        if loc is None or str(loc.farm_id) != str(p.farm_id):
            raise ValueError("device is unknown or does not belong to this farm")
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                """INSERT INTO predator_alarm_policies (farm_id, device_id, enabled, max_activation_seconds,
                       cooldown_seconds, manual_override_seconds, min_confidence, updated_by, updated_at)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,NOW())
                   ON CONFLICT (farm_id, device_id) DO UPDATE SET enabled=EXCLUDED.enabled,
                       max_activation_seconds=EXCLUDED.max_activation_seconds, cooldown_seconds=EXCLUDED.cooldown_seconds,
                       manual_override_seconds=EXCLUDED.manual_override_seconds, min_confidence=EXCLUDED.min_confidence,
                       updated_by=EXCLUDED.updated_by, updated_at=NOW()""",
                (p.farm_id, p.device_id, p.enabled, p.max_activation_seconds, p.cooldown_seconds,
                 p.manual_override_seconds, p.min_confidence, actor),
            )
            conn.commit()
        return p

    def list_policies(self, farm_id: str | None = None) -> list[dict]:
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute("SELECT farm_id, device_id, enabled, max_activation_seconds, cooldown_seconds, "
                        "manual_override_seconds, min_confidence, updated_by, updated_at FROM predator_alarm_policies "
                        "WHERE (%s::text IS NULL OR farm_id=%s) ORDER BY farm_id, device_id", (farm_id, farm_id))
            keys = ["farmId", "deviceId", "enabled", "maxActivationSeconds", "cooldownSeconds",
                    "manualOverrideSeconds", "minConfidence", "updatedBy", "updatedAt"]
            return [dict(zip(keys, r)) for r in cur.fetchall()]

    def _enabled_policies(self, farm_id: str) -> list[Policy]:
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute("SELECT farm_id, device_id, enabled, max_activation_seconds, cooldown_seconds, "
                        "manual_override_seconds, min_confidence FROM predator_alarm_policies "
                        "WHERE farm_id=%s AND enabled ORDER BY device_id", (farm_id,))
            return [Policy(*r) for r in cur.fetchall()]

    # ---------------------------------------------------------------- event handling
    def handle_event(self, event: dict) -> list[dict]:
        event_id = str(event.get("eventId") or "").strip()
        payload = event.get("payload") if isinstance(event.get("payload"), dict) else {}
        farm_id = str(payload.get("farmId") or payload.get("farm_id") or "").strip() or None
        if not event_id or event.get("eventVersion") != "1.0" or event.get("eventType") != "ai.predator.detected" or not farm_id:
            if event_id:
                self._audit(event_id, farm_id, "*", "REJECTED_INVALID_EVENT", "invalid V1 predator envelope or missing farmId")
            return [{"deviceId": "*", "decision": "REJECTED_INVALID_EVENT"}]
        if not automation_enabled():
            self._audit(event_id, farm_id, "*", "SKIPPED_AUTOMATION_DISABLED", "global kill switch is off")
            return [{"deviceId": "*", "decision": "SKIPPED_AUTOMATION_DISABLED"}]
        source = str(payload.get("sourceMode") or "").upper()
        if source in DEMO_SOURCES or payload.get("isDemo") is True:
            self._audit(event_id, farm_id, "*", "SKIPPED_DEMO_SOURCE", f"demo source {source or 'isDemo'} never actuates")
            return [{"deviceId": "*", "decision": "SKIPPED_DEMO_SOURCE"}]
        policies = self._enabled_policies(farm_id)
        if not policies:
            self._audit(event_id, farm_id, "*", "SKIPPED_NO_OPT_IN", "no enabled policy for this farm")
            return [{"deviceId": "*", "decision": "SKIPPED_NO_OPT_IN"}]
        try:
            confidence = float(payload.get("confidence")) if payload.get("confidence") is not None else None
        except (TypeError, ValueError):
            confidence = None
        return [self._decide_for_device(event_id, farm_id, p, confidence) for p in policies]

    def _decide_for_device(self, event_id: str, farm_id: str, p: Policy, confidence: float | None) -> dict:
        def result(decision: str, **extra: Any) -> dict:
            return {"deviceId": p.device_id, "decision": decision, **extra}

        if not self._audit(event_id, farm_id, p.device_id, "PENDING", "evaluating", confidence):
            return result("DUPLICATE_IGNORED")
        try:
            if p.device_id not in device_allowlist():
                self._set_decision(event_id, p.device_id, "SKIPPED_NOT_ALLOWLISTED", "device not in PREDATOR_ALARM_DEVICE_ALLOWLIST")
                return result("SKIPPED_NOT_ALLOWLISTED")
            loc = self.resolver.resolve(p.device_id)
            if loc is None:
                self._set_decision(event_id, p.device_id, "SKIPPED_DEVICE_UNKNOWN", "device metadata not resolvable")
                return result("SKIPPED_DEVICE_UNKNOWN")
            if str(loc.farm_id) != farm_id:
                self._set_decision(event_id, p.device_id, "SKIPPED_DEVICE_FARM_MISMATCH", f"device belongs to {loc.farm_id}")
                return result("SKIPPED_DEVICE_FARM_MISMATCH")
            if confidence is None or confidence < p.min_confidence:
                self._set_decision(event_id, p.device_id, "SKIPPED_LOW_CONFIDENCE", f"confidence {confidence} < {p.min_confidence}")
                return result("SKIPPED_LOW_CONFIDENCE")
            now = self._now()
            with self._connect() as conn, conn.cursor() as cur:
                cur.execute("SELECT max(created_at) FROM predator_alarm_audit WHERE device_id=%s AND decision='ACTIVATED' "
                            "AND source_event_id<>%s", (p.device_id, event_id))
                last_activation = cur.fetchone()[0]
                cur.execute(
                    """SELECT max(c.created_at) FROM iot_device_commands c
                       WHERE c.device_id=%s AND c.action='SET_RELAY'
                         AND c.command_id::text NOT IN (
                             SELECT on_command_id FROM predator_alarm_audit WHERE device_id=%s AND on_command_id IS NOT NULL
                             UNION SELECT off_command_id FROM predator_alarm_audit WHERE device_id=%s AND off_command_id IS NOT NULL)""",
                    (p.device_id, p.device_id, p.device_id))
                last_manual = cur.fetchone()[0]
            if last_activation and now - last_activation < timedelta(seconds=p.cooldown_seconds):
                self._set_decision(event_id, p.device_id, "SKIPPED_COOLDOWN", f"last activation {last_activation.isoformat()}")
                return result("SKIPPED_COOLDOWN")
            if last_manual and now - last_manual < timedelta(seconds=p.manual_override_seconds):
                self._set_decision(event_id, p.device_id, "SKIPPED_MANUAL_OVERRIDE", f"operator command at {last_manual.isoformat()}")
                return result("SKIPPED_MANUAL_OVERRIDE")
            presence = self.presence.get_presence(p.device_id)
            if presence is None or getattr(presence, "status", None) != "ONLINE":
                self._set_decision(event_id, p.device_id, "SKIPPED_DEVICE_OFFLINE", f"presence {getattr(presence, 'status', None)}")
                return result("SKIPPED_DEVICE_OFFLINE")
            cmd = self.commands.send_set_relay_command(p.device_id, "alarm", 1)
            off_due = now + timedelta(seconds=p.max_activation_seconds)
            self._set_decision(event_id, p.device_id, "ACTIVATED", "alarm ON sent",
                               on_command_id=str(cmd.command_id), off_due_at=off_due)
            logger.warning("[PREDATOR ALARM] ACTIVATED device=%s event=%s command=%s off_due=%s",
                           p.device_id, event_id, cmd.command_id, off_due.isoformat())
            return result("ACTIVATED", onCommandId=str(cmd.command_id), offDueAt=off_due.isoformat())
        except Exception as exc:  # fail-safe: audit and never actuate on error
            logger.exception("[PREDATOR ALARM] error deciding device=%s event=%s", p.device_id, event_id)
            self._set_decision(event_id, p.device_id, "SKIPPED_ERROR", str(exc)[:500])
            return result("SKIPPED_ERROR")

    # ---------------------------------------------------------------- OFF scheduling, emergency stop
    def send_due_offs(self) -> int:
        """Send the OFF for every activation past its max duration (also catches up after a restart)."""
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute("SELECT source_event_id, device_id FROM predator_alarm_audit "
                        "WHERE off_sent_at IS NULL AND off_due_at IS NOT NULL AND off_due_at <= %s", (self._now(),))
            due = cur.fetchall()
        for event_id, device_id in due:
            self._send_off(event_id, device_id, "max activation duration reached")
        return len(due)

    def _send_off(self, event_id: str, device_id: str, why: str) -> None:
        try:
            cmd = self.commands.send_set_relay_command(device_id, "alarm", 0)
            off_id = str(cmd.command_id)
        except Exception as exc:  # keep the row due so the sweeper retries the OFF
            logger.error("[PREDATOR ALARM] OFF failed device=%s event=%s: %s", device_id, event_id, exc)
            return
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute("UPDATE predator_alarm_audit SET off_command_id=%s, off_sent_at=NOW(), reason=reason || %s, "
                        "updated_at=NOW() WHERE source_event_id=%s AND device_id=%s",
                        (off_id, f"; OFF: {why}", event_id, device_id))
            conn.commit()

    def emergency_stop(self, farm_id: str | None, actor: str | None) -> dict:
        """Disable automation policies (one farm or all) and immediately switch active alarms OFF."""
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute("UPDATE predator_alarm_policies SET enabled=FALSE, updated_by=%s, updated_at=NOW() "
                        "WHERE enabled AND (%s::text IS NULL OR farm_id=%s)", (actor, farm_id, farm_id))
            disabled = cur.rowcount
            cur.execute("SELECT source_event_id, device_id FROM predator_alarm_audit WHERE off_sent_at IS NULL "
                        "AND off_due_at IS NOT NULL AND (%s::text IS NULL OR farm_id=%s)", (farm_id, farm_id))
            active = cur.fetchall()
            conn.commit()
        for event_id, device_id in active:
            self._send_off(event_id, device_id, f"emergency stop by {actor}")
        return {"policiesDisabled": disabled, "alarmsSwitchedOff": len(active)}

    def list_audit(self, farm_id: str | None, limit: int = 50) -> list[dict]:
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(
                f"""SELECT {', '.join('a.' + c.strip() for c in _AUDIT_COLS.split(','))}, con.status, coff.status
                    FROM predator_alarm_audit a
                    LEFT JOIN iot_device_commands con ON con.command_id::text = a.on_command_id
                    LEFT JOIN iot_device_commands coff ON coff.command_id::text = a.off_command_id
                    WHERE (%s::text IS NULL OR a.farm_id=%s) ORDER BY a.id DESC LIMIT %s""",
                (farm_id, farm_id, limit))
            keys = ["id", "sourceEventId", "farmId", "deviceId", "decision", "reason", "confidence", "onCommandId",
                    "offCommandId", "offDueAt", "offSentAt", "createdAt", "onCommandStatus", "offCommandStatus"]
            return [dict(zip(keys, r)) for r in cur.fetchall()]


_singleton: PredatorAlarmService | None = None


def get_predator_alarm_service() -> PredatorAlarmService:
    global _singleton
    if _singleton is None:
        from app.domain_events.metadata_resolver import default_metadata_resolver
        from app.services.command_service import command_service
        from app.services.presence_service import presence_service

        _singleton = PredatorAlarmService(command_service, presence_service, default_metadata_resolver)
    return _singleton
