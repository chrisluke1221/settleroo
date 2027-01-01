import { Webhook } from 'npm:svix@2.11.2';
import { convert } from 'npm:html-to-text@10.0.1';
import { extractText, getDocumentProxy } from 'npm:unpdf@3.1.0';
import { extract } from './extract.ts';

export type Config = {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  UTILITY_RESEND_API_KEY: string;
  UTILITY_WEBHOOK_SECRET: string;
  UTILITY_INBOUND_DOMAIN: string;
  OPENAI_API_KEY?: string;
  UTILITY_LABEL_MODEL?: string;
};
type Attachment = { filename: string; content_type: string; size: number; download_url: string };
type Route = { property_id: string; address: string; ai_labels: boolean };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxPdf = 5 * 1024 * 1024;
const accepted = () => new Response(null, { status: 204 });
async function digest(value: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('');
}
async function readPdf(item: Attachment, send: typeof fetch) {
  const url = new URL(item.download_url);
  if (url.origin !== 'https://cdn.resend.app' || item.size > maxPdf) throw Error('Unsupported PDF');
  const res = await send(url, { redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (!res.ok || !res.body) throw Error('Download failed');
  const data = new Uint8Array(maxPdf);
  let used = 0;
  for await (const bytes of res.body) {
    if (used + bytes.length > maxPdf) throw Error('Too large');
    data.set(bytes, used);
    used += bytes.length;
  }
  if (new TextDecoder().decode(data.subarray(0, 5)) !== '%PDF-') throw Error('Invalid PDF');
  const file = await getDocumentProxy(data.slice(0, used));
  try {
    if (file.numPages > 12) throw Error('Too many pages');
    const { text } = await extractText(file, { mergePages: true });
    if (!text.trim() || text.length > 100000) throw Error('Needs manual review');
    return text;
  } finally {
    await file.loadingTask.destroy();
  }
}

async function choose(labels: string[], env: Config, send: typeof fetch) {
  const res = await send('https://api.openai.com/v1/responses', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(4500),
    headers: { Authorization: 'Bearer ' + env.OPENAI_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: env.UTILITY_LABEL_MODEL,
      store: false,
      instructions:
        'Choose the unique current utility service period label. Return its zero-based index, or -1 for ambiguity, previous periods, plan dates, or payment dates.',
      input: JSON.stringify(labels),
      text: {
        format: {
          type: 'json_schema',
          name: 'period_label',
          strict: true,
          schema: {
            type: 'object',
            properties: { index: { type: 'integer' } },
            additionalProperties: false,
            required: ['index'],
          },
        },
      },
    }),
  });
  if (!res.ok) return -1;
  const data = await res.json();
  if (data.status !== 'completed') return -1;
  for (const item of data.output || []) {
    for (const part of item.content || []) {
      if (part.type === 'output_text') return JSON.parse(part.text).index;
    }
  }
  return -1;
}

