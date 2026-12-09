"""Domain event publisher port and reference implementations for AI Service."""
from __future__ import annotations

import asyncio
import concurrent.futures
import logging
import threading
from abc import ABC, abstractmethod
from typing import Any, List, Optional, Set

from app.domain_events.envelope import DomainEvent

logger = logging.getLogger("ai_service.ports.publisher")


class DomainEventPublisher(ABC):
    """Transport-neutral domain event publisher port."""

    _loop: Optional[asyncio.AbstractEventLoop] = None
    _pending_lock: Optional[threading.Lock] = None
    _pending_futures: Optional[Set[Any]] = None

    def _ensure_pending_state(self) -> tuple[threading.Lock, Set[Any]]:
        if self._pending_lock is None:
            self._pending_lock = threading.Lock()
        if self._pending_futures is None:
            self._pending_futures = set()
        return self._pending_lock, self._pending_futures

    def _track_future(self, fut: Any, event_type: str) -> None:
        lock, pending = self._ensure_pending_state()
        with lock:
            pending.add(fut)

        def _on_done(done_fut: Any) -> None:
            with lock:
                pending.discard(done_fut)
            try:
                exc = done_fut.exception()
            except (asyncio.CancelledError, concurrent.futures.CancelledError):
                return
            except Exception:
                return
            if exc is not None:
                logger.warning(
                    "[PUBLISHER NOWAIT] Background publish failed for '%s': %s",
                    event_type,
                    exc,
                )

        fut.add_done_callback(_on_done)

    def bind_loop(self, loop: Optional[asyncio.AbstractEventLoop] = None) -> None:
        """Binds the owner asyncio event loop for thread-safe publish_nowait() calls."""
        if loop is not None:
            self._loop = loop
            return
        try:
            self._loop = asyncio.get_running_loop()
        except RuntimeError:
            self._loop = None

    async def drain_pending(self, timeout: float = 2.0) -> None:
        """Waits briefly for in-flight publish_nowait tasks before shutdown."""
        if not self._pending_futures or self._pending_lock is None:
            return
        with self._pending_lock:
            snapshot = list(self._pending_futures)
        if not snapshot:
            return
        awaitables = [
            asyncio.wrap_future(f) if isinstance(f, concurrent.futures.Future) else f
            for f in snapshot
        ]
        try:
            await asyncio.wait_for(
                asyncio.gather(*awaitables, return_exceptions=True),
                timeout=timeout,
            )
        except asyncio.TimeoutError:
            logger.warning(
                "[PUBLISHER SHUTDOWN] Timed out waiting for %d pending publish task(s)",
                len(snapshot),
            )

    @abstractmethod
    async def publish(self, event: DomainEvent) -> None:
        """Asynchronously publishes a canonical DomainEvent to the message exchange."""
        raise NotImplementedError

    def publish_nowait(self, event: DomainEvent) -> None:
        """Synchronous bridge for pipeline callbacks and synchronous callers.

        Schedules the async publish coroutine on the running event loop, or
        thread-safely onto the bound main event loop when called from a
        synchronous worker thread.
        """
        try:
            loop = asyncio.get_running_loop()
            task = loop.create_task(self.publish(event))
            self._track_future(task, event.event_type)
            return
        except RuntimeError:
            pass

        target_loop = self._loop
        if target_loop is not None and not target_loop.is_closed() and target_loop.is_running():
            try:
                fut = asyncio.run_coroutine_threadsafe(self.publish(event), target_loop)
                self._track_future(fut, event.event_type)
                return
            except Exception as exc:
                logger.warning(
                    "[PUBLISHER NOWAIT] Could not schedule event publish on bound loop for '%s': %s",
                    event.event_type,
                    exc,
                )
                return

        try:
            asyncio.run(self.publish(event))
        except Exception as exc:
            logger.warning(
                "[PUBLISHER NOWAIT] Could not run event publish synchronously for '%s': %s",
                event.event_type,
                exc,
            )


class NoOpDomainEventPublisher(DomainEventPublisher):
    """No-op publisher for unit testing and RabbitMQ-disabled operation."""

    async def publish(self, event: DomainEvent) -> None:
        logger.debug("[NOOP PUBLISHER] Discarded event '%s' (RabbitMQ disabled)", event.event_type)

    def publish_nowait(self, event: DomainEvent) -> None:
        logger.debug("[NOOP PUBLISHER NOWAIT] Discarded event '%s' (RabbitMQ disabled)", event.event_type)


class InMemoryDomainEventPublisher(DomainEventPublisher):
    """In-memory event publisher that records published events for deterministic testing."""

    def __init__(self) -> None:
        self.published_events: List[DomainEvent] = []

    async def publish(self, event: DomainEvent) -> None:
        self.published_events.append(event)
        logger.debug(
            "[IN-MEMORY PUBLISHER] Recorded event '%s' (total=%d)",
            event.event_type,
            len(self.published_events),
        )

    def clear(self) -> None:
        self.published_events.clear()


noop_domain_event_publisher = NoOpDomainEventPublisher()

__all__ = [
    "DomainEventPublisher",
    "InMemoryDomainEventPublisher",
    "NoOpDomainEventPublisher",
    "noop_domain_event_publisher",
]
