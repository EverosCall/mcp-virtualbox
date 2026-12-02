#!/usr/bin/env python3
"""Push project to GitHub via Git Smart HTTP (git-receive-pack) in a single packfile request.

Requires only Python stdlib (no `git` binary, no secondary rate-limit issues).
"""

import base64
import getpass
import hashlib
import os
import struct
import sys
import urllib.request
import zlib
from pathlib import Path

OWNER = "EverosCall"
REPO = "mcp-virtualbox"
BRANCH = "main"

EXCLUDE_DIRS = {
    ".git",
    ".venv",
    "node_modules",
    "__pycache__",
    "logs",
    "dist",
    "build",
    "temp",
    "tmp",
    ".mypy_cache",
    ".pytest_cache",
    ".ruff_cache",
}
EXCLUDE_EXTS = {".pyc", ".pyo", ".db", ".sqlite", ".log", ".webm", ".tar.gz"}


def pkt_line(data: bytes) -> bytes:
    if not data:
        return b"0000"
    return f"{len(data) + 4:04x}".encode("ascii") + data


def git_hash_obj(obj_type: str, data: bytes) -> tuple[bytes, bytes]:
    header = f"{obj_type} {len(data)}\x00".encode("ascii")
    full = header + data
    sha_raw = hashlib.sha1(full).digest()
    return sha_raw, data


def encode_pack_obj(type_id: int, data: bytes) -> bytes:
    size = len(data)
    c = (type_id << 4) | (size & 0x0F)
    size >>= 4
    out = bytearray()
    while size > 0:
        out.append(c | 0x80)
        c = size & 0x7F
        size >>= 7
    out.append(c)
    return bytes(out) + zlib.compress(data)


def collect_files(root: Path) -> list[Path]:
    files: list[Path] = []
    for cur, dirs, filenames in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d not in EXCLUDE_DIRS)
        for fname in sorted(filenames):
            if any(fname.endswith(ext) for ext in EXCLUDE_EXTS):
                continue
            p = Path(cur) / fname
            if p.is_symlink() or not p.is_file():
                continue
            if p.stat().st_size > 25 * 1024 * 1024:
                continue
            files.append(p)
    return files


def build_tree_recursive(node: dict, objects: list[tuple[int, bytes]], seen_shas: set[bytes]) -> bytes:
    entries: list[tuple[bytes, bytes, bytes]] = []
    for name, val in node.items():
        if isinstance(val, dict):
            sub_sha = build_tree_recursive(val, objects, seen_shas)
            entries.append((b"40000", name.encode("utf-8"), sub_sha))
        else:
            mode_b, blob_sha = val
            entries.append((mode_b, name.encode("utf-8"), blob_sha))

    # Git tree sort order: directories sort as if they have a trailing '/'
    entries.sort(key=lambda e: e[1] + (b"/" if e[0] == b"40000" else b""))
    raw = b"".join(mode + b" " + name + b"\x00" + sha for mode, name, sha in entries)
    tree_sha, _ = git_hash_obj("tree", raw)
    if tree_sha not in seen_shas:
        seen_shas.add(tree_sha)
        objects.append((2, raw))  # OBJ_TREE = 2
    return tree_sha


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    token = os.environ.get("GITHUB_TOKEN") or getpass.getpass("GitHub Personal Access Token: ").strip()
    if not token:
        print("Error: empty token.", file=sys.stderr)
        return 1

    auth_hdr = "Basic " + base64.b64encode(f"x-access-token:{token}".encode("utf-8")).decode("ascii")
    repo_url = f"https://github.com/{OWNER}/{REPO}.git"

    # 1. Discover current ref on GitHub
    req = urllib.request.Request(
        f"{repo_url}/info/refs?service=git-receive-pack",
        headers={"Authorization": auth_hdr, "User-Agent": "git/2.43.0"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        refs_body = resp.read()

    old_sha_hex = "0" * 40
    target_ref = f"refs/heads/{BRANCH}".encode("ascii")
    pos = 0
    while pos + 4 <= len(refs_body):
        ln = int(refs_body[pos : pos + 4], 16)
        pos += 4
        if ln == 0:
            continue
        line = refs_body[pos : pos + ln - 4]
        pos += ln - 4
        if line.startswith(b"#"):
            continue
        core = line.split(b"\x00", 1)[0].strip()
        if b" " in core:
            sha_b, ref_b = core.split(b" ", 1)
            if ref_b == target_ref:
                old_sha_hex = sha_b.decode("ascii")
                break

    print(f"Remote {BRANCH} SHA: {old_sha_hex}")

    # 2. Build blobs + tree + commit locally
    files = collect_files(root)
    print(f"Packing {len(files)} files...")
    objects: list[tuple[int, bytes]] = []
    seen_shas: set[bytes] = set()
    root_node: dict = {}

    for fpath in files:
        rel_parts = fpath.relative_to(root).parts
        data = fpath.read_bytes()
        sha_raw, _ = git_hash_obj("blob", data)
        if sha_raw not in seen_shas:
            seen_shas.add(sha_raw)
            objects.append((3, data))  # OBJ_BLOB = 3
        mode_b = b"100755" if os.access(fpath, os.X_OK) else b"100644"
        cur = root_node
        for part in rel_parts[:-1]:
            cur = cur.setdefault(part, {})
        cur[rel_parts[-1]] = (mode_b, sha_raw)

    tree_sha = build_tree_recursive(root_node, objects, seen_shas)
    ts = int(__import__("time").time())
    commit_lines = [f"tree {tree_sha.hex()}"]
    if old_sha_hex != "0" * 40:
        commit_lines.append(f"parent {old_sha_hex}")
    commit_lines.append(f"author {OWNER} <{OWNER}@users.noreply.github.com> {ts} +0000")
    commit_lines.append(f"committer {OWNER} <{OWNER}@users.noreply.github.com> {ts} +0000")
    commit_lines.append("")
    commit_lines.append("first commit")
    commit_data = ("\n".join(commit_lines) + "\n").encode("utf-8")
    commit_sha, _ = git_hash_obj("commit", commit_data)
    objects.append((1, commit_data))  # OBJ_COMMIT = 1

    # 3. Assemble packfile
    pack = bytearray(b"PACK" + struct.pack(">II", 2, len(objects)))
    for type_id, data in objects:
        pack.extend(encode_pack_obj(type_id, data))
    pack.extend(hashlib.sha1(pack).digest())

    # 4. Single HTTP POST to git-receive-pack
    cmd = f"{old_sha_hex} {commit_sha.hex()} refs/heads/{BRANCH}\x00report-status\n".encode("ascii")
    payload = pkt_line(cmd) + b"0000" + bytes(pack)
    print(f"Pushing single packfile ({len(payload) / (1024 * 1024):.2f} MB)...")

    push_req = urllib.request.Request(
        f"{repo_url}/git-receive-pack",
        data=payload,
        method="POST",
        headers={
            "Authorization": auth_hdr,
            "Content-Type": "application/x-git-receive-pack-request",
            "Accept": "application/x-git-receive-pack-result",
            "User-Agent": "git/2.43.0",
        },
    )
    with urllib.request.urlopen(push_req, timeout=120) as resp:
        result = resp.read()
        text = result.decode("utf-8", errors="replace")
        print("Server response:", text)
        if "unpack ok" not in text or f"ok refs/heads/{BRANCH}" not in text:
            print("Push failed!", file=sys.stderr)
            return 1

    print(f"Done! https://github.com/{OWNER}/{REPO}/tree/{BRANCH} (commit {commit_sha.hex()[:7]})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