export async function handle(req: Request, env: Config, send: typeof fetch = fetch) {
  if (req.method !== 'POST') return new Response(null, { status: 405 });
  if (
    !env.UTILITY_WEBHOOK_SECRET || !env.UTILITY_INBOUND_DOMAIN || !env.UTILITY_RESEND_API_KEY ||
    !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY
  ) return new Response(null, { status: 503 });
  let event;
  try {
    const raw = await req.text();
    new Webhook(env.UTILITY_WEBHOOK_SECRET).verify(raw, {
      'svix-id': req.headers.get('svix-id') || '',
      'svix-timestamp': req.headers.get('svix-timestamp') || '',
      'svix-signature': req.headers.get('svix-signature') || '',
    });
    event = JSON.parse(raw) as { type: string; data: { to: string[]; email_id: string } };
  } catch {
    return new Response(null, { status: 401 });
  }
  if (event.type !== 'email.received') return accepted();
  const id = event.data?.email_id;
  if (!uuid.test(id) || !Array.isArray(event.data?.to) || event.data.to.length !== 1) return accepted();
  const recipient = String(event.data.to[0]).toLowerCase();
  const [alias, domain] = recipient.split('@');
  if (!uuid.test(alias) || recipient !== alias + '@' + env.UTILITY_INBOUND_DOMAIN.toLowerCase() || !domain) {
    return accepted();
  }

  const db = (path: string, body: object) =>
    send(env.SUPABASE_URL + '/rest/v1/' + path, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json',
        Prefer: path.startsWith('rpc') ? 'return=representation' : 'return=minimal',
      },
      body: JSON.stringify(body),
    });
  const received = async (path = '') => {
    const res = await send('https://api.resend.com/emails/receiving/' + id + path, {
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + env.UTILITY_RESEND_API_KEY },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw Error('Receive failed');
    return res.json();
  };
  try {
    const lookup = await db('rpc/resolve_utility_inbox', { p_key: alias });
    if (!lookup.ok) throw Error('Lookup failed');
    const [route]: Route[] = await lookup.json();
    if (!route) return accepted();
    const mail = await received();
    // Some forwarded messages have a short plain-text stub and a full
    // HTML bill. Treat both representations as a single source of evidence.
    const plain = String(mail.text || '').trim();
    const html = convert(String(mail.html || ''), {
      wordwrap: false,
      selectors: [{ selector: 'a', options: { ignoreHref: true } }, { selector: 'img', format: 'skip' }],
    }).trim();
    const body = [plain, html].filter(Boolean).join('\n');
    const subject = String(mail.subject || '').slice(0, 500);
    let summary;
    // Forwarding setup is separate from bill processing. Never follow links.
    if (
      /(?:^|<)forwarding-noreply@googlemail\.com>?$/i.test(mail.from || '') &&
      /forwarding confirmation/i.test(subject)
    ) {
      const code = body.match(/confirmation code\s*:?\s*(\d{5,16})\b/i)?.[1] ||
        subject.match(/#(\d{5,16})\b/)?.[1];
      if (!code) return accepted();
      summary = { confirmation: code };
    } else {
      const files = await received('/attachments');
      const pdfs: Attachment[] = files.data.filter((f: Attachment) =>
        f.content_type === 'application/pdf' || /\.pdf$/i.test(f.filename || '')
      );
      let pdf = '', warning = '';
      if (files.has_more || pdfs.length > 1) {
        warning = 'Multiple documents. Check the original attachments individually.';
      } else if (pdfs.length === 1) {
        try {
          pdf = await readPdf(pdfs[0], send);
        } catch {
          warning = 'PDF unavailable, scanned or unsupported. Review the original.';
        }
      } else warning = 'No PDF found. Check the original statement before entering charges.';
      if (body.length > 100000) {
        warning = 'Long message. Check the full original before entering charges.';
      }
      const allowAI = route.ai_labels && env.OPENAI_API_KEY && env.UTILITY_LABEL_MODEL;
      summary = await extract(
        subject,
        body.slice(0, 100000),
        pdf,
        route.address,
        warning,
        allowAI ? (labels) => choose(labels, env, send) : undefined,
      );
      if (!summary) return accepted();
    }
    const invoice = 'invoice' in summary && summary.invoice && summary.provider
      ? await digest(route.property_id + '|' + summary.provider + '|' + summary.invoice)
      : null;
    // Keep only the property-scoped invoice digest. Do not persist the
    // reference or its per-source copies in a reviewable draft.
    const draft = 'invoice' in summary
      ? { ...summary, invoice: undefined, evidence: { ...summary.evidence, invoice: undefined } }
      : summary;
    // Message UUID handles retries. A second forward of the same invoice with
    // the same evidence collapses too. Different evidence stays reviewable.
    const fingerprint = await digest(
      JSON.stringify({
        ...draft,
        hint: undefined,
        reference: invoice || await digest(body),
      }),
    );
    const result = await db('utility_drafts', {
      property_id: route.property_id,
      message_id: id,
      invoice_key: invoice,
      fingerprint,
      summary: draft,
    });
    if (!result.ok) {
      if (result.status === 409 && (await result.json()).code === '23505') return accepted();
      throw Error('Intake failed');
    }
    return accepted();
  } catch {
    // No raw mail, account numbers, signed URLs or credentials in logs.
    return new Response('Retry later', { status: 503 });
  }
}
