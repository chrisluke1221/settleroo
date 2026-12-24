import { isOutstanding } from './paymentStatus';

export const displayDate = day => day
  ? new Date(day + 'T00:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  : 'No due date';

// Read-only presentation. A recorded partial payment is cumulative.
const cents = dollars => Math.round(100 * Number(dollars));

export function portfolio(properties, bills, splits, propertyId, today) {
  const places = new Map(properties.map(p => [p.id, p.name]));
  const invoices = new Map(bills.map(b => [b.id, b]));
  const balances = new Map();
  const rows = [];
  let total = 0, overdue = 0;
  for (const split of splits) {
    if (!isOutstanding(split)) continue;
    const bill = invoices.get(split.bill_id);
    if (!bill || (propertyId !== 'all' && bill.property_id !== propertyId)) continue;
    const place = places.get(bill.property_id) || 'Property';
    const due = bill.due_date;
    const days = due && due < today ? (Date.parse(today) - Date.parse(due)) / 86400000 : 0;
    const remaining = cents(split.owed_amount) - cents(split.amount_paid || 0);
    const key = bill.property_id + '/' + split.tenant_id;
    const balance = balances.get(key) || { key, place, split, bill, amount: 0, days: 0, count: 0 };
    balance.days = Math.max(balance.days, days);
    balance.amount += remaining;
    balance.count++;
    balances.set(key, balance);
    rows.push({ split, bill, place, days, amount: remaining });
    total += remaining;
    if (days) overdue += remaining;
  }
  rows.sort((a,b) => (a.bill.due_date || '9999').localeCompare(b.bill.due_date || '9999'));
  return {
    rows, total, overdue, late: rows.filter(r => r.days > 0).length,
    next: rows.find(r => r.bill.due_date && !r.days),
    balances: Array.from(balances.values()).sort((a,b) =>
      b.days * b.amount - a.days * a.amount || b.amount - a.amount),
  };
}
