"""INT05-R4: JWTs passed as ?token= (frame.jpg / WebSocket) must be redacted from uvicorn logs."""
import logging

from app.main import RedactTokenQueryFilter

JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.sig"


def _render(msg, args):
    record = logging.LogRecord("uvicorn.access", logging.INFO, __file__, 1, msg, args, None)
    RedactTokenQueryFilter().filter(record)
    return record.getMessage()


def test_access_log_token_is_redacted():
    out = _render('%s - "%s %s HTTP/%s" %d', ("1.2.3.4:5", "GET", f"/api/v1/ai/cameras/CAM-01/frame.jpg?token={JWT}&x=1", "1.1", 200))
    assert JWT not in out and "token=[REDACTED]&x=1" in out


def test_websocket_log_token_is_redacted_and_other_lines_untouched():
    assert JWT not in _render('%s - "WebSocket %s" %s', ("1.2.3.4:5", f"/ws/telemetry?token={JWT}", 403))
    assert _render("GET /api/farms %s", (200,)) == "GET /api/farms 200"


def test_filter_is_installed_on_uvicorn_loggers():
    for name in ("uvicorn.access", "uvicorn.error"):
        assert any(isinstance(f, RedactTokenQueryFilter) for f in logging.getLogger(name).filters)
