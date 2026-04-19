#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ -f "$SCRIPT_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$SCRIPT_DIR/.env"
  set +a
fi

COSYVOICE_DIR="${COSYVOICE_DIR:-}"
if [[ -z "$COSYVOICE_DIR" ]]; then
  echo "COSYVOICE_DIR is not set. Configure it in .env first."
  exit 1
fi

VENV="${VENV:-$COSYVOICE_DIR/venv}"

# Resolve local network IP
LOCAL_IP=$(ip route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if ($i=="src") print $(i+1); exit}')
LOCAL_IP=${LOCAL_IP:-localhost}

# Start FastAPI backend
if [[ ! -f "$VENV/bin/activate" ]]; then
  echo "Virtual environment not found at $VENV"
  exit 1
fi

source "$VENV/bin/activate"
echo "Starting FastAPI backend on :8000..."
cd "$SCRIPT_DIR"
uvicorn server:app --host 0.0.0.0 --port 8000 &
BACKEND_PID=$!

# Start Vite dev server bound to all interfaces
echo "Starting Vite frontend on :5173..."
cd "$SCRIPT_DIR/frontend"
npm run dev &
FRONTEND_PID=$!

echo ""
echo "  Local:   https://localhost:5173"
echo "  Network: https://${LOCAL_IP}:5173"
echo ""
echo "Press Ctrl+C to stop both servers."

trap "kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; exit 0" SIGINT SIGTERM
wait
