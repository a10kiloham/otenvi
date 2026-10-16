#!/usr/bin/env bash
# Nightly-safe SQLite backup via the container; keeps 14 days.
set -euo pipefail
cd "$(dirname "$0")/.."
STAMP=$(date +%Y-%m-%d_%H%M)
docker compose exec -T inventory sqlite3 /data/inventory.db ".backup '/data/backups/inventory-${STAMP}.db'"
docker compose exec -T inventory sh -c "ls -1t /data/backups/inventory-*.db | tail -n +15 | xargs -r rm -f"
echo "backup written: data/backups/inventory-${STAMP}.db"
