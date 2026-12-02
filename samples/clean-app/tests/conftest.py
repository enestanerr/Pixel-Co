import secrets

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.deps import get_current_user, limiter
from app.main import app

SIGNED_IN_USER = {"id": "0f6c3a52-1d7e-4a8b-9c2d-3e4f5a6b7c8d", "email": "ada@example.test"}


@pytest.fixture(autouse=True)
def settings(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://postgres@127.0.0.1:54322/postgres")
    monkeypatch.setenv("JWT_SECRET", secrets.token_hex(32))
    get_settings.cache_clear()
    limiter.reset()
    yield
    get_settings.cache_clear()


@pytest.fixture()
def client():
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture()
def signed_in(client):
    app.dependency_overrides[get_current_user] = lambda: SIGNED_IN_USER
    return client
