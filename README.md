# virtualization-mcp (Linux + VirtualBox Edition)

Serveur **FastMCP** + interface web **FastAPI / React (Vite)** pour piloter Oracle VirtualBox sous Linux (gestion des VM, réseaux internes/ponts, points de sauvegarde, téléchargement d'ISOs, console interactive SSH / noVNC et classement par projets).

---

## Démarrage rapide (Linux)

Un script unifié [`manage.sh`](./manage.sh) gère le build frontend, les PIDs, les logs et le healthcheck :

```bash
./manage.sh start     # Compile dist/ si absent, démarre backend (:10701) + frontend (:10700)
./manage.sh status    # Vérifie l'état des deux services
./manage.sh restart   # Redémarre proprement backend + frontend
./manage.sh stop      # Arrête les deux services
./manage.sh logs      # Suit logs/backend.log et logs/frontend.log
```

Accès :
- **Interface Web & API** : `http://localhost:10700/` (Swagger : `http://localhost:10700/docs`)
- **Endpoint MCP HTTP** : `http://localhost:10700/mcp`

### Authentification (obligatoire pour tous, y compris en local)
Au premier démarrage, un fichier `~/.local/share/virtualization-mcp/auth.json` (`chmod 600`) est généré automatiquement avec :
- **Identifiant par défaut** : `admin`
- **Mot de passe par défaut** : `changeme` (haché en PBKDF2-HMAC-SHA256)
- **Jeton MCP HTTP (`mcp_token`)** : généré aléatoirement dans `auth.json` pour les clients MCP (`Authorization: Bearer <mcp_token>`)

Pour personnaliser les identifiants :
- Via variables d'environnement : `VM_AUTH_USER`, `VM_AUTH_PASSWORD` (ou `VM_AUTH_PASSWORD_HASH`), `VM_MCP_TOKEN`, `VM_VNC_PASSWORD`
- Ou via l'API authentifiée : `POST /api/v1/auth/change-password` (`{"current_password": "...", "new_password": "..."}`)

---

## Architecture du projet

```text
virtualization-mcp/
├── manage.sh                      # Lanceur principal (start/stop/restart/status/logs)
├── start.sh                       # Raccourci vers ./manage.sh
├── config/
│   └── iso_categories.json        # Catalogue d'ISOs téléchargeables (IPFire, Alpine, Ubuntu, Debian...)
├── assets/vbox/                   # Dossier cible des ISOs téléchargées
├── logs/                          # Logs runtime (backend.log, frontend.log)
├── src/virtualization_mcp/
│   ├── vbox_compat.py             # Couche VBoxManage parallèle (list vms + runningvms + cache showvminfo)
│   ├── vbox/vm_operations.py      # Création, disques, réseau, ISO, VRDE/VNC (multiplateforme)
│   ├── services/vm_service.py     # Service VM + métriques hôte (psutil)
│   └── web/app.py                 # Point d'entrée Uvicorn vers webapp.backend.app.main
└── webapp/
    ├── backend/app/
    │   ├── main.py                # API FastAPI, cache TTL, verrous par VM, proxy WebSocket VNC/SSH
    │   └── routers/
    │       ├── isos.py            # Scan multi-dossiers + téléchargement ISO asynchrone
    │       └── projects.py        # Classement par projets & métadonnées SSH/notes (~/virtualization-mcp/vm_projects.json)
    └── frontend/src/
        ├── App.tsx                # Routeur React avec code-splitting (React.lazy)
        ├── Layout.tsx             # Barre latérale épurée (Dashboard, VirtualBox, Tools, Docs, Logs, Settings)
        └── pages/
            ├── virtualbox.tsx     # Projets, création VM, Download ISOs, Infos & Accès, Points de sauvegarde
            └── vm-console.tsx     # Console hybride : SSH (PTY WebSocket) pour Linux -> fallback auto noVNC
```

---

## Fonctionnalités clés

### 1. Projets & Classement (`~/virtualization-mcp/vm_projects.json`)
- `GET /api/v1/projects`, `POST /api/v1/projects`, `DELETE /api/v1/projects/{name}`
- `PUT /api/v1/vms/{name}/project` : classe une VM dans un projet.
- `PUT /api/v1/vms/{name}/meta` : enregistre `ssh_host`, `ssh_port`, `ssh_user` et `notes` (mots de passe, mémos).

### 2. Download ISOs & Découverte locale
- `GET /api/v1/assets/vbox` scanne `assets/vbox`, `~/Téléchargements`, `~/Downloads` et `/hdd/machines-virtuelles`.
- `POST /api/v1/iso/download` télécharge en arrière-plan (`.part` → `.iso`, rejet des pages HTML, suivi de progression et annulation via `DELETE /api/v1/iso/download/{task_id}`).

### 3. Création de VM (`POST /api/v1/vms`)
- Supporte les templates par défaut (`ubuntu-dev`, `minimal-linux`, `win11-pro`, `test-template`) et les overrides `os_type`, `cpus`, `memory_mb`, `disk_gb`, `network_mode` (`nat`, `bridged`, `intnet` avec `intnet_name`), `iso_path`, `project`.
- Active automatiquement `VRDE/VNC` (`VNCPassword=virtualbox`) pour que la console navigateur fonctionne immédiatement.

### 4. Console VM hybride (`SSH` → `noVNC`)
- **Linux** : vérifie `/api/v1/vms/{name}/ssh-check`. Si SSH répond, ouvre un terminal interactif PTY via `WS /api/v1/vms/{name}/ssh` ; sinon bascule automatiquement sur **noVNC** (`WS /api/v1/vms/{name}/vnc`, module `@novnc/novnc` embarqué localement sans CDN).
- **Presse-papiers** : bouton **Coller** (envoi presse-papiers VNC ou frappe caractère par caractère pour les consoles texte Linux/IPFire) + bouton **Ctrl+Alt+Del**.

---

## Développement & Tests

### Frontend
```bash
cd webapp/frontend
npm install
npm run build     # Vérification TypeScript (tsc -b) + build Vite
```

### Prérequis système Linux
- Python 3.12+ (`.venv`), Node.js / npm (`~/.local/bin`)
- Oracle VirtualBox 7+ (`VBoxManage` dans le `PATH`) + Extension Pack `VBoxVNC` pour la console graphique navigateur
- `ssh` (`/usr/bin/ssh`) pour les consoles SSH
