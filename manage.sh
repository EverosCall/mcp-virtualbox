#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export PATH="$HOME/.local/bin:$PATH"

BACKEND_PORT="${WEB_PORT:-10700}"
BACKEND_HOST="${WEB_HOST:-0.0.0.0}"
RUN_DIR="$HOME/.local/share/virtualization-mcp/run"
LOG_DIR="$ROOT_DIR/logs"
BACKEND_PID_FILE="$RUN_DIR/backend.pid"
LEGACY_FRONTEND_PID_FILE="$RUN_DIR/frontend.pid"

mkdir -p "$RUN_DIR" "$LOG_DIR"

is_running() {
  local pid_file="$1"
  [[ -f "$pid_file" ]] || return 1
  local pid
  pid="$(cat "$pid_file" 2>/dev/null || true)"
  [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null
}

build_frontend_if_needed() {
  local dist_index="$ROOT_DIR/webapp/frontend/dist/index.html"
  if [[ ! -f "$dist_index" ]] || [[ "${FORCE_BUILD:-0}" == "1" ]]; then
    echo "Building frontend production bundle..."
    (cd "$ROOT_DIR/webapp/frontend" && npm run build)
  fi
}

start_services() {
  build_frontend_if_needed

  if is_running "$LEGACY_FRONTEND_PID_FILE"; then
    echo "Stopping legacy vite preview frontend (PID $(cat "$LEGACY_FRONTEND_PID_FILE"))..."
    kill "$(cat "$LEGACY_FRONTEND_PID_FILE")" 2>/dev/null || true
    rm -f "$LEGACY_FRONTEND_PID_FILE"
  fi

  if is_running "$BACKEND_PID_FILE"; then
    echo "Server already running (PID $(cat "$BACKEND_PID_FILE"))"
  else
    echo "Starting virtualization-mcp (FastAPI + static UI) on http://${BACKEND_HOST}:${BACKEND_PORT} ..."
    (
      cd "$ROOT_DIR/webapp/backend"
      PYTHONPATH="$ROOT_DIR/webapp/backend:$ROOT_DIR/src" \
      WEB_PORT="$BACKEND_PORT" \
        nohup "$ROOT_DIR/.venv/bin/uvicorn" virtualization_mcp.web.app:app \
          --host "$BACKEND_HOST" --port "$BACKEND_PORT" \
          > "$LOG_DIR/backend.log" 2>&1 &
      echo $! > "$BACKEND_PID_FILE"
    )
  fi

  echo -n "Waiting for server healthcheck"
  for _ in $(seq 1 30); do
    if curl -fsS "http://127.0.0.1:${BACKEND_PORT}/api/v1/health" >/dev/null 2>&1; then
      echo " OK!"
      echo "Webapp ready: http://localhost:${BACKEND_PORT}/"
      return 0
    fi
    echo -n "."
    sleep 0.5
  done
  echo " TIMEOUT (check $LOG_DIR/backend.log)"
  return 1
}

stop_services() {
  for label_pid in "legacy-frontend:$LEGACY_FRONTEND_PID_FILE" "server:$BACKEND_PID_FILE"; do
    local label="${label_pid%%:*}"
    local pfile="${label_pid#*:}"
    if is_running "$pfile"; then
      local pid
      pid="$(cat "$pfile")"
      echo "Stopping $label (PID $pid)..."
      kill "$pid" 2>/dev/null || true
      rm -f "$pfile"
    else
      rm -f "$pfile"
    fi
  done
}

status_services() {
  if is_running "$BACKEND_PID_FILE"; then
    echo "server:   RUNNING (PID $(cat "$BACKEND_PID_FILE"), port $BACKEND_PORT)"
  else
    echo "server:   STOPPED"
  fi
}

case "${1:-start}" in
  start)   start_services ;;
  stop)    stop_services ;;
  restart) stop_services; sleep 1; start_services ;;
  status)  status_services ;;
  logs)    tail -n 50 -f "$LOG_DIR/backend.log" "$LOG_DIR/frontend.log" ;;
  *)
    echo "Usage: $0 {start|stop|restart|status|logs}"
    exit 1
    ;;
esac
