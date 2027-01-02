# Payment reports and tenant link expiry

## Test without changing any records

1. Open [the rent example](https://settleroo.netlify.app/workspace/?example=rent). Pick **Overdue** and **Taylor**. Expect $1,200 outstanding, including $600 overdue and $600 upcoming.
2. Choose **Simulate tenant report** on the overdue rent. Expect **Awaiting confirmation**. All three amounts stay the same.
3. Choose **Review transfer** → **I haven’t received this transfer** → **Apply to test copy**. The review prompt disappears and $600 is still overdue.
4. Simulate the report again. In **Review transfer**, leave the amount at $600, set **Date received** to 21 December 2026, then choose **Review payment** → **Apply to test copy**. Expect $0 overdue and $600 still upcoming.
5. Reload the example to reset it. Repeat with $200 received instead. Expect $400 overdue and $1,000 outstanding. The next rent period is unchanged.
6. Open [an invalid example link](https://settleroo.netlify.app/bill/00000000-0000-0000-0000-000000000000) in a private window. Expect an invalid or expired message without a bill or payment button. This checks the invalid-link screen. Actual expiry and rotation are tested separately below.

## Both sides of a tenant link

Use an isolated test account with a fictional unpaid bill and a mailbox you control. The workspace outside the example saves real changes. Avoid real tenant links, sending, and recording fictional receipts against real bills.

1. Copy the test bill link from the existing dashboard’s bill actions. Open it in a private window. Choose **Report a transfer**, then **Cancel**. Reload and check the balance.
2. Select **Report a transfer** → **Yes, report transfer**. Reload. Expect **Awaiting confirmation** with the original balance and no duplicate button.
3. In the owner window open [Reported transfers](https://settleroo.netlify.app/workspace/?review=payments) or refresh the workspace and choose **Review transfers**. Select the tenant and **Review transfer**.
4. Choose **I haven’t received this transfer** → **Dismiss report**. Check status on the tenant page. The same balance is open again. Normal reminder eligibility resumes.
5. Report again. As owner, enter the amount actually received and date, then **Review payment** → **Confirm receipt**. Check status on the tenant page. Only the confirmed amount reduces the balance. Full payment shows **Payment recorded**. Reload the owner page to verify persistence.
6. On a separate unpaid test bill, open the link and pause at the confirmation button. As owner, replace the link with the shield action. Return to the old tab and submit. Expect a refresh message and no report. Reloading the old URL should show the invalid or expired screen. The replacement link should open.

## Regression checks

From the repository root, run `npm run build`, then `cd phase1` and run the following commands.

```sh
node property-preview/database.mjs
node payment-mail.cjs
node live-journey.cjs ../build
node property-preview/rent-journey.cjs
```

The in-memory database test expires a link, checks denied reads and reports, rotates access, and checks isolation between two owners. It also exercises repeat submissions, stale reviews, dismissal, and partial and full receipts. Mail tests use fake delivery. Browser simulations cover expiry while open. No test requires changing a live expiry or sending a message.

## Release notes

Migration 20270102110000 adds a nullable report time. It leaves prior payments and audit history intact. Old tabs using the retired payment action must refresh. A report records a tenant claim only. Confirming a receipt records the owner's reconciliation and never transfers money. The existing reminder job skips pending reports and expired links. Owner resends replace expired links.

A historical rent bill without a share remains flagged for manual reconciliation. Check independent evidence and any combined transfers before deciding how to allocate it. Avoid generating a second bill for that week.
