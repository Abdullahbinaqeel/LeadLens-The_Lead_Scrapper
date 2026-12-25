import json
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

import pytest

HERE = Path(__file__).parent
TMP = Path(tempfile.mkdtemp(prefix="leadlens-test-"))
sys.path[:0] = [str(HERE.parent), str(HERE)]
shutil.copy(HERE / "fake_scraper.js", TMP)

import site_server  # noqa: E402

PORT, _servers = site_server.start()
(TMP / ".fake.json").write_text(json.dumps({"port": PORT}))
# Set before the app is imported, so tests never touch the real database, keys or Google.
os.environ.update(DATA_DIR=str(TMP / "data"), DATABASE_URL="", SCRAPER_PATH=str(TMP / "fake_scraper.js"), LLM_API_KEY="",
                  PAGESPEED_API_KEY="", ALLOW_PRIVATE_HOSTS="true", RENDER_ENABLED="false", MAX_RETRIES="0",
                  HOST_MIN_INTERVAL_S="0", ALLOWED_HOSTS="testserver", RUN_WORKER="true")

HEADERS = {"X-Requested-With": "LeadLens"}
ADMIN = {"email": "admin@leadlens.test", "password": "test-only-password"}


@pytest.fixture(scope="session")
def app():
    from app.main import app
    return app


@pytest.fixture(scope="session")
def client(app):
    """Signed-in administrator. Starting the client also starts the worker."""
    from fastapi.testclient import TestClient
    with TestClient(app, headers=HEADERS) as c:
        assert c.get("/api/v1/auth/state").json()["needs_setup"] is True
        assert c.post("/api/v1/auth/setup", json=ADMIN).status_code == 201
        yield c


@pytest.fixture
def anon(app, client):
    from fastapi.testclient import TestClient
    return TestClient(app, headers=HEADERS)


def wait_for(client, rid: str, *statuses: str, timeout: float = 40) -> dict:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        r = client.get(f"/api/v1/lead-requests/{rid}").json()
        if r["status"] in statuses:
            return r
        time.sleep(0.1)
    raise AssertionError(f"still {r['status']} after {timeout}s")


def search(client, category="gyms", count=15, **extra) -> str:
    r = client.post("/api/v1/lead-requests", json={"category": category, "location": "Houston, Texas", "lead_count": count, **extra})
    assert r.status_code == 202, r.text
    return r.json()["request_id"]


@pytest.fixture(scope="session")
def done(client) -> dict:
    return wait_for(client, search(client), "Complete", "Failed")


@pytest.fixture(scope="session")
def leads(client, done) -> dict:
    items = client.get(f"/api/v1/lead-requests/{done['request_id']}/leads?size=50").json()["items"]
    return {x["business_name"]: x for x in items}
