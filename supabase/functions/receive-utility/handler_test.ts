import assert from 'node:assert/strict';
import { Webhook } from 'npm:svix@2.11.2';
import { PDFDocument } from 'npm:pdf-lib@1.17.1';
import { handle } from './handler.ts';
import { extract } from './extract.ts';

const address = '14 Example Street';
const subject = 'Alinta Energy electricity bill';
const sample = 'Supply address: ' + address +
  '\nBill period: 13 Nov 2026 to 13 Dec 2026 (31 days)\nInvoice number: TEST0012\nIssue date: 14 Dec 2026\nTotal balance $104.64\nDirect debit amount $104.64\nWill be automatically deducted on 07 Jan 2027';

Deno.test('email alone gives dates without treating a balance or debit as new charges', async () => {
  const d = await extract(subject, sample, '', address);
  assert.equal(d?.period, '2026-11-13 – 2026-12-13');
  assert.equal(d?.debit, '2027-01-07');
  assert.equal(d?.issue, '2026-12-14');
  assert.equal(d?.due, '');
  assert.equal(d?.amount, '');
});

Deno.test('synthetic Sumo statement, numeric AU dates, comma amount and separate due date', async () => {
  const text = 'Supply address: ' + address +
    ' Invoice no. G-0809 Billing period 01/05/2026 - 31/05/2026 Due date 15/06/2026 Total due $1,200.43';
  const d = await extract('Sumo gas bill', text, 'Current charges $1,200.43', address);
  assert.equal(d?.amount, '1200.43');
  assert.equal(d?.due, '2026-06-15');
  assert.equal(d?.service, 'gas');
});

Deno.test('invalid, mixed and conflicting sources cannot prefill amounts', async () => {
  for (
    const [email, pdf] of [
      [sample, 'New charges $80.00'],
      [sample, 'New charges $104.64 CR'],
      [sample, 'New charges $104.64 Balance brought forward $5.00'],
      [sample, 'New charges $104.64 Bill period 12 Nov 2026 to 13 Dec 2026'],
      [sample.replace('31 days', '30 days'), 'New charges $104.64'],
      [sample.replace('13 Nov', '31 Nov'), 'New charges $104.64'],
      [sample.replace('14 Example', '15 Example'), 'New charges $104.64'],
      [sample, 'New charges $104.64 Gas usage'],
      [sample, 'New charges $104.64 Invoice number: DIFF1223'],
      [sample, 'New charges $104.64 Total balance $75.64'],
    ]
  ) {
    assert.equal((await extract(subject, email, pdf, address))?.amount, '', pdf);
  }
  assert.equal(await extract('Alinta Energy news', 'Marketing only', '', address), null);
  assert.equal(await extract('Sumo payment reminder', sample, '', address), null);
});

Deno.test('optional AI only sees filtered words and can return a review hint', async () => {
  const d = await extract(
    subject,
    'Secret Account 12345 <tag> current usage cycle 01 May 2026 to 31 May 2026',
    '',
    address,
    '',
    (labels) => {
      assert.deepEqual(labels, ['current usage cycle']);
      return Promise.resolve(0);
    },
  );
  assert.equal(d?.hint, '2026-05-01 – 2026-05-31');
  assert.equal(d?.period, '');
  assert.equal(d?.amount, '');
});

const env = {
  UTILITY_WEBHOOK_SECRET: 'whsec_' + btoa('example-test-signing-key'),
  UTILITY_RESEND_API_KEY: 'test',
  SUPABASE_SERVICE_ROLE_KEY: 'service-test',
  SUPABASE_URL: 'https://example.invalid',
  UTILITY_INBOUND_DOMAIN: 'bills.example',
};
const key = crypto.randomUUID();
function request(to = [key + '@bills.example'], invalid = false) {
  const data = JSON.stringify({ type: 'email.received', data: { email_id: crypto.randomUUID(), to } });
  const id = crypto.randomUUID(), stamp = new Date();
  const signature = new Webhook(env.UTILITY_WEBHOOK_SECRET).sign(id, stamp, data);
  return new Request('https://example.invalid/', {
    method: 'POST',
    headers: {
      'svix-id': id,
      'svix-timestamp': String(Math.floor(stamp.getTime() / 1000)),
      'svix-signature': signature,
    },
    body: invalid ? data + ' ' : data,
  });
}

Deno.test('unsigned edits, ambiguous routing or wrong domain never fetch anything', async () => {
  let calls = 0;
  const send = () => {
    calls++;
    throw Error('No network expected');
  };
  assert.equal((await handle(request(undefined, true), env, send)).status, 401);
  await handle(request([key + '@invalid.example']), env, send);
  await handle(request([key + '@bills.example', key + '@bills.example']), env, send);
  assert.equal(calls, 0);
});

