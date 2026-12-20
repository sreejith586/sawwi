#!/usr/bin/env bash
# Exports the production database for a handover (docs/HANDOVER.md §6). Run by whoever holds the
# production connection string; never by CI or an agent. Needs pg_dump (macOS: brew install libpq,
# then add its bin folder to PATH).
#
#   DATABASE_URL='postgres://user:password@host/db?sslmode=require' scripts/handover/export-production-db.sh [out-dir]
#
# Writes <out-dir>/sawwi-production-<date>.dump in pg_dump's custom format (compressed, restorable
# table by table) plus a plain-text schema-only copy next to it. Restore with:
#
#   pg_restore --no-owner --no-privileges -d "$TARGET_DATABASE_URL" sawwi-production-<date>.dump
#
# Not in the dump: uploaded files (they live in the Blob store) and the plaintext of connection
# secrets (sealed under SAWWI_CONNECTOR_KEYS; connections are re-added after a restore).
set -euo pipefail

url="${DATABASE_URL:-${SAWWI_DATABASE_URL:-}}"
if [ -z "$url" ]; then
  echo "Set DATABASE_URL (or SAWWI_DATABASE_URL) to the production connection string." >&2
  exit 2
fi
command -v pg_dump >/dev/null || { echo "pg_dump not found. macOS: brew install libpq && export PATH=\"\$(brew --prefix libpq)/bin:\$PATH\"" >&2; exit 2; }

out="${1:-.}"
mkdir -p "$out"
stamp="$(date -u +%Y-%m-%d)"
data="$out/sawwi-production-$stamp.dump"
schema="$out/sawwi-production-$stamp.schema.sql"

echo "Dumping data (custom format) to $data"
pg_dump --format=custom --no-owner --no-privileges --file="$data" "$url"
echo "Dumping schema only to $schema"
pg_dump --schema-only --no-owner --no-privileges --file="$schema" "$url"

echo
echo "Done. Hand these over through a private channel, never in a repository:"
ls -la "$data" "$schema"
