"""Database connection pool and migration lifecycle manager for AI Service (`ai_db`)."""
from __future__ import annotations

from contextlib import contextmanager
import logging
import os
import threading
from typing import Iterator

import psycopg
from psycopg_pool import ConnectionPool

from app.config import settings

logger = logging.getLogger("ai_service.database")

_pool_lock = threading.Lock()
_pools: dict[str, ConnectionPool] = {}


def get_database_url(override_url: str | None = None) -> str:
    """Resolves the target AI PostgreSQL connection URL."""
    url = override_url if override_url is not None else (os.getenv("AI_DATABASE_URL") or settings.ai_database_url)
    if not url:
        raise ValueError("AI_DATABASE_URL is not configured")
    return url


def init_pool(
    database_url: str | None = None,
    min_size: int | None = None,
    max_size: int | None = None,
) -> ConnectionPool:
    """Initializes (or returns existing) bounded thread-safe ConnectionPool for `ai_db`."""
    url = get_database_url(database_url)
    eff_min = max(1, int(min_size if min_size is not None else settings.ai_db_pool_min_size))
    eff_max = max(eff_min, int(max_size if max_size is not None else settings.ai_db_pool_max_size))
    with _pool_lock:
        pool = _pools.get(url)
        if pool is not None and not pool.closed:
            return pool
        pool = ConnectionPool(
            conninfo=url,
            min_size=eff_min,
            max_size=eff_max,
            timeout=5.0,
            kwargs={"connect_timeout": 5},
            open=True,
        )
        _pools[url] = pool
        return pool


def close_pool(database_url: str | None = None) -> None:
    """Closes one or all active AI database pools cleanly."""
    with _pool_lock:
        if database_url is not None:
            pool = _pools.pop(database_url, None)
            if pool is not None and not pool.closed:
                pool.close()
            return
        for pool in list(_pools.values()):
            if not pool.closed:
                pool.close()
        _pools.clear()


@contextmanager
def get_connection(database_url: str | None = None, connect_timeout: int = 5) -> Iterator[psycopg.Connection]:
    """Borrows a pooled PostgreSQL connection to `ai_db`."""
    url = get_database_url(database_url)
    pool = init_pool(url)
    with pool.connection(timeout=float(connect_timeout)) as conn:
        yield conn


def check_database_health(database_url: str | None = None) -> bool:
    """Fast connectivity probe (<=2s) for `/health` / runtime diagnostics."""
    try:
        url = get_database_url(database_url)
        with psycopg.connect(url, connect_timeout=2) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
                return cur.fetchone() is not None
    except Exception as exc:
        logger.warning("[AI DB HEALTH WARNING] %s", exc)
        return False


def run_migrations(database_url: str | None = None) -> list[str]:
    """Apply SQL migrations idempotently to `ai_db`."""
    from database.apply_migrations import apply_migrations

    return apply_migrations(database_url=get_database_url(database_url))


__all__ = [
    "check_database_health",
    "close_pool",
    "get_connection",
    "get_database_url",
    "init_pool",
    "run_migrations",
]
