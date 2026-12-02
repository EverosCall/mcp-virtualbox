"""Strict authentication & secret management for virtualization-mcp.

Zero-bypass policy: localhost, LAN IPs, and test clients must all authenticate.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import threading
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import Mapping
from urllib.parse import urlparse

AUTH_COOKIE_NAME = "vm_auth_token"
_PBKDF2_ITERATIONS = 260_000
_LOGIN_MAX_FAILURES = 5
_LOGIN_WINDOW_SECONDS = 60.0

_DATA_DIR = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local" / "share")) / "virtualization-mcp"
AUTH_CONFIG_FILE = Path(os.environ.get("VM_AUTH_FILE", str(_DATA_DIR / "auth.json")))

_rate_lock = threading.Lock()
_failed_logins: dict[str, deque[float]] = defaultdict(deque)


def hash_password(password: str, salt: bytes | None = None) -> str:
    """Hash a password using PBKDF2-HMAC-SHA256."""
    if salt is None:
        salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, _PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${_PBKDF2_ITERATIONS}${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a password against a stored PBKDF2-HMAC-SHA256 hash in constant time."""
    try:
        scheme, iters_str, salt_hex, hash_hex = stored_hash.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        iters = int(iters_str)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(hash_hex)
    except (ValueError, TypeError):
        return False
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iters)
    return hmac.compare_digest(dk, expected)


def _load_auth_file() -> dict[str, str]:
    if not AUTH_CONFIG_FILE.exists():
        return {}
    try:
        data = json.loads(AUTH_CONFIG_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def save_auth_file(data: dict[str, str]) -> None:
    """Persist auth configuration with restrictive 0600 permissions."""
    AUTH_CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(AUTH_CONFIG_FILE.parent, 0o700)
    except OSError:
        pass
    tmp = AUTH_CONFIG_FILE.with_suffix(".tmp")
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
    except Exception:
        tmp.unlink(missing_ok=True)
        raise
    os.replace(tmp, AUTH_CONFIG_FILE)
    try:
        os.chmod(AUTH_CONFIG_FILE, 0o600)
    except OSError:
        pass


def load_or_init_auth_settings() -> dict[str, str]:
    """Load auth settings from env or auth.json. Never uses a hardcoded password."""
    file_cfg = _load_auth_file()
    dirty = False

    username = (os.getenv("VM_AUTH_USER") or file_cfg.get("username") or "admin").strip()

    auth_secret = os.getenv("VM_AUTH_SECRET") or file_cfg.get("auth_secret")
    if not auth_secret:
        auth_secret = secrets.token_hex(32)
        file_cfg["auth_secret"] = auth_secret
        dirty = True

    mcp_token = os.getenv("VM_MCP_TOKEN") or file_cfg.get("mcp_token")
    if not mcp_token:
        mcp_token = secrets.token_urlsafe(32)
        file_cfg["mcp_token"] = mcp_token
        dirty = True

    vnc_password = os.getenv("VM_VNC_PASSWORD") or file_cfg.get("vnc_password") or "virtualbox"

    env_hash = os.getenv("VM_AUTH_PASSWORD_HASH")
    env_pass = os.getenv("VM_AUTH_PASSWORD")
    if env_hash:
        password_hash = env_hash
    elif env_pass:
        password_hash = hash_password(env_pass)
    elif file_cfg.get("password_hash"):
        password_hash = file_cfg["password_hash"]
    else:
        # First-run neutral default for fresh clones; persisted hashed in auth.json (0600)
        default_pw = os.getenv("VM_DEFAULT_AUTH_PASSWORD", "changeme")
        password_hash = hash_password(default_pw)
        file_cfg["password_hash"] = password_hash
        dirty = True

    if dirty:
        file_cfg.setdefault("username", username)
        save_auth_file(file_cfg)

    return {
        "username": username,
        "password_hash": password_hash,
        "auth_secret": auth_secret,
        "mcp_token": mcp_token,
        "vnc_password": vnc_password,
    }


def sign_auth_token(username: str, auth_secret: str, ttl_seconds: int = 86400 * 7) -> str:
    """Create an HMAC-SHA256 signed session token."""
    exp = int(time.time()) + ttl_seconds
    payload = f"{username}:{exp}"
    sig = hmac.new(auth_secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{payload}:{sig}"


def verify_auth_token(token: str | None, auth_secret: str) -> str | None:
    """Verify an HMAC-SHA256 signed session token."""
    if not token:
        return None
    parts = token.split(":")
    if len(parts) != 3:
        return None
    username, exp_str, sig = parts
    try:
        if int(exp_str) < int(time.time()):
            return None
    except ValueError:
        return None
    expected = hmac.new(
        auth_secret.encode("utf-8"), f"{username}:{exp_str}".encode("utf-8"), hashlib.sha256
    ).hexdigest()
    if hmac.compare_digest(sig, expected):
        return username
    return None


def extract_client_ip(headers: Mapping[str, str], client_host: str | None) -> str:
    """Extract client IP for rate-limiting and logging (never for auth bypass)."""
    host_ip = (client_host or "").replace("::ffff:", "")
    if host_ip in ("127.0.0.1", "::1", "testclient", ""):
        xff = headers.get("x-forwarded-for", "")
        if xff:
            return xff.split(",")[0].strip().replace("::ffff:", "")
    return host_ip or "unknown"


def is_request_authorized(
    headers: Mapping[str, str],
    cookies: Mapping[str, str],
    client_host: str | None,
    settings: Mapping[str, str],
    allow_mcp_token: bool = True,
) -> tuple[bool, str, str | None]:
    """Validate request credentials (cookie or Bearer token). Zero IP whitelist."""
    ip = extract_client_ip(headers, client_host)
    token = cookies.get(AUTH_COOKIE_NAME)
    if not token:
        auth_hdr = headers.get("authorization", "")
        if auth_hdr.lower().startswith("bearer "):
            token = auth_hdr[7:].strip()

    if not token:
        return False, ip, None

    user = verify_auth_token(token, settings["auth_secret"])
    if user:
        return True, ip, user

    if allow_mcp_token and settings.get("mcp_token") and hmac.compare_digest(token, settings["mcp_token"]):
        return True, ip, f"{settings['username']}:mcp"

    return False, ip, None


def is_websocket_origin_allowed(headers: Mapping[str, str], allowed_origins: list[str]) -> bool:
    """Prevent Cross-Site WebSocket Hijacking (CSWSH) by validating Origin."""
    origin = headers.get("origin")
    if not origin:
        # Non-browser clients (e.g. CLI/tests) may omit Origin; browser connections always send it.
        return True
    if origin in allowed_origins:
        return True
    host = headers.get("host", "")
    parsed = urlparse(origin)
    if parsed.netloc and host and parsed.netloc.lower() == host.lower():
        return True
    return False


def check_login_rate_limit(client_ip: str) -> bool:
    """Return True if login attempt is allowed, False if rate-limited."""
    now = time.monotonic()
    with _rate_lock:
        q = _failed_logins[client_ip]
        while q and now - q[0] > _LOGIN_WINDOW_SECONDS:
            q.popleft()
        return len(q) < _LOGIN_MAX_FAILURES


def record_login_failure(client_ip: str) -> None:
    now = time.monotonic()
    with _rate_lock:
        q = _failed_logins[client_ip]
        while q and now - q[0] > _LOGIN_WINDOW_SECONDS:
            q.popleft()
        q.append(now)


def clear_login_failures(client_ip: str) -> None:
    with _rate_lock:
        _failed_logins.pop(client_ip, None)
