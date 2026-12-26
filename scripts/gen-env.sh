#!/usr/bin/env bash
# Puts a random INVENTORY_SECRET in .env (created from .env.example when missing). Optional: without
# it the server makes its own secret and keeps it in the data directory (see .env.example).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || cp .env.example .env
if grep -q '^INVENTORY_SECRET=.\+' .env; then
  echo ".env already has INVENTORY_SECRET; nothing to do."
else
  sed -i '/^#\? *INVENTORY_SECRET=/d' .env
  echo "INVENTORY_SECRET=$(openssl rand -hex 32)" >> .env
  echo "Wrote a new INVENTORY_SECRET to .env"
fi
chmod 600 .env
