"""Security regression tests: fail-closed auth, zero localhost bypass, WS Origin & rate limit."""

import importlib
import os
import sys

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "webapp", "backend", "app"))


@pytest.fixture(scope="module")
def sec_client(tmp_path_factory):
    auth_file = tmp_path_factory.mktemp("sec_auth") / "auth.json"
    os.environ["VM_AUTH_FILE"] = str(auth_file)
    os.environ["VM_AUTH_PASSWORD"] = "MyUltraSecret99!"  # noqa: S105
    os.environ["VM_MCP_TOKEN"] = "mcp-secret-token-xyz"  # noqa: S105
    import auth as auth_mod
    import main as webapp

    importlib.reload(auth_mod)
    webapp._AUTH_SETTINGS = auth_mod.load_or_init_auth_settings()
    with TestClient(webapp.app) as tc:
        yield tc


def test_health_is_public(sec_client):
    r = sec_client.get("/api/v1/health")
    assert r.status_code == 200


@pytest.mark.parametrize("path", ["/api/v1/vms", "/api/v1/host/info", "/docs", "/openapi.json", "/mcp"])
def test_protected_routes_reject_localhost_without_auth(sec_client, path):
    r = sec_client.get(path, headers={"X-Forwarded-For": "127.0.0.1"})
    assert r.status_code == 401


def test_auth_status_unauthenticated(sec_client):
    r = sec_client.get("/api/v1/auth/status", headers={"X-Forwarded-For": "127.0.0.1"})
    assert r.status_code == 200
    data = r.json()
    assert data["authenticated"] is False
    assert data["whitelisted"] is False


def test_websockets_reject_unauthenticated_and_bad_origin(sec_client):
    for ws_path in ("/api/v1/vms/demo/vnc", "/api/v1/vms/demo/ssh"):
        with pytest.raises(WebSocketDisconnect):
            with sec_client.websocket_connect(ws_path):
                pass
        with pytest.raises(WebSocketDisconnect):
            with sec_client.websocket_connect(ws_path, headers={"Origin": "https://evil.example"}):
                pass


def test_mcp_accepts_bearer_token(sec_client):
    # /mcp with valid Bearer MCP token should pass auth middleware (not 401)
    r = sec_client.get("/mcp", headers={"Authorization": "Bearer mcp-secret-token-xyz"})
    assert r.status_code != 401


def test_login_logout_and_rate_limit(sec_client):
    # 5 failed attempts from same IP -> 6th returns 429
    hdrs = {"X-Forwarded-For": "10.99.99.99"}
    for _ in range(5):
        r = sec_client.post("/api/v1/auth/login", json={"username": "admin", "password": "wrong"}, headers=hdrs)
        assert r.status_code == 401
    r = sec_client.post("/api/v1/auth/login", json={"username": "admin", "password": "wrong"}, headers=hdrs)
    assert r.status_code == 429

    # Valid login from another IP works, grants access, then logout revokes it
    r = sec_client.post(
        "/api/v1/auth/login",
        json={"username": "admin", "password": "MyUltraSecret99!"},
        headers={"X-Forwarded-For": "10.99.99.100"},
    )
    assert r.status_code == 200
    assert sec_client.get("/api/v1/auth/status").json()["authenticated"] is True
    assert sec_client.post("/api/v1/auth/logout").status_code == 200
    assert sec_client.get("/api/v1/auth/status").json()["authenticated"] is False
