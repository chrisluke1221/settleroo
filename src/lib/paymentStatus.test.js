import { allocationWarnings, remainingCents } from './paymentStatus';

const bill = { id: 'a', status: 'issued', total_amount: '42.01' };
const split = { bill_id: 'a', owed_amount: '47.01', carried_over_amount: '5.00', amount_paid: '10.02' };

test('flags an issued bill without any shares, excluding drafts', () => {
  const draft = { ...bill, id: 'draft', status: 'draft' };
  expect(allocationWarnings([bill, draft], [])).toEqual([{ bill, allocated: 0, missing: true }]);
});

test('reconciliation excludes prior charges and ignores receipts, with cent precision', () => {
  expect(allocationWarnings([bill], [split])).toEqual([]);
  expect(allocationWarnings([bill], [{ ...split, owed_amount: '47.00' }]))
    .toEqual([{ bill, allocated: 4200, missing: false }]);
  expect(allocationWarnings([bill], [{ ...split, owed_amount: 5.01 }, { bill_id: 'a', owed_amount: 42 }])).toEqual([]);
});

test('only the unpaid remainder is outstanding and it is counted once', () => {
  expect(remainingCents(split)).toBe(3699);
  expect(remainingCents({ ...split, status: 'paid' })).toBe(0);
  expect(remainingCents({ ...split, carried_forward_into_split_id: 'later' })).toBe(0);
  expect(remainingCents({ ...split, amount_paid: 50 })).toBe(0);
});
