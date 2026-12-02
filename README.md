# virtualization-mcp (`mcp-virtualbox`)

Serveur **FastMCP 3.2+** et interface web **FastAPI + React (Vite)** pour piloter **Oracle VirtualBox** (ainsi que Hyper-V, VMware, Libvirt/QEMU et Docker Sandbox) depuis un assistant IA (Claude Desktop, Cursor, VS Code, etc.) ou directement depuis votre navigateur.

> **Origine & Crédits :** Projet initialement créé par [sandraschi/virtualization-mcp](https://github.com/sandraschi/virtualization-mcp), puis adapté et retransformé par **EverosCall** pour son utilisation personnelle.

---

## Sommaire

- [Fonctionnalités principales](#fonctionnalités-principales)
- [Prérequis](#prérequis)
- [Installation](#installation)
- [Configuration](#configuration)
  - [Fichier `.env` et variables d'environnement](#fichier-env-et-variables-denvironnement)
  - [Authentification de l'interface web](#authentification-de-linterface-web)
  - [Intégration Claude Desktop / Cursor / Clients MCP](#intégration-claude-desktop--cursor--clients-mcp)
- [Tutoriel d'utilisation](#tutoriel-dutilisation)
  - [1. Lancer le serveur MCP (stdio ou HTTP)](#1-lancer-le-serveur-mcp-stdio-ou-http)
  - [2. Lancer l'interface web (Dashboard)](#2-lancer-linterface-web-dashboard)
  - [3. Piloter vos VMs par prompt (exemples)](#3-piloter-vos-vms-par-prompt-exemples)
  - [4. Utiliser la console hybride SSH / noVNC](#4-utiliser-la-console-hybride-ssh--novnc)
  - [5. Télécharger des ISOs et organiser par projets](#5-télécharger-des-isos-et-organiser-par-projets)
- [Référence des outils MCP](#référence-des-outils-mcp)
- [Développement et tests](#développement-et-tests)
- [Dépannage](#dépannage)
- [Structure du projet](#structure-du-projet)
- [Licence](#licence)

---

## Fonctionnalités principales

- **Cycle de vie complet des VMs** : création (avec templates `ubuntu-dev`, `minimal-linux`, `win11-pro`, `test-template`), démarrage, arrêt, redémarrage, pause, clonage et suppression.
- **Snapshots** : création, restauration, liste et suppression de points de sauvegarde.
- **Réseau & Stockage** : gestion des modes `NAT`, `bridged`, `host-only` et `intnet`, redirections de ports, contrôleurs de stockage et disques `.vdi`/`.vmdk`.
- **Multi-hyperviseurs & Sandbox** : support natif de **VirtualBox**, **Hyper-V** (Windows), **VMware Workstation**, **Libvirt/QEMU/KVM** et **Docker Sandbox** pour l'exécution isolée.
- **Interface Web moderne** : tableau de bord React/Vite + API FastAPI avec classement par projets, téléchargement asynchrone d'ISOs et **console hybride** (terminal SSH interactif via WebSocket avec bascule automatique vers **noVNC**).
- **Double transport MCP** : `stdio` (par défaut pour Claude Desktop / Cursor) et `http` (`MCP_TRANSPORT=http`).

---

## Prérequis

| Outil | Requis pour | Installation rapide |
| --- | --- | --- |
| **Python 3.12+** | Backend & serveur MCP | [python.org](https://www.python.org/) |
| **uv** | Gestionnaire de dépendances Python | `winget install astral-sh.uv` (Windows) / `curl -LsSf https://astral.sh/uv/install.sh \| sh` (Linux/macOS) |
| **Oracle VirtualBox 7+** | Gestion des VMs (`VBoxManage` dans le `PATH`) | [virtualbox.org](https://www.virtualbox.org/) |
| **Git** | Cloner le dépôt | `winget install Git.Git` / `sudo apt install git` |
| **Node.js 18+ / npm** | Interface web (frontend React) | `winget install OpenJS.NodeJS` / `nodejs.org` |
| **just** *(optionnel)* | Raccourcis développeur (`just serve`, `just test`) | `winget install Casey.Just` |

> **Note (Console graphique VNC)** : sous Linux, installez l'Extension Pack VirtualBox / `VBoxVNC` pour activer la console graphique noVNC dans le navigateur.

---

## Installation

### 1. Cloner le dépôt

```bash
git clone https://github.com/EverosCall/mcp-virtualbox.git
cd mcp-virtualbox
```

### 2. Installer les dépendances Python

```bash
uv sync --all-extras
```

*(Pour le développement avec les outils de test et de lint : `uv sync --group dev`)*

### 3. Compiler le frontend Web (optionnel, requis pour le Dashboard)

```bash
cd webapp/frontend
npm install
npm run build
cd ../..
```

### 4. Vérifier l'installation

```bash
uv run virtualization-mcp --help
VBoxManage --version
```

---

## Configuration

### Fichier `.env` et variables d'environnement

Copiez le fichier d'exemple `.env.example` vers `.env` à la racine du projet :

```bash
cp .env.example .env
```

Principales variables à adapter selon votre machine :

| Variable | Description | Valeur par défaut |
| --- | --- | --- |
| `VBOXMANAGE_PATH` / `VBOX_MANAGE_PATH` | Chemin vers l'exécutable `VBoxManage` | `VBoxManage` (ou `C:\Program Files\Oracle\VirtualBox\VBoxManage.exe` sous Windows) |
| `MCP_TRANSPORT` | Transport du serveur MCP (`stdio` ou `http`) | `stdio` |
| `MCP_PORT` | Port du serveur MCP en mode HTTP | `10702` |
| `DEBUG` | Active les logs détaillés (`true` / `false`) | `false` |
| `LOG_LEVEL` | Niveau de log (`DEBUG`, `INFO`, `WARNING`, `ERROR`) | `INFO` |
| `DEFAULT_MEMORY_MB` | RAM par défaut pour les nouvelles VMs | `2048` |
| `DEFAULT_DISK_GB` | Taille disque par défaut (Go) | `20` |
| `DEFAULT_NETWORK` | Mode réseau par défaut | `NAT` |
| `REQUIRE_DELETE_CONFIRMATION` | Sécurité avant suppression de VM | `true` |

### Authentification de l'interface web

Au premier démarrage du serveur web, un fichier `~/.local/share/virtualization-mcp/auth.json` (`chmod 600` sous Linux) est généré automatiquement avec :

- **Identifiant par défaut** : `admin`
- **Mot de passe par défaut** : `changeme` (haché en PBKDF2-HMAC-SHA256)
- **Jeton MCP HTTP (`mcp_token`)** : généré aléatoirement pour l'en-tête `Authorization: Bearer <mcp_token>`

Vous pouvez personnaliser ces identifiants via variables d'environnement avant le démarrage :

```bash
export VM_AUTH_USER="mon_utilisateur"
export VM_AUTH_PASSWORD="mon_mot_de_passe_robuste"
export VM_MCP_TOKEN="mon_token_mcp_secret"
export VM_VNC_PASSWORD="virtualbox"
```

Ou changer le mot de passe à chaud via l'API authentifiée :

```bash
POST /api/v1/auth/change-password
{"current_password": "changeme", "new_password": "nouveau_mot_de_passe"}
```

### Intégration Claude Desktop / Cursor / Clients MCP

#### Claude Desktop (mode `stdio`)

Éditez le fichier de configuration de Claude Desktop :
- **Windows** : `%APPDATA%\Claude\claude_desktop_config.json`
- **macOS** : `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Linux** : `~/.config/Claude/claude_desktop_config.json`

Ajoutez l'entrée suivante (adaptez le chemin vers votre dossier `mcp-virtualbox`) :

```json
{
  "mcpServers": {
    "virtualization-mcp": {
      "command": "uv",
      "args": [
        "--directory",
        "C:\\chemin\\vers\\mcp-virtualbox",
        "run",
        "virtualization-mcp"
      ],
      "env": {
        "PYTHONUNBUFFERED": "1",
        "VBOX_MANAGE_PATH": "C:\\Program Files\\Oracle\\VirtualBox\\VBoxManage.exe"
      }
    }
  }
}
```

> Sous Linux/macOS, utilisez `"VBOX_MANAGE_PATH": "VBoxManage"` (ou `/usr/bin/VBoxManage`) et un chemin Unix pour `--directory`. Redémarrez ensuite Claude Desktop.

#### Client MCP distant (mode `http`)

Si vous lancez le serveur MCP en mode HTTP (port `10702` par défaut) :

- **URL MCP** : `http://127.0.0.1:10702/mcp`
- **Healthcheck** : `http://127.0.0.1:10702/health`

---

## Tutoriel d'utilisation

### 1. Lancer le serveur MCP (stdio ou HTTP)

**Mode `stdio`** (utilisé par les clients MCP locaux) :

```bash
uv run virtualization-mcp
```

**Mode `http`** (utile pour les clients distants ou le débogage) :

```bash
uv run virtualization-mcp --http --host 127.0.0.1 --port 10702
```

Ou via variable d'environnement :

```powershell
# PowerShell
$env:MCP_TRANSPORT = "http"
$env:MCP_PORT = "10702"
uv run virtualization-mcp
```

### 2. Lancer l'interface web (Dashboard)

#### Sous Linux (`manage.sh`)

Le script unifié [`manage.sh`](./manage.sh) gère la compilation du frontend, les PIDs, les logs et le healthcheck :

```bash
./manage.sh start     # Compile dist/ si absent, démarre le serveur sur :10700
./manage.sh status    # Vérifie l'état du service
./manage.sh restart   # Redémarre proprement
./manage.sh stop      # Arrête le service
./manage.sh logs      # Suit logs/backend.log
```

Accès Linux :
- **Interface Web & API** : `http://localhost:10700/`
- **Documentation Swagger** : `http://localhost:10700/docs`
- **Endpoint MCP HTTP intégré** : `http://localhost:10700/mcp`

#### Sous Windows (`start.ps1` ou `just`)

```powershell
.\webapp\start.ps1
# ou avec just :
just serve
```

Accès Windows :
- **Frontend** : `http://localhost:10700`
- **Backend API** : `http://localhost:10701`

### 3. Piloter vos VMs par prompt (exemples)

Une fois `virtualization-mcp` connecté à Claude Desktop, Cursor ou votre client MCP, vous pouvez lui demander en langage naturel :

- **Découvrir l'environnement** :
  > « Liste toutes mes VMs VirtualBox et affiche les informations système de l'hôte. »
- **Créer et démarrer une VM** :
  > « Crée une VM nommée `lab-ubuntu` avec le template `ubuntu-dev`, 4 Go de RAM, 2 CPUs et démarre-la en mode headless. »
- **Sauvegarder avant une manipulation risquée** :
  > « Prends un snapshot nommé `avant-maj` sur la VM `lab-ubuntu`. »
- **Restaurer un état** :
  > « Restaure le snapshot `avant-maj` sur `lab-ubuntu`. »
- **Configurer le réseau** :
  > « Crée un réseau host-only et attache l'adaptateur 2 de `lab-ubuntu` dessus. »

### 4. Utiliser la console hybride SSH / noVNC

Depuis l'onglet **VirtualBox** de l'interface web :
1. Cliquez sur une VM pour ouvrir ses détails et sa console.
2. Pour une VM Linux, le backend teste automatiquement l'accès SSH (`/api/v1/vms/{name}/ssh-check`) :
   - Si **SSH répond**, un terminal PTY interactif s'ouvre directement dans le navigateur (`WS /api/v1/vms/{name}/ssh`).
   - Sinon, la console bascule automatiquement sur **noVNC** (`WS /api/v1/vms/{name}/vnc`, embarqué localement sans dépendance CDN).
3. Utilisez le bouton **Coller** pour envoyer le presse-papiers et **Ctrl+Alt+Del** si besoin.

### 5. Télécharger des ISOs et organiser par projets

- **ISOs** : la page **VirtualBox → Download ISOs** scanne `assets/vbox/`, `~/Downloads`, `~/Téléchargements` et permet de télécharger des images (Ubuntu, Debian, Alpine, IPFire...) en tâche de fond depuis le catalogue [`config/iso_categories.json`](./config/iso_categories.json).
- **Projets** : classez vos VMs par projet et stockez vos mémos / identifiants SSH dans `~/virtualization-mcp/vm_projects.json` via l'interface ou l'API `/api/v1/projects`.

---

## Référence des outils MCP

Le serveur expose des outils consolidés (*portmanteau pattern* avec paramètre `operation`) pour garder une interface claire dans les clients IA :

| Outil MCP | Rôle principal |
| --- | --- |
| `vm_management` | Lister, créer, configurer, démarrer, arrêter, mettre en pause, cloner et supprimer des VMs |
| `snapshot_management` | Lister, créer, restaurer et supprimer des snapshots |
| `network_management` | Gérer les réseaux Host-Only, NAT, ponts et redirections de ports |
| `storage_management` | Gérer les contrôleurs de stockage, disques virtuels et lecteurs optiques/ISO |
| `system_management` | Informations hôte VirtualBox, version et types d'OS supportés |
| `discovery_management` | Découvrir les VMs, fournisseurs disponibles et aide contextuelle |
| `sandbox_management` | Exécution de code isolée via Docker Sandbox |
| `hyperv_management` | Gestion des VMs Hyper-V *(Windows uniquement)* |
| `vmware_management` | Gestion des VMs VMware Workstation |
| `libvirt_management` | Gestion des VMs Libvirt / QEMU / KVM |
| `virtualization_shutdown` | Arrêt propre du serveur MCP |

---

## Développement et tests

Lancer la suite de tests (utilisant des mocks, sans nécessiter VirtualBox actif) :

```bash
uv run pytest tests/ -q
```

Commandes utiles via `just` (voir [`justfile`](./justfile)) :

```powershell
just install       # Installe les dépendances Python (dev) + frontend npm
just test          # Lance pytest sur tests/
just lint          # Vérifie le formatage / lint (ruff, mypy)
just fix           # Corrige le formatage automatiquement
just certify       # Lint + tests complets
just build         # Build frontend de production
```

---

## Dépannage

- **`VBoxManage` introuvable** :
  Vérifiez que VirtualBox est installé et ajoutez son dossier au `PATH`, ou renseignez `VBOX_MANAGE_PATH` / `VBOXMANAGE_PATH` dans `.env` et dans `claude_desktop_config.json`.
  - Windows par défaut : `C:\Program Files\Oracle\VirtualBox\VBoxManage.exe`
  - Linux par défaut : `/usr/bin/VBoxManage`
- **Le port `10700`, `10701` ou `10702` est déjà utilisé** :
  Arrêtez l'instance précédente (`./manage.sh stop` sous Linux ou `.\webapp\stop.ps1` sous Windows) ou changez le port via `WEB_PORT` / `MCP_PORT`.
- **Écran noir ou connexion refusée sur noVNC** :
  Vérifiez que l'Extension Pack VirtualBox (`VBoxVNC`) est installé et que VRDE/VNC est activé sur la VM (les VMs créées via l'API l'activent automatiquement).
- **Erreur d'authentification sur l'interface web** :
  Identifiants initiaux : `admin` / `changeme`. En cas d'oubli, supprimez `~/.local/share/virtualization-mcp/auth.json` et redémarrez le serveur pour régénérer un fichier neuf.

---

## Structure du projet

```text
mcp-virtualbox/
├── manage.sh                        # Lanceur Linux unifié (start/stop/restart/status/logs)
├── justfile                         # Recettes développeur (test, lint, serve, build)
├── pyproject.toml                   # Configuration Python, dépendances et entrypoint CLI
├── .env.example                     # Modèle de configuration d'environnement
├── config/
│   └── iso_categories.json          # Catalogue d'ISOs téléchargeables
├── assets/vbox/                     # Dossier local des ISOs
├── src/virtualization_mcp/
│   ├── all_tools_server.py          # Point d'entrée FastMCP (stdio / http)
│   ├── vbox_compat.py               # Couche VBoxManage parallèle + cache
│   ├── vbox/vm_operations.py        # Opérations VMs, disques, réseau, ISO, VRDE/VNC
│   ├── tools/portmanteau/           # Outils MCP consolidés par domaine
│   └── web/app.py                   # Point d'entrée web Uvicorn
├── webapp/
│   ├── backend/                     # API FastAPI, auth, proxy WebSocket SSH/noVNC
│   └── frontend/                    # Interface React + TypeScript + Vite
└── tests/                           # Suite de tests pytest
```

---

## Licence

Ce projet est distribué sous licence **MIT**. Voir le fichier [`LICENSE`](./LICENSE) pour plus de détails.
