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
python3 - "$repo_root" "$fixture_dir" <<'SQLPY'
from pathlib import Path
import sys
root, tmp = map(Path, sys.argv[1:])
p = root / "supabase/migrations/20261219010000_fix_admin_driver_payment_gate.sql"
lines = p.read_text().strip().splitlines()
assert lines[0].strip().lower() == "begin;"
assert lines[-1].strip().lower() == "commit;"
(tmp / "qa593-payment.sql").write_text("\n".join(lines[1:-1]) + "\n")
SQLPY

psql -X -q -v ON_ERROR_STOP=1 -v qa593_payment_sql="$fixture_dir/qa593-payment.sql" -v transition_sql="$fixture_dir/transition.sql" \
  -f "$repo_root/scripts/admin-driver-payment-confirmation-fixture.sql"
psql -X -q -v ON_ERROR_STOP=1 -f "$repo_root/scripts/admin-driver-payment-legacy-reclass-seed.sql"
full_migration="$repo_root/supabase/migrations/20261220224503_admin_full_payout_deposit_commission.sql"
before=$(psql -XAtq -c "select md5(pg_get_functiondef('public.admin_confirm_driver_payment(uuid,uuid,uuid,text,numeric,text,text,text,text)'::regprocedure) || pg_get_functiondef('private.driver_commission_position(uuid)'::regprocedure))")
sed '$s/^commit;$/rollback;/' "$full_migration" > "$fixture_dir/full-rollback.sql"
psql -X -q -v ON_ERROR_STOP=1 -f "$fixture_dir/full-rollback.sql"
after=$(psql -XAtq -c "select md5(pg_get_functiondef('public.admin_confirm_driver_payment(uuid,uuid,uuid,text,numeric,text,text,text,text)'::regprocedure) || pg_get_functiondef('private.driver_commission_position(uuid)'::regprocedure))")
[[ "$before" == "$after" ]]
[[ $(psql -XAtq -c "select to_regclass('public.driver_full_payout_settlements') is null") == t ]]
printf '%s\n' 'PASS full payout migration atomic rollback'
psql -X -q -v ON_ERROR_STOP=1 \
  -f "$full_migration" \
  -f "$repo_root/scripts/admin-driver-payment-full-payout-fixture.sql"
printf '%s\n' 'Admin Driver Payment Confirmation database fixture passed'

psql -X -q -v ON_ERROR_STOP=1 \
  -f "$repo_root/supabase/migrations/20261221164500_legacy_full_payout_reclassification.sql" \
  -f "$repo_root/scripts/admin-driver-payment-legacy-reclass-fixture.sql"
