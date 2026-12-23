from pathlib import Path
import re
import sys

root, output = map(Path, sys.argv[1:])
sources = (
    ("supabase/migrations/20260827101439_immutable_financial_corrections.sql", "admin_platform_commission_accruals"),
    ("supabase/migrations/20260829013000_lock_customer_cancel_and_charge_unpaid_commission.sql", "audit_unpaid_trip_commission"),
    ("supabase/migrations/20260828120000_assigned_driver_payment_confirmation_gate.sql", "admin_review_customer_payment"),
    ("supabase/migrations/20260828120000_assigned_driver_payment_confirmation_gate.sql", "driver_report_payment_not_received"),
    ("supabase/migrations/20260828130612_reconcile_corrected_escrow_sources.sql", "driver_confirm_verified_payment"),
    ("20260819_platform_commission_accrual.sql", "populate_driver_payment_confirmation_financials"),
    ("supabase/migrations/20260827101439_immutable_financial_corrections.sql", "admin_update_payment_event"),
    ("supabase/migrations/20260824215130_harden_and_unify_payment_financial_rules.sql", "admin_record_payment"),
    ("supabase/migrations/20260827101439_immutable_financial_corrections.sql", "admin_reverse_payment"),
    ("supabase/migrations/20260827101439_immutable_financial_corrections.sql", "driver_commission_charged_total"),
)
functions = []
for source, name in sources:
    sql = (root / source).read_text()
    schema = "private" if name in {"driver_commission_charged_total", "audit_unpaid_trip_commission"} else "public"
    start = sql.index("create or replace function " + schema + "." + name + "(")
    opening = re.search(r"(?im)^as (\$[a-z0-9_]*\$)", sql[start:])
    delimiter = opening.group(1) + ";"
    end = sql.index(delimiter, start + opening.end()) + len(delimiter)
    functions.append(sql[start:end])
reference = (root / "supabase/migrations/20260830022800_harden_payment_reference_integrity.sql").read_text()
reference = reference.split("create table if not exists private.payment_reference_registry", 1)[1]
reference = "create table if not exists private.payment_reference_registry" + reference.split("-- All payment mutations", 1)[0]
(output / "transition.sql").write_text("\n".join(functions) + "\n" + reference + """
create trigger fixture_financials before insert on public.driver_payment_confirmations
for each row execute function public.populate_driver_payment_confirmation_financials();
create trigger fixture_audit_trip_payment after insert on public.driver_trip_payment_results
for each row execute function private.audit_unpaid_trip_commission();
""")
