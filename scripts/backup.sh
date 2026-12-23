#!/usr/bin/env bash
set -euo pipefail
umask 077
export PATH="$(pg_config --bindir):$PATH"
cd "$(dirname "$0")/.."
mkdir -p .local/backups
target=$(mktemp -d ".local/backups/$(date +%Y%m%d-%H%M%S)-XXXXXX")
if [[ -n ${DATABASE_URL:-} ]]; then
  source_db=("$DATABASE_URL")
else
  source_db=(-h "$PWD/.local" -p 55432 -U walle postgres)
fi
pg_dump --format=custom --schema=public --exclude-table-data=public.sessions --exclude-table-data=public.department_readers \
  --file="$target/partial" "${source_db[@]}"
mv "$target/partial" "$target/walle.dump"
echo "$target/walle.dump"
