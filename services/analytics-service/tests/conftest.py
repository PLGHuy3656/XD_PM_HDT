import pytest


@pytest.fixture
def in_memory_olap(monkeypatch):
    """Use the demo-data repository for the explicitly offline API contract tests."""
    monkeypatch.setenv("ANALYTICS_REPOSITORY_TYPE", "memory")