Deno.test('signed HTML email and real generated PDF become one private summary with retry-safe fingerprint', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText('Current charges $104.64', { x: 40, y: 500, size: 14 });
  const bytes = await pdf.save();
  const saved: Record<string, unknown>[] = [];
  const requestStub = (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith('resolve_utility_inbox')) return Response.json([{ property_id: 'property', address }]);
    if (u.endsWith('/attachments')) {
      return Response.json({
        data: [{
          filename: 'bill.pdf',
          content_type: 'application/pdf',
          size: bytes.length,
          download_url: 'https://cdn.resend.app/document',
        }],
      });
    }
    if (u.includes('/emails/receiving/')) {
      return Response.json({ subject, html: '<p>' + sample.replaceAll('\n', '<br>') + '</p>' });
    }
    if (u === 'https://cdn.resend.app/document') return new Response(new Uint8Array(bytes));
    if (u.endsWith('/utility_drafts')) {
      saved.push(JSON.parse(String(init?.body)));
      return saved.length === 1 ? Response.json({}) : Response.json({ code: '23505' }, { status: 409 });
    }
    throw Error('Unexpected endpoint');
  };
  const send: typeof fetch = (url, init) => Promise.resolve(requestStub(url, init));
  for (let i = 0; i < 2; i++) assert.equal((await handle(request(), env, send)).status, 204);
  assert.equal(saved.length, 2);
  assert.equal(saved[0].fingerprint, saved[1].fingerprint);
  assert.equal((saved[0].summary as { amount: string }).amount, '104.64');
  assert(!JSON.stringify(saved).includes(address));
  assert(!JSON.stringify(saved).includes('TEST0012'));
  assert.match(String(saved[0].invoice_key), /^[a-f0-9]{64}$/);
});

Deno.test('similar street names, units and a second property block a match', async () => {
  for (
    const [expected, actual] of [
      [address, address + 'well'],
      ['1/23 Example Street', '123 Example Street'],
      [address, address + ' Supply address: 15 Example Street'],
    ]
  ) {
    const d = await extract(subject, sample.replace(address, actual), 'New charges $104.64', expected);
    assert.equal(d?.wrongAddress, true);
    assert.equal(d?.amount, '');
  }
});

async function forward(mail: object, active = true) {
  const paths: string[] = [];
  const saved: Record<string, unknown>[] = [];
  const send: typeof fetch = (url, init) => {
    const u = new URL(String(url));
    paths.push(u.pathname);
    if (u.pathname.endsWith('resolve_utility_inbox')) {
      return Promise.resolve(Response.json(active ? [{ property_id: 'example', address }] : []));
    }
    if (u.host === 'api.resend.com') {
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer test');
      return Promise.resolve(Response.json(u.pathname.endsWith('/attachments') ? { data: [] } : mail));
    }
    if (u.pathname.endsWith('utility_drafts')) {
      saved.push(JSON.parse(String(init?.body)).summary);
      return Promise.resolve(Response.json({}));
    }
    throw Error('Unexpected service');
  };
  assert.equal((await handle(request(), env, send)).status, 204);
  return { paths, saved };
}

Deno.test('forwarding confirmation only saves the code and never opens links', async () => {
  const mail = {
    from: 'Gmail Team <forwarding-noreply@googlemail.com>',
    subject: 'Gmail Forwarding Confirmation',
    text: 'Confirmation code: 12345678 https://example.invalid/confirm',
  };
  const { paths, saved } = await forward(mail);
  assert.deepEqual(saved, [{ confirmation: '12345678' }]);
  assert.equal(paths.length, 3);
  assert.equal((await forward({ ...mail, from: 'example@invalid.test' })).saved.length, 0);
  assert.equal((await forward({ ...mail, text: 'Click the link' })).saved.length, 0);
  assert.equal((await forward(mail, false)).paths.length, 1);
});

Deno.test('HTML survives a plain text stub and conflicting alternatives stay unresolved', async () => {
  const html = '<p>' + sample.replaceAll('\n', '<br>') + '</p>';
  const stub = await forward({ subject, text: 'View in a browser', html });
  assert.equal(stub.saved[0].debit, '2027-01-07');
  const conflict = await forward({ subject, text: 'Direct debit date: 08 Jan 2027', html });
  assert.equal(conflict.saved[0].debit, '');
  assert.equal(conflict.saved[0].amount, '');
});

Deno.test('forwarded credit adjustment shows supplier figures but never proposes a charge', async () => {
  const mail = {
    subject: 'Fwd: Sumo gas bill',
    text:
      'Account balance $0.01 Gas charges $0.06 credit Discount(s) Adjustment $0.07 Total amount payable $0.01',
  };
  const { saved } = await forward(mail);
  assert.equal(saved[0].amount, '');
  const evidence = saved[0].evidence as Record<string, string[]>;
  assert.deepEqual(evidence.gasCharges, ['Email · -0.06']);
  assert.deepEqual(evidence.discount, ['Email · 0.07']);
  assert.deepEqual(evidence.balance, ['Email · 0.01']);
});
