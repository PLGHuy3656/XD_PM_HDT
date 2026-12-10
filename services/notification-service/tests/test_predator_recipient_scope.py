"""Regression tests ensuring AI predator threats notify Farm Owner only (not Technicians)."""
from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, MagicMock, patch

from app import consumer


OWNER_ID = "d632d08d-2a47-46f0-8798-83fd733024c3"
TECH_ID = "15e6f30f-350a-4c66-b4be-e22ab03b85dc"
FARM_ID = "a18d8eee-cb1a-4b00-b375-d505eb8128d7"


def _mock_management_recipients():
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "farm_id": FARM_ID,
        "owner_id": OWNER_ID,
        "technician_ids": [TECH_ID],
        "recipient_user_ids": [OWNER_ID, TECH_ID],
    }
    mock_client = AsyncMock()
    mock_client.__aenter__.return_value.get = AsyncMock(return_value=mock_resp)
    return mock_client


def test_predator_event_excludes_technician():
    event = {
        "eventId": "evt-predator-owner-only-1",
        "eventType": "ai.predator.detected",
        "eventVersion": "1.0",
        "producer": "ai-service",
        "occurredAt": "2026-12-08T12:00:00Z",
        "payload": {
            "farmId": FARM_ID,
            "zoneId": "7122bcb8-9ce9-46bc-a640-a1060788b809",
            "cameraId": "CAM-01",
            "predatorClass": "rat",
            "confidence": 0.92,
        },
    }

    with (
        patch.object(consumer.httpx, "AsyncClient", return_value=_mock_management_recipients()),
        patch.object(consumer, "enrich_location", new=AsyncMock(side_effect=lambda _t, p: p)),
    ):
        adapted = asyncio.run(consumer.adapt_incoming_event(event))

    assert adapted is not None
    assert adapted["recipient_user_ids"] == [OWNER_ID]
    assert TECH_ID not in adapted["recipient_user_ids"]


def test_iot_technical_event_still_notifies_owner_and_technician():
    event = {
        "eventId": "evt-iot-offline-1",
        "eventType": "iot.device.offline",
        "eventVersion": "1.0",
        "producer": "iot-service",
        "occurredAt": "2026-12-08T12:00:00Z",
        "payload": {
            "farmId": FARM_ID,
            "deviceId": "SWC-DEMO-NODE-001",
        },
    }

    with (
        patch.object(consumer.httpx, "AsyncClient", return_value=_mock_management_recipients()),
        patch.object(consumer, "enrich_location", new=AsyncMock(side_effect=lambda _t, p: p)),
    ):
        adapted = asyncio.run(consumer.adapt_incoming_event(event))

    assert adapted is not None
    assert adapted["recipient_user_ids"] == [OWNER_ID, TECH_ID]
