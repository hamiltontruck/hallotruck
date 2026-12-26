import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createAfroMessageSender, dispatchOrderStatusSms, parseTrackingBase } from '../supabase/functions/order-status-sms/dispatch.mjs';

const liveTest = process.argv.includes('--send-verified-test');
const recipient = liveTest ? process.env.HALLO_SMS_TEST_TO?.trim() : '+251911000001';
const token = liveTest ? process.env.AFROMESSAGE_API_TOKEN?.trim() : 'test-token';
const identifier = liveTest ? process.env.AFROMESSAGE_IDENTIFIER_ID?.trim() : 'test-identifier';
assert.match(recipient ?? '', /^\+251[79]\d{8}$/, 'Set HALLO_SMS_TEST_TO to the verified QA number');
assert.ok(token && identifier, 'Set the AfroMessage token and identifier in the environment');
const trackingBase = parseTrackingBase(liveTest ? process.env.HALLO_SMS_TRACKING_BASE_URL?.trim() : 'https://qa.example.test/customer/');
assert.ok(trackingBase, 'Set HALLO_SMS_TRACKING_BASE_URL to the HTTPS HALLO Web V2 entry point');
for (const invalid of ['http://hallo.example', 'https://hallo.example/#track', 'https://hallo.example/?token=1', 'https://user@hallo.example']) {
  assert.equal(parseTrackingBase(invalid), null);
}

