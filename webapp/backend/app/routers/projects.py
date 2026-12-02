"""VM Project / Folder organization and per-VM metadata router."""

import json
import logging
import os
import re
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

logger = logging.getLogger(__name__)

router = APIRouter(tags=["projects"])

_BASE_DATA_DIR = os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "virtualization-mcp")
PROJECTS_FILE = os.path.join(_BASE_DATA_DIR, "vm_projects.json")
_VM_NAME_RE = re.compile(r"^[A-Za-z0-9_.\- ]{1,128}$")


def load_projects() -> dict[str, Any]:
    try:
        if os.path.isfile(PROJECTS_FILE):
            with open(PROJECTS_FILE, encoding="utf-8") as f:
                data = json.load(f)
                if isinstance(data, dict):
                    return {
                        "projects": list(data.get("projects", [])),
                        "assignments": dict(data.get("assignments", {})),
                        "meta": dict(data.get("meta", {})),
                    }
    except Exception as e:
        logger.warning("Ignoring unreadable projects file %s: %s", PROJECTS_FILE, e)
    return {"projects": [], "assignments": {}, "meta": {}}


def save_projects(data: dict[str, Any]) -> None:
    os.makedirs(os.path.dirname(PROJECTS_FILE), exist_ok=True)
    with open(PROJECTS_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)


class ProjectCreateRequest(BaseModel):
    name: str


class VmProjectAssignRequest(BaseModel):
    project: str = ""


class VmMetaRequest(BaseModel):
    ssh_host: str = ""
    ssh_port: int = 22
    ssh_user: str = "root"
    notes: str = ""


@router.get("/api/v1/projects")
async def get_projects():
    """List VM projects/folders, assignments, and per-VM metadata."""
    return {"status": "success", **load_projects()}


@router.post("/api/v1/projects")
async def create_project(req: ProjectCreateRequest):
    """Create a new VM project/folder."""
    pname = req.name.strip()
    if not pname:
        raise HTTPException(status_code=400, detail="Project name cannot be empty")
    data = load_projects()
    if pname not in data["projects"]:
        data["projects"].append(pname)
        save_projects(data)
    return {"status": "success", **data}


@router.delete("/api/v1/projects/{project_name}")
async def delete_project(project_name: str):
    """Delete a VM project/folder and unassign its VMs."""
    data = load_projects()
    data["projects"] = [p for p in data["projects"] if p != project_name]
    data["assignments"] = {vm: proj for vm, proj in data["assignments"].items() if proj != project_name}
    save_projects(data)
    return {"status": "success", **data}


@router.put("/api/v1/vms/{name}/project")
async def assign_vm_project(name: str, req: VmProjectAssignRequest):
    """Assign a VM to a project/folder (empty string to unassign)."""
    if not _VM_NAME_RE.match(name) or ".." in name:
        raise HTTPException(status_code=400, detail=f"Invalid VM name: {name!r}")
    pname = req.project.strip()
    data = load_projects()
    if pname:
        if pname not in data["projects"]:
            data["projects"].append(pname)
        data["assignments"][name] = pname
    else:
        data["assignments"].pop(name, None)
    save_projects(data)
    return {"status": "success", **data}


@router.put("/api/v1/vms/{name}/meta")
async def update_vm_meta(name: str, req: VmMetaRequest):
    """Save SSH host/port/user and notes/credentials for a VM."""
    if not _VM_NAME_RE.match(name) or ".." in name:
        raise HTTPException(status_code=400, detail=f"Invalid VM name: {name!r}")
    data = load_projects()
    data["meta"][name] = {
        "ssh_host": req.ssh_host.strip(),
        "ssh_port": req.ssh_port,
        "ssh_user": req.ssh_user.strip() or "root",
        "notes": req.notes,
    }
    save_projects(data)
    return {"status": "success", "meta": data["meta"][name]}
