// Date-only inputs. UTC calendar operations preserve civil dates across DST and year boundaries.
export const deadlineRules = {
  payment: 'Same as provider payment date',
  before_debit: 'Days before direct debit',
  before_due: 'Days before provider due date',
  after_issue: 'Days after issue date',
};

export const deadlineLabel = (rule, days) => {
  if (rule === 'payment') return deadlineRules.payment;
  return deadlineRules[rule]?.replace('Days', days + (Number(days) === 1 ? ' day' : ' days'));
};

const validDate = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const date = new Date(s + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === s;
};

export function suggestDeadline(property, form) {
  const { utility_due_rule: rule = 'payment', utility_due_days: days = 0 } = property;
  const sources = {
    payment: form.providerDueDate || form.directDebitDate,
    before_due: form.providerDueDate,
    before_debit: form.directDebitDate,
    after_issue: form.providerIssueDate,
  };
  const source = sources[rule];
  if (!validDate(source)) return '';
  if (rule === 'payment') return source;
  if (!Number.isInteger(days) || days < 1 || days > 365) return '';
  const date = new Date(source + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + (rule === 'after_issue' ? days : -days));
  return date.toISOString().split('T')[0];
}

// null means follow the property. A saved deadline (including an intentionally
// blank one) remains fixed until the landlord explicitly reapplies the rule.
export function resolveDeadline(property, form, today, savedDate) {
  const automatic = form.dueDate === null;
  const dueDate = automatic ? suggestDeadline(property, form) : form.dueDate;
  let error = '';
  if (dueDate && (!validDate(dueDate) || dueDate < form.periodEnd)) {
    error = 'Choose a tenant due date on or after the billing period end.';
  } else if (dueDate && dueDate < today && (automatic || dueDate !== savedDate)) {
    error = 'This deadline has passed. Choose a new date or clear it to avoid overdue reminders.';
  }
  return { dueDate, automatic, error };
}

export function providerDateFields(form) {
  return {
    provider_due_date: form.providerDueDate || null,
    direct_debit_date: form.directDebitDate || null,
    provider_issue_date: form.providerIssueDate || null,
  };
}
