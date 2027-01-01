// Only labelled document evidence is extracted. A provider balance is not
// necessarily the charge for this period. All amounts here are plain strings.
const DATE = String.raw`\d{1,2}(?:[ /-])(?:[a-z]{3,9}|\d{1,2})(?:[ /-])\d{4}`;
const PERIOD = '(' + DATE + ')\\s*(?:to|[-–—])\\s*(' + DATE + ')(?:\\s*\\((\\d+) days?\\))?';
const PRICE = String.raw`\$\s*((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?![\d.,])`;
const clean = (value: string) => value.replace(/\s+/g, ' ').trim();
const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
function calendar(raw: string) {
  const [day, name, year] = raw.toLowerCase().split(/[- /]/);
  const month = /^\d+$/.test(name) ? Number(name) : months.indexOf(name.slice(0, 3)) + 1;
  const iso = [year, String(month).padStart(2, '0'), day.padStart(2, '0')].join('-');
  const date = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : '';
}

function labelled(text: string, label: string, capture: string) {
  return [...text.matchAll(new RegExp('\\b(?:' + label + ')\\s*:?\\s*' + capture, 'gi'))];
}
const unique = (values: string[]) => [...new Set(values)];
const canon = (s: string) => s.toLowerCase().replace(/[^\da-z]/g, '');
type Source = { name: string; text: string };
type LabelHelper = (labels: string[]) => Promise<number>;
export async function extract(
  subject: string,
  body: string,
  pdf: string,
  address: string,
  pdfWarning = '',
  choosePeriod?: LabelHelper,
) {
  const sources: Source[] = [{ name: 'Email', text: clean(body) }, { name: 'PDF', text: clean(pdf) }].filter(
    (s) => s.text,
  );
  const all = [subject, ...sources.map((s) => s.text)].join(' ');
  const providers = ['Alinta Energy', 'Sumo'].filter((_, i) =>
    (i === 0 ? /\balinta(?:\s*energy)?\b/i : /\bsumo\b/i).test(all)
  );
  if (!providers.length || !/\b(bill|invoice|statement|direct debit|amount due)\b/i.test(all)) return null;
  if (/\b(payment receipt|payment reminder|overdue reminder|payment received)\b/i.test(subject)) return null;
  const provider = providers.length === 1 ? providers[0] : '';
  const flags: string[] = pdfWarning ? [pdfWarning] : [];
  const evidence: Record<string, string[]> = {};
  const conflicts = new Set<string>();
  function field(key: string, label: string, values: (s: string) => string[]) {
    const hits = sources.flatMap(({ name, text }) => values(text).map((value) => ({ name, value })));
    const alternatives = unique(hits.map((h) => h.value));
    evidence[key] = unique(hits.map((h) => h.name + ' · ' + (h.value || 'unreadable')));
    if (alternatives.length > 1 || alternatives.includes('')) {
      conflicts.add(key);
      flags.push('Check ' + label + ' against the original statement.');
      return '';
    }
    return alternatives[0] || '';
  }
  const invoice = field(
    'invoice',
    'invoice number',
    (s) =>
      labelled(s, 'invoice (?:number|no\\.?)|invoice #', '([a-z0-9][a-z0-9-]{3,49})\\b').map((m) =>
        m[1].toUpperCase()
      ),
  );
  const serviceTypes = unique(
    [...all.matchAll(/\b(electricity|gas)\s+(?:account|bill|usage|supply|charges|statement)\b/gi)].map((m) =>
      m[1].toLowerCase()
    ),
  );
  const service = serviceTypes.length === 1 ? serviceTypes[0] : '';
  if (!service) flags.push('Confirm one utility type and service period.');
  // Keep unit separators and require the final token to end. Street and
  // Streetwell, or unit 1/23 and number 123, must never match by prefix.
  const addressKey = (s: string) => clean(s.toLowerCase().replace(/[^a-z0-9/]+/g, ' '));
  const addressHits = sources.flatMap(({ text }) =>
    text.split(/\b(?:supply|service|property) address\b\s*:?\s*/i).slice(1)
      .map((part) => addressKey(part.slice(0, 180)))
  );
  const expected = addressKey(address);
  const addressMatch = canon(expected).length >= 8 && addressHits.length > 0 &&
    addressHits.every((s) => s === expected || s.startsWith(expected + ' '));
  const wrongAddress = !addressMatch && addressHits.length > 0;
  if (!addressMatch) flags.push('Supply address missing or different. Check the property before continuing.');
  const asDate = (label: string) => (s: string) =>
    labelled(s, label, '(' + DATE + ')\\b').map((m) => calendar(m[1]));
  const issue = field('issue', 'issue date', asDate('issue date|date of issue|bill issued'));
  const due = field('due', 'provider due date', asDate('(?:payment )?due date|payment due(?: on)?|pay by'));
  const debit = field(
    'debit',
    'scheduled debit date',
    asDate('automatically deducted on|direct debit date|direct debit on'),
  );
  function range(m: RegExpMatchArray) {
    const start = calendar(m[1]), end = calendar(m[2]);
    const days = 1 + (Date.parse(end) - Date.parse(start)) / 86400000;
    return start && end && days > 0 && (!m[3] || days === Number(m[3])) ? start + ' – ' + end : '';
  }
  const period = field(
    'period',
    'billing period',
    (s) => labelled(s, 'bill(?:ing)? period|supply period|service period|usage period', PERIOD).map(range),
  );
  // AI may point to a candidate range, never fill a field. Only a fixed
  // vocabulary of label words is allowed to leave this function.
  let hint = '';
  if (!period && !conflicts.has('period') && choosePeriod) {
    const options = sources.flatMap(({ text }) =>
      [...text.matchAll(new RegExp(PERIOD, 'gi'))].map((m) => ({
        value: range(m),
        label: (text.slice(Math.max(0, (m.index || 0) - 50), m.index).toLowerCase().match(
          /\b(?:service|meter|billing|bill|electricity|gas|reading|previous|next|current|usage|balance|dates|charge|charges|period|from|payment|supply|plan|tariff|estimate|statement|cycle|for|between)\b/g,
        ) || []).join(' '),
      }))
    ).filter((o) => o.label && o.value).slice(0, 6);
    if (options.length) {
      const i = await choosePeriod(options.map((o) => o.label)).catch(() => -1);
      if (Number.isInteger(i) && options[i]) hint = options[i].value;
    }
  }
  const price = (label: string) => (s: string) =>
    labelled(s, label, PRICE).map((m) =>
      /^\s*(?:cr\b|credit\b|-)/i.test(s.slice((m.index || 0) + m[0].length)) ? '' : m[1].replace(/,/g, '')
    );
  const balance = field(
    'balance',
    'total balance',
    price('total balance|account balance|total amount payable|total amount due|amount due|total due'),
  );
  const debitAmount = field('debitAmount', 'direct debit amount', price('direct debit amount'));
  const current = field(
    'current',
    'new charges',
    price(
      'new charges|current charges|total (?:new |current )?charges (?:this|for this) (?:bill|period)|charges this (?:bill|period)',
    ),
  );
  // Supplier adjustments and credits are evidence only. They are never
  // used to compute or infer what the occupants should pay.
  const signed = (label: string) => (s: string) =>
    labelled(s, label, '([−-]?)\\s*' + PRICE + '(?:\\s*(cr\\b|credit\\b))?').map((m) =>
      (m[1] || m[3] ? '-' : '') + m[2].replace(/,/g, '')
    );
  const gasCharges = field('gasCharges', 'gas charges', signed('gas charges'));
  const discount = field('discount', 'discount adjustment', signed('discount(?:\\(s\\)|s)? adjustment'));
  const adjustments = Boolean(discount || gasCharges.startsWith('-')) ||
    /\b(?:previous balance|balance brought forward|credit(?! card)|rebate|adjustments?|overdue amount|opening balance)\b/i
      .test(all);
  if (adjustments) flags.push('Review prior balances, credits and adjustments.');
  const amounts = unique([balance, debitAmount, current, gasCharges].filter(Boolean));
  if (amounts.length > 1) {
    flags.push('The statement amounts differ. Check which charges belong to this period.');
  }
  // Require a labelled current charge and independent agreement across both sources.
  const corroborated =
    ['current', 'balance', 'debitAmount'].some((k) => evidence[k].some((v) => v.startsWith('PDF · '))) &&
    ['current', 'balance', 'debitAmount'].some((k) => evidence[k].some((v) => v.startsWith('Email · ')));
  const amount = current && Number(current) > 0 && corroborated && amounts.length === 1 && !flags.length &&
      provider && invoice && period && service
    ? current
    : '';
  if (!amount) flags.push('Enter the verified current charges manually. No amount has been selected.');
  if (!period) flags.push('Confirm the service dates from the detailed statement.');
  if (!invoice) flags.push('Invoice number missing or unclear. Check for an earlier import.');
  if (!provider) flags.push('Several providers detected. Review the original email.');
  return {
    provider,
    service,
    invoice,
    period,
    issue,
    due,
    debit,
    amount,
    addressMatch,
    wrongAddress,
    flags,
    evidence,
    hint,
  };
}
