#!/usr/bin/env bash
# Creates .env with a random INVENTORY_SECRET if it does not exist.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -f .env ]; then
  if grep -q '^INVENTORY_SECRET=.\+' .env; then
    echo ".env already has INVENTORY_SECRET; nothing to do."
    exit 0
  fi
  echo "INVENTORY_SECRET=$(openssl rand -hex 32)" >> .env
  echo "Appended INVENTORY_SECRET to existing .env"
else
  cp .env.example .env
  sed -i "s/^INVENTORY_SECRET=.*/INVENTORY_SECRET=$(openssl rand -hex 32)/" .env
  echo "Created .env with a new INVENTORY_SECRET"
fi
chmod 600 .env
