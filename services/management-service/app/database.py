from contextlib import ExitStack, contextmanager
from contextvars import ContextVar
from functools import wraps

import psycopg

from app.config import settings


def get_connection():
    if not settings.database_url:
        raise RuntimeError(
            "DATABASE_URL is missing in the .env file"
        )

    return psycopg.connect(
        settings.database_url,
        connect_timeout=8,
    )

# FastAPI executes each synchronous handler in one worker thread. Only repositories
# using operation_connection participate; independent queries keep their lifecycle.
_operation = ContextVar("management_operation", default=None)


def in_atomic_operation() -> bool:
    return _operation.get() is not None


def atomic_operation(handler):
    @wraps(handler)
    def run(*args, **kwargs):
        if in_atomic_operation():
            return handler(*args, **kwargs)
        state = {"connection": None, "on_commit": set()}
        with ExitStack() as stack:
            state["stack"] = stack
            token = _operation.set(state)
            try:
                result = handler(*args, **kwargs)
            finally:
                _operation.reset(token)
        for callback in state["on_commit"]:
            callback()
        return result

    return run


@contextmanager
def operation_connection(connect=get_connection):
    """Join the operation with a savepoint, or use a standalone connection."""
    state = _operation.get()
    if state is None:
        with connect() as conn:
            yield conn
        return
    if state["connection"] is None:
        conn = state["stack"].enter_context(connect())
        state["stack"].enter_context(conn.transaction())
        state["connection"] = conn
    conn = state["connection"]
    with conn.transaction():
        yield conn


def after_commit(callback):
    state = _operation.get()
    if state is None:
        callback()
    else:
        state["on_commit"].add(callback)
