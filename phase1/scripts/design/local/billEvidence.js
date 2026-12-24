// Only labelled utility details may leave the reader. No invoice/account IDs,
// names, addresses, raw fragments or filenames belong in the review state.
const labels = [
  'Amount due', 'Total amount payable', 'Total amount due', 'Total due', 'Account balance',
  'Total balance', 'Direct debit amount', 'Balance before this invoice', 'Previous balance',
  'Gas charges', 'Electricity charges', 'Discount adjustment', 'Credit adjustment',
  'New charges', 'Current charges', 'Charges this period', 'Total current charges',
];
const currentLabels = new Set(['New charges', 'Current charges', 'Charges this period', 'Total current charges']);
const paymentLabels = new Set([
  'Amount due', 'Total amount payable', 'Total amount due', 'Total due', 'Account balance',
  'Total balance', 'Direct debit amount',
]);
const price = String.raw`([-−]?\s*\$\s*[-−]?\s*(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})`;
const labelled = new RegExp('^(' + labels.join('|') + ')\\s*:?\\s*(?:' + price + '\\s*(credit|cr|dr)?)?$', 'i');
const standalone = new RegExp('^' + price + '\\s*(credit|cr|dr)?$', 'i');
const datePattern = String.raw`\d{1,2}[ /-](?:[a-z]{3,9}|\d{1,2})[ /-]\d{4}`;
const period = new RegExp('\\b(?:bill(?:ing)?|supply|service|usage) period\\s*:?\\s*(' + datePattern +
  ')\\s*(?:to|[-–—])\\s*(' + datePattern + ')\\b(?:\\s*\\((\\d+) days?\\))?', 'gi');
const dates = {
  providerDueDate: 'payment due date|due date|payment due(?: on)?|pay by',
  providerIssueDate: 'date of issue|issue date|invoice date|bill issued',
  directDebitDate: 'direct debit date|direct debit on|automatically deducted on',
};
const months = 'january february march april may june july august september october november december'.split(' ');
function calendar(value) {
  const [day, name, year] = value.toLowerCase().split(/[ /-]/);
  const month = /^\d+$/.test(name) ? Number(name) : months.findIndex(m =>
    m === name || m.slice(0, 3) === name || (name === 'sept' && m === 'september')) + 1;
  const iso = [year, String(month).padStart(2, '0'), day.padStart(2, '0')].join('-');
  const parsed = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? iso : '';
}

export function billEvidence(image = false) {
  const hits = [];
  const values = {};
  let adjustment = false;
  let pending, last, previous, tail = '';
  const add = (key, value) => {
    if (!values[key]) values[key] = new Set();
    values[key].add(value);
  };
  function accept(text, page, x, y) {
    const word = text.replace(/\s+/g, ' ').trim();
    if (!word) return;
    if (page !== previous) {
      previous = page;
      pending = last = null;
      tail = '';
    }
    // Keep the short window inside the worker for labels split across PDF cells.
    const line = (tail + ' ' + word).trim();
    tail = line.slice(-140);
    if (/\balinta(?:\s*energy)?\b/i.test(line)) add('provider', 'Alinta Energy');
    if (/\bsumo\b/i.test(line)) add('provider', 'Sumo');
    for (const row of line.matchAll(/\b(gas|electricity|water|internet)\s+(?:tax invoice|invoice|bill|usage|supply|charges|account|statement)\b/gi)) {
      add('billType', row[1].toLowerCase());
    }
    for (const row of line.matchAll(period)) {
      const start = calendar(row[1]), end = calendar(row[2]);
      const days = 1 + (Date.parse(end) - Date.parse(start)) / 86400000;
      add('period', start && end && days > 0 && (!row[3] || days === Number(row[3])) ? start + '/' + end : '');
    }
    for (const [key, label] of Object.entries(dates)) {
      const re = new RegExp('\\b(?:' + label + ')\\s*:?\\s*(' + datePattern + ')\\b', 'gi');
      for (const row of line.matchAll(re)) add(key, calendar(row[1]));
    }
    if (/\b(?:adjustments?|rebate|credit(?! card)|previous balance|balance brought forward|overdue amount|opening balance|concession|discounts? applied)\b/i.test(line)) adjustment = true;
    if (last && /^(credit|cr)$/i.test(word)) {
      last.cents = -Math.abs(last.cents);
      last = null;
      return;
    }
    last = null;
    function amount(value, sign) {
      let cents = Number(value.replace(/\D/g, ''));
      if (!Number.isSafeInteger(cents) || hits.length >= 80) throw Error('Review manually');
      if (/[−-]/.test(value) || /^(cr|credit)$/i.test(sign)) cents = -cents;
      last = { label: pending.name, cents, page };
      hits.push(last);
      pending = null;
    }
    const label = word.replace(/\(s\)/gi, '').match(labelled) ||
      (!word.includes('$') && word.match(/^(Gas charges|Discount adjustment)\b/i));
    if (label) {
      pending = { name: labels.find(f => f.toLowerCase() === label[1].toLowerCase()), x, y };
      if (label[2]) amount(label[2], label[3]);
      return;
    }
    if (!pending) return;
    const value = word.match(standalone);
    const same = Math.abs(y - pending.y) < 4 && x >= pending.x;
    const below = y < pending.y && pending.y - y <= 32 && Math.abs(x - pending.x) <= 70;
    if (!value && same && !pending.skipped && word.length <= 3 && !word.includes('$')) {
      pending.skipped = true;
      return;
    }
    if (value && (same || below)) amount(value[1], value[2]);
    pending = null;
  }

  function finish() {
    const one = key => values[key]?.size === 1 ? [...values[key]][0] : '';
    const [periodStart, periodEnd = ''] = one('period').split('/');
    const fields = { periodStart, periodEnd, billType: one('billType') };
    for (const key of Object.keys(dates)) fields[key] = one(key);
    const warnings = [];
    const ambiguous = Object.values(values).some(v => v.size > 1 || v.has(''));
    if (ambiguous) warnings.push('Conflicting or invalid details were left blank. Check the original.');
    const charges = hits.filter(h => currentLabels.has(h.label));
    const payments = hits.filter(h => paymentLabels.has(h.label));
    const totals = new Set(hits.filter(h => currentLabels.has(h.label) || paymentLabels.has(h.label) ||
      h.label === 'Gas charges' || h.label === 'Electricity charges').map(h => h.cents));
    if (adjustment || hits.some(h => h.cents < 0 || (h.label === 'Balance before this invoice' && h.cents !== 0))) {
      warnings.push('Credit, prior balance or adjustment detected. Check which charges belong to these occupants.');
    }
    if (totals.size > 1) warnings.push('Statement amounts differ. Check the current charges.');
    if (image) warnings.push('Image recognition can misread digits. Check dates and enter the amount yourself.');
    const cents = charges[0]?.cents;
    // Only matching current charges and a separate payment figure can qualify.
    const candidate = !warnings.length && payments.length && cents > 0 && fields.billType &&
      periodStart && one('provider') ? (cents / 100).toFixed(2) : '';
    if (!hits.length && !Object.values(fields).some(Boolean)) throw Error('No supported fields');
    return { fields, provider: one('provider'), hits, warnings, candidate, image };
  }
  return { accept, finish };
}
