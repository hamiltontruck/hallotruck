#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
fixture_dir=$(mktemp -d /tmp/hallo-payment-XXXXXX)
export PGHOST="$fixture_dir" PGDATA="$fixture_dir/data" PGDATABASE=postgres PGPORT=5432
export PGUSER="$(id -un)"
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGPASSWORD
trap 'pg_ctl -w -m fast stop >/dev/null 2>&1 || true; rm -rf -- "$fixture_dir"' EXIT

python3 "$repo_root/scripts/admin-driver-payment-confirmation-baseline.py" "$repo_root" "$fixture_dir"

initdb --auth=peer --no-locale --encoding=UTF8 >/dev/null
pg_ctl -w -l "$fixture_dir/server.log" \
  -o "-c listen_addresses='' -c unix_socket_directories=$PGHOST -c unix_socket_permissions=0700" start >/dev/null
psql -X -q -v ON_ERROR_STOP=1 -v transition_sql="$fixture_dir/transition.sql" \
  -f "$repo_root/scripts/admin-driver-payment-confirmation-fixture.sql"
printf '%s\n' 'Admin Driver Payment Confirmation database fixture passed'
