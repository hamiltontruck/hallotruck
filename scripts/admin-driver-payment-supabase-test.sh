#!/usr/bin/env bash
set -euo pipefail
umask 077

repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
qa_dir=$(mktemp -d)
cd "$qa_dir"
trap 'supabase stop --no-backup >/dev/null 2>&1 || true; cd /; rm -rf -- "$qa_dir"' EXIT

supabase init
# A fresh directory prevents replaying unrelated historical migrations or jobs.
supabase start -x studio,edge-runtime,imgproxy,logflare,vector,supavisor,realtime > "$qa_dir/start.log" 2>&1 || {
  echo "Local Supabase did not start"
  exit 1
}
supabase status -o env > "$qa_dir/local.env"
source "$qa_dir/local.env"
[[ "$API_URL" =~ ^http://(127\.0\.0\.1|localhost):[0-9]+$ ]]
[[ "$DB_URL" =~ ^postgresql://[^/]+@(127\.0\.0\.1|localhost):[0-9]+/postgres$ ]]
export API_URL DB_URL ANON_KEY SERVICE_ROLE_KEY

python3 "$repo_root/scripts/admin-driver-payment-confirmation-baseline.py" "$repo_root" "$qa_dir"
psql "$DB_URL" -Xq -v ON_ERROR_STOP=1 \
  -c 'create schema if not exists private' \
  -f "$repo_root/scripts/admin-driver-payment-confirmation-schema.sql" \
  -f "$qa_dir/transition.sql" \
  -f "$repo_root/supabase/migrations/20261203211722_admin_delivery_completion_exception.sql" -f - <<'SQL'
revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.is_admin_or_ceo() to authenticated;
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('driver-commission-receipts','driver-commission-receipts',false,10485760,
  array['image/jpeg','image/png','image/webp','application/pdf']);
create policy qa_driver_receipt_insert on storage.objects for insert to authenticated
with check (bucket_id = 'driver-commission-receipts' and split_part(name,'/',1) = auth.uid()::text);
create policy qa_driver_receipt_read on storage.objects for select to authenticated
using (bucket_id = 'driver-commission-receipts'
  and (split_part(name,'/',1) = auth.uid()::text or private.is_admin_or_ceo()));
SQL

migrations="$repo_root/supabase/migrations"
first="$migrations/20261215190000_admin_driver_payment_confirmation.sql"
second="$migrations/20261215190100_admin_driver_payment_reconciliation.sql"
# Verify DDL rollback against the baseline, then reapply the exact files.
for migration in "$first" "$second"; do
  sed '$s/^commit;$/rollback;/' "$migration" > "$qa_dir/rollback.sql"
  psql "$DB_URL" -Xq -v ON_ERROR_STOP=1 -f "$qa_dir/rollback.sql"
  if [[ "$migration" == "$first" ]]; then
    absent=$(psql "$DB_URL" -XAtq -c "select to_regprocedure('private.effective_payment_amount(uuid)') is null and to_regclass('public.admin_driver_payment_confirmation_events') is null")
  else
    absent=$(psql "$DB_URL" -XAtq -c "select to_regclass('public.driver_commission_withholding_credits') is null and to_regprocedure('public.admin_reverse_payment_before_592(uuid,numeric,text,text,uuid)') is null")
  fi
  [[ "$absent" == t ]]
  psql "$DB_URL" -Xq -v ON_ERROR_STOP=1 -f "$migration"
done
echo 'PASS migration rollback and reapply'
psql "$DB_URL" -Xq -v ON_ERROR_STOP=1 \
  -f "$migrations/20261219010000_fix_admin_driver_payment_gate.sql"

echo 'PASS PR 593 payment migration applied'
psql "$DB_URL" -Xq -v ON_ERROR_STOP=1 -f "$migrations/20261219010100_fix_admin_delivery_evidence.sql"
echo 'PASS PR 593 delivery evidence migration applied'
psql "$DB_URL" -Xq -v ON_ERROR_STOP=1 -f - <<'SQL'
grant select on public.orders,
  public.delivery_proofs,
  public.admin_delivery_completions,
  public.driver_trip_payment_results
to authenticated;
SQL
echo 'PASS QA fixture read permissions configured'


node "$repo_root/scripts/admin-driver-payment-supabase-test.mjs"
