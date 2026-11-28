import os
import tempfile
from datetime import datetime

# Must be set before the app is imported: isolated SQLite DB, no real LLM calls.
_tmp = tempfile.mkdtemp(prefix="aayumitra-test-")
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["GEMINI_API_KEY"] = ""
os.environ["DEMO_MODE"] = "true"
os.environ["JWT_SECRET"] = "test-secret-that-is-at-least-32-bytes-long"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import timeutil  # noqa: E402
from app.database import Base, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.security import _failed  # noqa: E402

# Saturday 28 Nov, 8:15 AM — the moment shown in the design mockups.
MOCKUP_NOW = datetime(2026, 11, 28, 8, 15)


@pytest.fixture
def clock(monkeypatch):
    """Controllable 'now' for dose status tests. clock.set(datetime) to move time."""

    class Clock:
        now = MOCKUP_NOW

        def set(self, value: datetime):
            self.now = value

    c = Clock()
    monkeypatch.setattr(timeutil, "now_local", lambda: c.now)
    return c


@pytest.fixture
def client(clock):
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    _failed.clear()
    with TestClient(app) as c:
        yield c


@pytest.fixture
def seeded(client):
    data = client.post("/demo/seed").json()
    return data["user"]["id"]


@pytest.fixture
def unlock(client):
    def _unlock(user_id: str, pin: str = "1234") -> dict:
        r = client.post(f"/users/{user_id}/unlock", json={"pin": pin})
        assert r.status_code == 200, r.text
        return {"Authorization": f"Bearer {r.json()['token']}"}

    return _unlock
