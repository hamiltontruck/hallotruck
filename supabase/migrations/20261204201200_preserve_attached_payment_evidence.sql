-- Storage cleanup must see linked evidence even after the uploader loses payment read access.
create function private.own_payment_receipt_is_unlinked(p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and pg_catalog.split_part(p_path, '/', 1) = auth.uid()::text
    and not exists (
      select 1 from public.payments payment where payment.receipt_path = p_path
    );
$$;

revoke all on function private.own_payment_receipt_is_unlinked(text) from public, anon;
grant execute on function private.own_payment_receipt_is_unlinked(text) to authenticated;

drop policy "payment receipts customer cleanup" on storage.objects;
create policy "payment receipts customer cleanup"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'payment-receipts'
    and private.own_payment_receipt_is_unlinked(name)
  );