const db = new PGlite();
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tracking = liveTest ? `HT-QA-${crypto.randomUUID().slice(0, 8).toUpperCase()}` : 'HT-QA-SMS';

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, phone text, phone_confirmed_at timestamptz);
    create table public.profiles (id uuid primary key, phone text);
    create type public.order_status as enum ('placed', 'assigned', 'accepted', 'in_transit', 'delivered', 'cancelled');
    create table public.orders (
      id uuid primary key,
      customer_id uuid,
      customer_phone text,
      tracking_id text,
      status public.order_status,
      driver_id uuid,
      delivered_at timestamptz
    );
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/20261227010000_order_status_sms_outbox.sql', import.meta.url), 'utf8'));

  const addOrder = (order, phone = recipient, status = 'placed', customer = id(10), trackingId = tracking) =>
    db.query('insert into orders (id, customer_id, customer_phone, tracking_id, status) values ($1,$2,$3,$4,$5)', [id(order), customer, phone, trackingId, status]);
  const setStatus = (order, status) =>
    db.query('update orders set status = $2 where id = $1', [id(order), status]);
  const assignDriver = (order) =>
    db.query("update orders set status = 'assigned', driver_id = $2 where id = $1", [id(order), id(88)]);
  const startTrip = async (order) => {
    await assignDriver(order);
    await setStatus(order, 'accepted');
    await setStatus(order, 'in_transit');
  };
  const getOutbox = async () => (await db.query(
    'select event, state, provider_message_id from app_private.order_status_sms_outbox order by created_at, id',
  )).rows;
  const claim = async (mode = 'test', testTo = recipient) =>
    (await db.query('select * from claim_order_status_sms($1,$2)', [mode, testTo])).rows[0];
  const finish = async (outboxId, result) => {
    const { rows } = await db.query('select finish_order_status_sms($1,$2,$3) as finished', [
      outboxId, result.state, result.messageId,
    ]);
    assert.equal(rows[0].finished, true);
  };

  await addOrder(90);
  await db.exec('begin');
  await startTrip(90);
  await db.exec('rollback');
  const otherRecipient = recipient === '+251911000002' ? '+251911000003' : '+251911000002';
  await addOrder(4, 'invalid');
  await startTrip(4);
  await addOrder(6, recipient, 'delivered');
  await addOrder(8, recipient, 'in_transit');
  await addOrder(9);
  await setStatus(9, 'accepted');
  await setStatus(9, 'in_transit');
  await addOrder(7, otherRecipient);
  await addOrder(1, `0${recipient.slice(4, 6)} ${recipient.slice(6)}`);
  assert.deepEqual(await getOutbox(), [], 'Booking and unassigned trips do not queue SMS');
  await assignDriver(1);
  assert.deepEqual(await getOutbox(), [], 'Assignment alone does not queue SMS');
  await setStatus(1, 'accepted');
  assert.deepEqual(await getOutbox(), [], 'Acceptance alone does not queue SMS');
  await startTrip(7);
  await setStatus(1, 'in_transit');
  await setStatus(1, 'in_transit');
  await setStatus(1, 'accepted');
  await setStatus(1, 'in_transit');
  const deliveredAt = liveTest ? new Date().toISOString() : '2026-12-26T21:01:00Z';
  await db.query(
    "update orders set status = 'delivered', delivered_at = $2 where id = $1",
    [id(1), deliveredAt],
  );
  await setStatus(1, 'delivered');
  await setStatus(1, 'in_transit');
  await setStatus(1, 'delivered');
  assert.deepEqual((await getOutbox()).map((row) => row.event), ['in_transit', 'in_transit', 'delivered']);

  await assert.rejects(claim('test', null), /Invalid SMS dispatch mode/);
  assert.equal(await claim('live', null), undefined);
  for (const role of ['anon', 'authenticated', 'service_role']) {
    const { rows } = await db.query(`
      select has_table_privilege($1, 'app_private.order_status_sms_outbox', 'select') as can_read,
        has_function_privilege($1, 'public.claim_order_status_sms(text,text)', 'execute') as can_claim,
        has_function_privilege($1, 'public.finish_order_status_sms(uuid,text,uuid)', 'execute') as can_finish
    `, [role]);
    assert.deepEqual(rows[0], { can_read: false, can_claim: role === 'service_role', can_finish: role === 'service_role' });
  }

  const providerRequests = [];
  const send = createAfroMessageSender({
    token, identifier, trackingBase,
    sender: liveTest ? process.env.AFROMESSAGE_SENDER_NAME?.trim() ?? '' : '',
    isTest: true,
    fetcher: liveTest ? fetch : async (url, options) => {
      assert.equal(url, 'https://api.afromessage.com/api/send');
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.Authorization, 'Bearer test-token');
      providerRequests.push(JSON.parse(options.body));
      // A second worker must not claim either the in-flight event or its successor.
      if (providerRequests.length === 1) assert.equal(await claim(), undefined);
      return Response.json({ acknowledge: 'success', response: { message_id: id(providerRequests.length) } });
    },
  });
  assert.deepEqual(await dispatchOrderStatusSms({ claim, finish, send }), {
    accepted: 2, rejected: 0, needs_review: 0,
  });
  assert.equal(await claim(), undefined);

  const accepted = (await getOutbox()).filter((row) => row.state === 'accepted');
  assert.equal(accepted.length, 2);
  assert.notEqual(accepted[0].provider_message_id, accepted[1].provider_message_id);
  if (liveTest) {
    for (const row of accepted) console.log(`${row.event}: provider accepted ${row.provider_message_id}`);
    console.log(`Synthetic order ${tracking}`);
  } else {
    assert.deepEqual(providerRequests, [
      { from: identifier, sender: '', to: recipient, callback: '',
        message: `HALLO TEST: ጭነትዎ ወደ መድረሻው ጉዞ ጀምሯል።

የመከታተያ ቁጥር፡ ${tracking}

ጭነትዎን ለመከታተል፡ https://qa.example.test/customer/#track/${tracking}

ለደህንነትዎ ሲባል እባክዎ የመከታተያ ቁጥርዎን እና ሊንኩን ለሌላ ሰው አያጋሩ።

HALLOን ስለመረጡ እናመሰግናለን!` },
      { from: identifier, sender: '', to: recipient, callback: '',
        message: `HALLO TEST: ጭነትዎ በተሳካ ሁኔታ መድረሻው ላይ ደርሷል።

የመከታተያ ቁጥር፡ ${tracking}
የደረሰበት ቀን፡ 2026-12-27

ለደህንነትዎ ሲባል እባክዎ የመከታተያ ቁጥርዎን ለሌላ ሰው አያጋሩ።

HALLOን ስለመረጡ እናመሰግናለን!` },
    ]);

    await db.query('insert into auth.users values ($1,$2,now())', [id(10), otherRecipient.slice(1)]);
    const verifiedJob = await claim('live', null);
    assert.equal(verifiedJob.recipient, otherRecipient);
    await db.query(`
      update app_private.order_status_sms_outbox set claimed_at = now() - interval '11 minutes'
      where id = $1
    `, [verifiedJob.id]);
    assert.equal(await claim('live', null), undefined);
    assert.equal((await getOutbox())[0].state, 'needs_review');

    // Verify the accountless booking assumption against the production insert policy.
    const hardeningPath = '../supabase/migrations/20260913151910_security_rls_final_hardening.sql';
    const policies = await readFile(new URL(hardeningPath, import.meta.url), 'utf8');
    const insertPolicy = policies.match(/create policy "orders insert authorized"[\s\S]+?;/)?.[0];
    assert.ok(insertPolicy);
    await db.exec(`
      create schema private;
      create function private.is_admin_or_ceo() returns boolean
        language sql stable as $$ select false $$;
      create function auth.uid() returns uuid
        language sql stable as $$ select '${id(31)}'::uuid $$;
      grant usage on schema private, auth to authenticated;
      grant insert on public.orders to authenticated;
      alter table public.orders enable row level security;
      ${insertPolicy}
      set role authenticated;
    `);
    await assert.rejects(addOrder(29, '+251911000029', 'placed', null), /row-level security/);
    await db.exec('reset role');

    // Each order entry point stores the intended recipient on the same orders table.
    const channels = [
      { number: 21, trackingId: 'HT-SHIPPER-21', customer: id(31), phone: '+251911000021' },
      { number: 22, trackingId: 'HT-ADMIN-22', customer: null, phone: '+251911000022' },
      { number: 23, trackingId: 'HT-WEB-23', customer: id(33), phone: '+251911000023' },
      { number: 24, trackingId: 'HT-PARTNER-24', customer: null, phone: '+251911000024' },
    ];
    for (const { number, trackingId, customer, phone } of channels) {
      if (customer) await db.query('insert into profiles values ($1,$2)', [customer, '0' + phone.slice(4)]);
      await addOrder(number, phone, 'placed', customer, trackingId);
      await startTrip(number);
      await setStatus(number, 'delivered');
    }
    await addOrder(25, '+251911000025', 'placed', id(31), 'HT-MISMATCH-25');
    await startTrip(25);
    await addOrder(26, '+251911000026', 'placed', null, 'HT-CHANGED-26');
    await startTrip(26);
    await db.query('update orders set customer_phone = $2 where id = $1', [id(26), '+251911000027']);
    const received = [];
    for (let batch = 0; batch < 3; batch++) {
      await dispatchOrderStatusSms({
        claim: () => claim('live', null),
        finish,
        async send(job) {
          received.push([job.tracking_id, job.recipient, job.event]);
          return { state: 'accepted', messageId: id(100 + received.length) };
        },
      });
    }
    assert.deepEqual(received, channels.flatMap(({ trackingId, phone }) => [
      [trackingId, phone, 'in_transit'],
      [trackingId, phone, 'delivered'],
    ]));

    const sample = { event: 'in_transit', recipient, tracking_id: tracking };
    for (const [fetcher, expectedState] of [
      [async () => Response.json({ acknowledge: 'error' }), 'rejected'],
      [async () => Response.json({ acknowledge: 'success', response: {} }), 'needs_review'],
      [async () => new Response(null, { status: 503 }), 'needs_review'],
      [async () => { throw new Error('connection closed'); }, 'needs_review'],
    ]) {
      const provider = createAfroMessageSender({ token, identifier, sender: '', isTest: true, trackingBase, fetcher });
      assert.deepEqual(await provider(sample), { state: expectedState, messageId: null });
    }
  }
  console.log('Order SMS workflow regression passed');
} finally {
  await db.close();
}
