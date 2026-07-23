#!/usr/bin/env bash
# scripts/parity/setup-python-backend.sh
#
# One-time setup: checks out `backend/` as it existed at the `pre-migration` git tag
# into a scratch worktree, and creates a venv with its pinned dependencies installed —
# giving diff.mjs a live Python API to diff the TS API against (tasks.md T27).
#
# Usage:
#   bash scripts/parity/setup-python-backend.sh
#   # then, in a separate terminal, with a real DATABASE_URL:
#   source .parity/pre-migration-backend/venv/bin/activate
#   cd .parity/pre-migration-backend/backend
#   DATABASE_URL=... uvicorn main:app --port 8000
#
# The worktree lives under .parity/ (git-ignored scratch space), never modifies the
# working tree, and can be removed any time with:
#   git worktree remove .parity/pre-migration-backend --force
set -euo pipefail

REPO_ROOT="$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)"
WORKTREE_DIR="$REPO_ROOT/.parity/pre-migration-backend"

if ! git -C "$REPO_ROOT" rev-parse pre-migration >/dev/null 2>&1; then
  echo "error: 'pre-migration' tag not found — it should have been cut at the start of this migration (T1)." >&2
  exit 1
fi

if [ -d "$WORKTREE_DIR" ]; then
  echo "Worktree already exists at $WORKTREE_DIR — skipping checkout."
else
  echo "Checking out backend/ at the pre-migration tag into $WORKTREE_DIR ..."
  git -C "$REPO_ROOT" worktree add --detach "$WORKTREE_DIR" pre-migration
fi

echo "Creating venv + installing backend/requirements.txt ..."
python3 -m venv "$WORKTREE_DIR/venv"
"$WORKTREE_DIR/venv/bin/pip" install --quiet --upgrade pip
"$WORKTREE_DIR/venv/bin/pip" install --quiet -r "$WORKTREE_DIR/backend/requirements.txt"

echo ""
echo "Done. To run the pre-migration Python API:"
echo "  source $WORKTREE_DIR/venv/bin/activate"
echo "  cd $WORKTREE_DIR/backend"
echo "  DATABASE_URL=<a real Postgres/Neon URL> uvicorn main:app --port 8000"
