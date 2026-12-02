"""ISO discovery and background download router."""

import json
import logging
import os
import threading
import time
import urllib.request
from typing import Any
from urllib.parse import urlparse

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

logger = logging.getLogger(__name__)

router = APIRouter(tags=["isos"])

_REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", ".."))
ASSETS_VBOX = os.path.join(_REPO_ROOT, "assets", "vbox")
ISO_CATEGORIES_FILE = os.path.join(_REPO_ROOT, "config", "iso_categories.json")

_download_tasks: dict[str, dict[str, Any]] = {}
_download_cancel_flags: dict[str, threading.Event] = {}
_download_lock = threading.Lock()


def _human_bytes(n: float) -> str:
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024:
            return f"{n:.1f} {unit}"
        n /= 1024
    return f"{n:.1f} TB"


def _derive_filename(url: str, fallback: str = "download.iso") -> str:
    parsed = urlparse(url)
    base = os.path.basename(parsed.path)
    if base and base.lower().endswith(".iso"):
        return base
    base = os.path.basename(url.split("?")[0])
    if base and len(base) > 4:
        return base
    for segment in url.split("/"):
        if segment.lower().endswith(".iso"):
            return segment
    return fallback


def _scan_iso_dirs() -> list[dict[str, Any]]:
    """Scan assets/vbox plus common local ISO folders (depth <= 2)."""
    candidate_roots = [
        ("assets/vbox", ASSETS_VBOX, 1),
        ("Téléchargements", os.path.expanduser("~/Téléchargements"), 2),
        ("Downloads", os.path.expanduser("~/Downloads"), 2),
        ("machines-virtuelles", "/hdd/machines-virtuelles", 2),
    ]
    seen_paths: set[str] = set()
    files: list[dict[str, Any]] = []

    for label, root, max_depth in candidate_roots:
        if not os.path.isdir(root):
            continue
        root_depth = root.rstrip(os.sep).count(os.sep)
        for cur_root, dirs, filenames in os.walk(root):
            cur_depth = cur_root.rstrip(os.sep).count(os.sep) - root_depth
            if cur_depth >= max_depth:
                dirs[:] = []
            for name in filenames:
                if name.lower().endswith((".iso", ".ova", ".ovf")):
                    full = os.path.abspath(os.path.join(cur_root, name))
                    if full in seen_paths or not os.path.isfile(full):
                        continue
                    seen_paths.add(full)
                    try:
                        size = os.path.getsize(full)
                    except OSError:
                        size = 0
                    files.append(
                        {
                            "name": name,
                            "path": full,
                            "source": label,
                            "size": size,
                            "human_size": _human_bytes(size),
                        }
                    )
    files.sort(key=lambda x: (0 if x["source"] == "assets/vbox" else 1, x["name"].lower()))
    return files


def _download_iso_worker(task_id: str, url: str, dest: str, cancel_evt: threading.Event) -> None:
    part_dest = dest + ".part"
    with _download_lock:
        if task_id in _download_tasks:
            _download_tasks[task_id]["status"] = "connecting"
    try:
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        req = urllib.request.Request(url, headers={"User-Agent": "virtualization-mcp/1.0"})
        opener = urllib.request.build_opener(urllib.request.HTTPRedirectHandler())
        with opener.open(req, timeout=300) as response:
            ctype = (response.headers.get("Content-Type") or "").lower()
            if "text/html" in ctype:
                raise ValueError(f"URL returned HTML page instead of an ISO file (Content-Type: {ctype})")

            total = int(response.headers.get("Content-Length", 0))
            with _download_lock:
                if task_id in _download_tasks:
                    _download_tasks[task_id]["status"] = "downloading"
                    _download_tasks[task_id]["total"] = total

            downloaded = 0
            last_update = 0.0
            with open(part_dest, "wb") as f:
                while True:
                    if cancel_evt.is_set():
                        raise InterruptedError("Download cancelled by user")
                    chunk = response.read(131072)
                    if not chunk:
                        break
                    f.write(chunk)
                    downloaded += len(chunk)
                    now = time.monotonic()
                    if now - last_update >= 0.25 or downloaded == total:
                        last_update = now
                        with _download_lock:
                            if task_id in _download_tasks:
                                t = _download_tasks[task_id]
                                t["downloaded"] = downloaded
                                t["total"] = total
                                t["progress"] = round(downloaded / max(total, 1) * 100, 1) if total > 0 else 0.0
                                t["human_size"] = _human_bytes(downloaded)

        os.replace(part_dest, dest)
        with _download_lock:
            if task_id in _download_tasks:
                _download_tasks[task_id].update(
                    status="completed",
                    progress=100.0,
                    downloaded=downloaded,
                    human_size=_human_bytes(downloaded),
                    file_path=dest,
                )
    except Exception as e:
        logger.error("ISO download failed for %s: %s", url, e)
        with _download_lock:
            if task_id in _download_tasks:
                status = "cancelled" if isinstance(e, InterruptedError) else "failed"
                _download_tasks[task_id].update(status=status, error=str(e))
        for p in (part_dest,):
            try:
                if os.path.exists(p):
                    os.remove(p)
            except OSError:
                pass


