# Read-only property preview · design and acceptance

A separate static Netlify draft uses the existing Supabase project. It never mounts PropertyProvider, runs rent generation or serves tenant links. The preview reads four tables through a signed-in user's row policies and an explicit owner filter. Select only displayed columns. Never copy a database snapshot into a deploy or save tenant records in the browser. The sign-in service still manages its normal sessions. No new schema, subscriptions, management tokens or mail credentials belong in this build.

Start with who owes money across all properties. Separate overdue from due later, no deadline, paid up and no records. Include former tenants with outstanding debt. Use recorded shares with partial payments deducted, count a transferred balance once on its destination and keep reconciliation warnings in view. The month of a utility bill's period end groups existing shares for a statement preview. Keep individual deadlines and separate rent schedules. Never infer a supplier, payment or missing charge.

Historical timing uses distinct tenant due dates in the trailing 12 calendar months in Melbourne. A closed date counts once if any qualifying share was marked paid after that day. Exclude open, reissued, unbalanced, carried, backfilled or undated records and flag missing history. Use the latest stored due date. Recorded dates are not bank settlement dates. Do not score tenants.

A separate verification-code screen uses Supabase verifyOtp only when the email template supports it. Keep a local fictional journey for previewing codes without sending messages. Do not alter shared email templates or add a paid service for this trial.

## Reviewing the hosted draft

1. Open the separate draft, check Read only and choose your existing Google identity or password. The same draft origin should appear after authentication. Only its exact root is registered with Supabase for redirects. Remove this entry before retiring the draft.
2. Select Overdue and then Owing. Compare recorded remainders to your own records. The tiles cover the entire property selection. The search and payment filter narrow the list only.
3. Check Paid up, No due date and No charges separately. Open a person, filter by Rent or Utilities, then inspect payment timing. Repeat late means at least two distinct completed due dates marked paid late during the past 12 months. This is a record of payment entry, without independent evidence of bank timing or receipt of the original bill.
4. Select a property and review Bills, Statements, Tenants and Rent. Expand shares. Check flagged bills individually. Missing allocations do not establish a debt. Statements aggregate by period end month and cannot be sent.
5. Refresh and sign out. Reload to verify that balances disappear.
6. Try the code demo. Fail with 00000000 then use the displayed fictional code. Expect $670 outstanding including $90 overdue, $560 due today or later and $20 without a deadline. Alex has two late dates out of three eligible completed deadlines and one open overdue deadline. Bay House November utilities show $90 remaining for Alex and $0 for Sam. Exit the demo.

## Reproducing tests

From phase1 with dependencies installed, run these isolated tests. All network calls in the two DOM journeys use mock responses.

```sh
node --test property-preview/model.test.mjs
export REACT_APP_SUPABASE_URL=https://test.supabase.co REACT_APP_SUPABASE_ANON_KEY=sb_publishable_test
PREVIEW_CALLBACKS=yes PREVIEW_EMAIL_CODES=yes node property-preview/build.cjs
node property-preview/journey.cjs --callbacks
PREVIEW_CALLBACKS=yes PREVIEW_EMAIL_CODES=no node property-preview/build.cjs
node property-preview/journey.cjs --callbacks
```

The mock build uses dummy credentials. Rebuild with the linked project's public settings before deploying only dist/property-review as a standalone static draft outside the production configuration. Do not bundle the root application or functions. Google and email link callbacks require the exact final redirect address on the shared allowlist before use. Confirm the production release remains unchanged.

Keep PREVIEW_EMAIL_CODES off on the hosted draft. The shared project currently sends links. The proposed magic-link.html template is uninstalled. A verified sender, eight-digit token setting and email delivery checks are required before enabling it. Never substitute sample codes for authentication.
