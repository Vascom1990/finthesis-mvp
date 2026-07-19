#!/usr/bin/env bash
# finthesis-mvp automated setup (macOS / Linux)
# Run from the project root:  bash setup.sh   (or: chmod +x setup.sh && ./setup.sh)

set -e
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

have() { command -v "$1" >/dev/null 2>&1; }

# ---- 1. System prerequisites (best-effort via brew / apt) ----
install_pkg() {
  local pkg="$1"; local friendly="$2"
  if have brew; then
    echo "==> Installing $friendly via Homebrew..."
    brew install "$pkg"
  elif have apt-get; then
    echo "==> Installing $friendly via apt..."
    sudo apt-get update && sudo apt-get install -y "$pkg"
  else
    echo "!! $friendly is missing and no supported package manager (brew/apt) was found."
    echo "   Please install $friendly manually, then re-run this script."
    exit 1
  fi
}

echo "=== finthesis-mvp setup ==="

if ! have python3; then install_pkg python3 "Python 3"; fi
if ! have node;    then install_pkg node "Node.js"; fi
if ! have git;     then install_pkg git "Git"; fi

# ---- 2. Backend ----
echo "==> Setting up backend..."
cd "$ROOT/backend"

if [ ! -d venv ]; then
  python3 -m venv venv
fi

./venv/bin/python -m pip install --upgrade pip
./venv/bin/python -m pip install -r requirements.txt

if [ ! -f .env ]; then
  cp .env.example .env
  echo "   Created backend/.env from template — EDIT IT and set your real DATABASE_URL."
else
  echo "   backend/.env already exists, leaving it untouched."
fi

# ---- 3. Frontend ----
echo "==> Setting up frontend..."
cd "$ROOT/frontend"
npm install

# ---- Done ----
cd "$ROOT"
echo ""
echo "=== Setup complete! ==="
echo "Next steps:"
echo "  1. Edit backend/.env and set your DATABASE_URL (Neon/Postgres connection string)."
echo "  2. Start the backend:   cd backend && source venv/bin/activate && uvicorn main:app --reload"
echo "  3. Start the frontend:  cd frontend && npm run dev"
