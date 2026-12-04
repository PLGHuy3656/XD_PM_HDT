"""RabbitMQ consumer for ai.predator.detected -> PredatorAlarmService (daemon thread, pika, manual ack).

Own durable queue bound to the existing swiftlet.domain.events exchange (no second event bus). Malformed JSON is
rejected without requeue; a decision is always audited before the message is acknowledged.
"""
from __future__ import annotations

import json
import logging
import os
import threading
import time

logger = logging.getLogger(__name__)
QUEUE = "swiftletcare.iot.predator-alarm"
ROUTING_KEY = "ai.predator.detected"


class PredatorAlarmConsumer:
    def __init__(self, service):
        self.service = service
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        self._thread = threading.Thread(target=self._run, name="predator-alarm-consumer", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def _on_message(self, ch, method, _props, body) -> None:
        try:
            event = json.loads(body)
            if not isinstance(event, dict):
                raise ValueError("event is not a JSON object")
        except ValueError as exc:
            logger.warning("[PREDATOR ALARM] rejecting malformed message: %s", exc)
            ch.basic_nack(delivery_tag=method.delivery_tag, requeue=False)
            return
        decisions = self.service.handle_event(event)
        logger.info("[PREDATOR ALARM] event=%s decisions=%s", event.get("eventId"), decisions)
        ch.basic_ack(delivery_tag=method.delivery_tag)

    def _run(self) -> None:
        import pika

        params = pika.ConnectionParameters(
            host=os.getenv("RABBITMQ_HOST", "127.0.0.1"),
            port=int(os.getenv("RABBITMQ_PORT", "5672")),
            credentials=pika.PlainCredentials(os.getenv("RABBITMQ_USER", "swiftlet"), os.getenv("RABBITMQ_PASSWORD", "")),
            heartbeat=30,
        )
        exchange = os.getenv("EVENT_EXCHANGE", "swiftlet.domain.events")
        while not self._stop.is_set():
            try:
                conn = pika.BlockingConnection(params)
                ch = conn.channel()
                ch.exchange_declare(exchange=exchange, exchange_type="topic", durable=True)
                ch.queue_declare(queue=QUEUE, durable=True)
                ch.queue_bind(queue=QUEUE, exchange=exchange, routing_key=ROUTING_KEY)
                ch.basic_qos(prefetch_count=1)
                ch.basic_consume(queue=QUEUE, on_message_callback=self._on_message)
                logger.info("[PREDATOR ALARM] consuming %s from %s", ROUTING_KEY, exchange)
                while not self._stop.is_set():
                    conn.process_data_events(time_limit=1)
                conn.close()
            except Exception as exc:  # reconnect with backoff
                logger.warning("[PREDATOR ALARM] consumer connection lost: %s; retrying in 5 s", exc)
                self._stop.wait(5)
