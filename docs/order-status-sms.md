# Order status SMS

The first transition to `in_transit` from `assigned` or `accepted` with the same assigned driver queues the trip-start SMS. In Driver V4 this happens when the server confirms the first GPS update after the driver starts the trip. Booking, driver assignment, and driver acceptance do not queue an SMS. The first update to `delivered` queues a delivery confirmation. Both writes commit with the order transaction. The worker sends Amharic text via AfroMessage. The trip-start SMS links to the existing HALLO Web V2 customer tracking page. The delivery message uses the Addis Ababa calendar date (Gregorian) from the recorded delivery timestamp, falling back to the status change time when no timestamp is present. The longer Unicode templates can consume multiple SMS segments. The SMS feature uses the existing trip-start and delivery status writes.

## Local QA

Run `node scripts/order-status-sms-regression.mjs` to test the real migration and dispatcher with PGlite and a stub provider. To send two billable messages to the single previously verified QA phone from an isolated synthetic order, set `HALLO_SMS_TEST_TO`, `AFROMESSAGE_API_TOKEN`, `AFROMESSAGE_IDENTIFIER_ID` and `HALLO_SMS_TRACKING_BASE_URL` as server-side environment variables and add `--send-verified-test`. The script outputs the two provider message IDs on acceptance. Confirm handset delivery via AfroMessage Get Status (`DELIVRD`).

## Stage on an isolated Supabase project

1. Apply `20261227010000_order_status_sms_outbox.sql` to the QA project, with the existing HALLO order schema in place.
2. Set Edge Function secrets `HALLO_SMS_MODE=test`, `HALLO_SMS_TEST_TO` (one verified recipient in +251 format), `AFROMESSAGE_API_TOKEN`, `AFROMESSAGE_IDENTIFIER_ID`, and `HALLO_SMS_DISPATCH_SECRET` (a dedicated random secret of at least 32 bytes). Set `HALLO_SMS_TRACKING_BASE_URL` to the project’s HTTPS HALLO Web V2 entry point. The dispatcher appends the existing `#track/<tracking-id>` route. Set `AFROMESSAGE_SENDER_NAME` if using an approved sender.
3. Deploy with `supabase functions deploy order-status-sms --project-ref <QA_PROJECT_REF> --no-verify-jwt`. The worker authenticates each request using the dedicated secret. The mode and recipient come from server configuration.
4. In the QA project's Vault, create secrets named `hallo_order_sms_dispatch_url` (the QA project's `/functions/v1/order-status-sms` URL) and `hallo_order_sms_dispatch_secret` (the same dedicated secret). Run the scheduler SQL below using the QA project's SQL editor. The project's existing notification infrastructure supplies `pg_cron` and `pg_net`.
5. Place one QA order using the configured phone, assign a driver, have the driver start the trip, then complete delivery. Verify each outbox row becomes `accepted` and check the provider's separate handset delivery status.

```sql
select cron.schedule('hallo-order-status-sms', '* * * * *', $job$
  select net.http_post(
    url := endpoint.decrypted_secret,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-hallo-sms-dispatch-secret', credential.decrypted_secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  )
  from vault.decrypted_secrets endpoint
  cross join vault.decrypted_secrets credential
  where endpoint.name = 'hallo_order_sms_dispatch_url'
    and credential.name = 'hallo_order_sms_dispatch_secret';
$job$);
```

Pause the scheduler with `select cron.unschedule('hallo-order-status-sms');`. Unset `HALLO_SMS_MODE` to disable manual calls too. Schedule activation and production deployment are separate from applying the migration.

## Live rollout and operations

Live mode requires the approved `AFROMESSAGE_SENDER_NAME` and an AfroMessage account approved for sending to customers. Each SMS uses the mobile number stored on the order. For Shipper and Web orders linked to an account, the number must also match that account’s profile phone or confirmed Supabase Auth phone at claim time. Admin bookings and approved Partner orders without a linked customer account use the contact number recorded by staff or copied from the partner pickup contact. The tracking page still requires an account with access to the order, so a recipient of an unlinked order can receive the SMS but cannot look up that order in Web V2. Use test mode on a separate project.

The dispatcher only claims events from the previous 24 hours. The migration does not backfill orders. If applying it before enabling the scheduler, review queued events from this window before enabling live dispatch. Accepted rows record the provider ID, so acceptance is distinguishable from handset delivery. For rejected rows, check configuration with AfroMessage. For `needs_review`, check the provider logs before any manual resend. An interrupted claim moves to `needs_review` after ten minutes and is never retried automatically.
