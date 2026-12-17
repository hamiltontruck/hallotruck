#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
fixture_dir=$(mktemp -d /tmp/hallo-payment-XXXXXX)
export PGHOST="$fixture_dir" PGDATA="$fixture_dir/data" PGDATABASE=postgres PGPORT=5432
export PGUSER="$(id -un)"
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGPASSWORD
trap 'pg_ctl -w -m fast stop >/dev/null 2>&1 || true; rm -rf -- "$fixture_dir"' EXIT

python3 - "$repo_root" "$fixture_dir" <<'PY'
from pathlib import Path
import re
import sys

root, output = map(Path, sys.argv[1:])
sources = (
    ("20260819_platform_commission_accrual.sql", "populate_driver_payment_confirmation_financials"),
    ("supabase/migrations/20260827101439_immutable_financial_corrections.sql", "admin_update_payment_event"),
)
functions = []
for source, name in sources:
    sql = (root / source).read_text()
    start = sql.index("create or replace function public." + name + "(")
    opening = re.search(r"(?im)^as (\$[a-z0-9_]*\$)", sql[start:])
    delimiter = opening.group(1) + ";"
    end = sql.index(delimiter, start + opening.end()) + len(delimiter)
    functions.append(sql[start:end])
(output / "transition.sql").write_text("\n".join(functions) + """
create trigger fixture_financials before insert on public.driver_payment_confirmations
for each row execute function public.populate_driver_payment_confirmation_financials();
""")
PY

initdb --auth=peer --no-locale --encoding=UTF8 >/dev/null
pg_ctl -w -l "$fixture_dir/server.log" \
  -o "-c listen_addresses='' -c unix_socket_directories=$PGHOST -c unix_socket_permissions=0700" start >/dev/null
psql -X -q -v ON_ERROR_STOP=1 -v transition_sql="$fixture_dir/transition.sql" \
  -f "$repo_root/scripts/admin-driver-payment-confirmation-fixture.sql"
printf '%s\n' 'Admin Driver Payment Confirmation database fixture passed'