class IsoDownloadRequest(BaseModel):
    url: str
    filename: str | None = None


@router.get("/api/v1/assets/vbox")
async def list_vbox_assets():
    """List ISO/OVA/OVF files in assets/vbox and local VM/Downloads directories."""
    return {"files": _scan_iso_dirs(), "assets_path": ASSETS_VBOX}


@router.delete("/api/v1/assets/vbox/{filename}")
async def delete_vbox_asset(filename: str):
    """Delete an ISO file stored inside repo assets/vbox."""
    safe_name = os.path.basename(filename)
    if safe_name != filename or not safe_name:
        raise HTTPException(status_code=400, detail="Invalid filename")
    target = os.path.join(ASSETS_VBOX, safe_name)
    if not os.path.isfile(target):
        raise HTTPException(status_code=404, detail="File not found in assets/vbox")
    os.remove(target)
    return {"status": "success", "deleted": safe_name}


@router.get("/api/v1/iso/candidates")
async def iso_candidates():
    """List downloadable ISO candidates from config/iso_categories.json."""
    cats: list[dict[str, Any]] = []
    try:
        if os.path.isfile(ISO_CATEGORIES_FILE):
            with open(ISO_CATEGORIES_FILE, encoding="utf-8") as f:
                cats = json.load(f)
    except Exception as e:
        logger.warning("Failed to load %s: %s", ISO_CATEGORIES_FILE, e)
    return {"categories": cats, "assets_vbox": ASSETS_VBOX, "config_file": ISO_CATEGORIES_FILE}


@router.post("/api/v1/iso/download")
async def iso_download(request: IsoDownloadRequest):
    """Start downloading an ISO to assets/vbox in the background."""
    url = request.url.strip()
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc or not parsed.hostname:
        raise HTTPException(status_code=400, detail="URL must start with http:// or https://")

    import ipaddress
    import socket

    try:
        resolved = socket.getaddrinfo(parsed.hostname, None)
        for _, _, _, _, sockaddr in resolved:
            ip_obj = ipaddress.ip_address(sockaddr[0])
            if ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local or ip_obj.is_multicast or ip_obj.is_unspecified:
                raise HTTPException(status_code=400, detail="Downloading from private or local addresses is not allowed")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=400, detail="Could not resolve ISO download host")

    raw_name = request.filename or _derive_filename(url)
    filename = os.path.basename(raw_name.strip())
    if not filename:
        filename = "download.iso"
    if not filename.lower().endswith(".iso"):
        filename += ".iso"

    dest = os.path.join(ASSETS_VBOX, filename)
    task_id = f"dl_{int(time.time())}_{filename}"
    cancel_evt = threading.Event()

    with _download_lock:
        _download_cancel_flags[task_id] = cancel_evt
        _download_tasks[task_id] = {
            "task_id": task_id,
            "url": url,
            "filename": filename,
            "dest": dest,
            "status": "queued",
            "progress": 0.0,
            "downloaded": 0,
            "total": 0,
            "human_size": "0 B",
            "error": None,
            "file_path": None,
        }

    thread = threading.Thread(target=_download_iso_worker, args=(task_id, url, dest, cancel_evt), daemon=True)
    thread.start()

    return {"task_id": task_id, "filename": filename, "dest": dest, "status": "starting"}


@router.get("/api/v1/iso/download/{task_id}")
async def iso_download_status(task_id: str):
    """Poll the status of an ISO download task."""
    with _download_lock:
        task = _download_tasks.get(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Download task not found")
    return task


@router.delete("/api/v1/iso/download/{task_id}")
async def iso_download_cancel(task_id: str):
    """Cancel an active ISO download task."""
    with _download_lock:
        evt = _download_cancel_flags.get(task_id)
        if not evt:
            raise HTTPException(status_code=404, detail="Download task not found")
        evt.set()
    return {"status": "cancelling", "task_id": task_id}


@router.get("/api/v1/iso/downloads")
async def iso_downloads_list():
    """List all download tasks (active and completed)."""
    with _download_lock:
        tasks = list(_download_tasks.values())
    return {"tasks": tasks}
