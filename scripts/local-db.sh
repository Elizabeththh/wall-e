#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
export PATH="$(pg_config --bindir):$PATH"
base="$PWD/.local"
export PGDATA="$base/data"
mkdir -p "$base"
chmod 700 "$base"
if [ "$1" = stop ]; then
  pg_ctl -m fast -w stop
  exit
fi
if [ ! -s "$PGDATA/PG_VERSION" ]; then
  initdb --encoding=UTF8 --locale=C -U walle --auth-local=trust --auth-host=reject
fi
if ! pg_ctl status >/dev/null; then
  pg_ctl -l "$base/postgres.log" -o "-c listen_addresses='' -k '$base' -p 55432" -w start
fi
