# Integrated beta release candidate

Freeze the release at one existing Supabase identity, a property workspace with the supplier inbox, individual rent schedules and receipts, move-outs, balances and one utility statement per resident per period-end month. Keep the dashboard, property setup, founder, practice and private bill paths. Preserve the existing entitlement RPC and subscriptions. Hold the public switch for owner review.

## Boundaries

- The review deployment uses fictional records or read-only account data. No background rent generation in the workspace. Existing dashboard automations remain separate.
- Install additive database objects after two-owner tests. No edits or backfills to existing data. Require explicit confirmation and check the reviewed version for each operation. Lock the property and validate the existing split engine output against its roster, periods, integer cents and invariant. No external AI or edge service determines any share.
- Incoming mail requires a signed webhook and a property-specific address. Only store reduced evidence and deduplication keys. File imports run locally. Never infer current charges from total balance. A person checks the source and confirms the split.
- Freeze a statement only after review. Each statement has one recipient, utility month and property. Block repeats or changed balances. Keep rent separate. Record provider acceptance separately from delivery. Disable external mail until sender, route, key permissions, free capacity and approval are verified. Never send a test to a tenant.
- A schedule starts on an unbilled date and retains prior rates. Move-out preserves billed history. Show overlapping periods for review. Existing unmatched rent remains flagged, never repair by guessing. No pricing, checkout or identity-provider changes.

## Deployment record and release gate

The combined build includes /workspace/ and the Bills & balances link on the authenticated header. Only the canonical origin enables account operations. The Netlify review draft publishes just the sample workspace and the bill reader. Existing production and main stay unchanged. The approved Supabase additions were applied as a single transaction from 20270101090000_beta_workspace.sql following the repository's manual migration convention. Checksums of seven existing tables matched. Do not run an indiscriminate db push. The production migration history has older gaps.

The receive-utility and send-statement handlers are staged, with no live delivery. Use a dedicated receiving domain and verify the assigned sender in Resend before enabling either. Configure UTILITY_WEBHOOK_SECRET, UTILITY_RESEND_API_KEY and UTILITY_INBOUND_DOMAIN privately in the server environment only. For receive-utility, verify Svix signatures with JWT verification off only for that webhook. Register only email.received. Leave AI disabled. Set the matching public WORKSPACE_INBOUND domain in the build only after confirming routing. Email ingestion requires the existing plan entitlement. Alinta and Sumo are the supported forwarding parsers. Other suppliers can be entered manually. A Gmail setup message that contains only a confirmation link requires the mailbox owner to use Resend directly.

For send-statement, preserve JWT verification. Validate the existing RESEND_API_KEY against the chosen sending domain. Set a separate WORKSPACE_FROM to avoid enabling older notification paths. Only after approval set WORKSPACE_DELIVERY to enabled on the server and build with WORKSPACE_MAIL=yes. The provider idempotency key uses the reserved statement UUID. A reservation with no provider receipt is a manual reconciliation case. Never retry an ambiguous send without checking the provider. Login codes and custom SMTP remain separate. Do not change subscription limits or enable charges through this release.

## Acceptance

1. Open the bills example at /workspace/?example=bills. Choose Supplier inbox and load the Bay House examples. Review all three, then check the two private statements and simulate sending once. The two shares of $105 cover all $210 of charges.
2. Open /workspace/?example=rent. Verify Taylor owes $1,200 and only $600 is overdue. Apply the payment dated 21 December to that period. Check the next $600 remains. Check a monthly schedule starting 5 January. Reload before testing a 21 December move-out.
3. For the launch gate, use an isolated account and a controlled test mailbox after mail setup. Verify the new login destination and dashboard link, trigger one forwarded synthetic Alinta email with a PDF, and check that receipt alone creates no charges. Review and save once, refresh, and replay the email. Expect one saved bill. Add a second non-overlapping utility, preview a single recipient, and check amended amounts require a fresh review.
4. Only after approval, send to the controlled test mailbox. Check provider acceptance, inbox arrival, correct monthly contents, no other tenant, audit rows, and repeat prevention. Verify a different owner cannot see the records. Hold launch if anything differs. Keep the historical allocation alert visible until independently reconciled.

## Production approval for owner testing

The owner subsequently approved publication at settleroo.netlify.app before outreach. Default sign-in and an authenticated homepage now open /workspace/. Explicit dashboard, property, founder and tenant links remain available. The new workspace reads balances without invoking the previous dashboard's rent catch-up. Existing Dashboard and Manage properties links still run that older automation according to existing settings. Use the sample links for rehearsals. Leave the new email receiver and sender off pending verification. No announcement, repricing, historical split correction or account changes are included.
