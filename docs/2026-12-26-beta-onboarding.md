# Guided beta onboarding and voluntary research

The goal is to help a first-time landlord complete an accurate statement and give the founder permission-based feedback. Keep the existing login, dashboard and tenant paths. Do not collect bill content or prompt residents for operator research. Use first-party functions and the private preview schema. No third-party analytics, email delivery, scheduling or new subscription.

## Interaction and limits

- Derive progress from saved household state. Save a new home before adding residents, or use the Bay House shortcut. Preserve entered residents across mode toggles. A saved expense-only home can convert into a sharing home with an explicit acknowledgement of any previous expenses before they enter draft review. Issued statements remain immutable.
- Optional expected utilities flag omissions in the current batch. They do not establish that every provider has sent a statement. Resident preview does not accept a link.
- Show one optional prompt per context after creation, setup, saved file import, statement creation and receipt. An answer or skip dismisses that question. Give feedback stays available to enrolled managers. No feedback is collected from the public demo.
- Founder counts are current milestones per enrolled account, including test accounts, not visitor analytics or historical conversion rates. Inbox shows the latest 300 entries and the ease metric uses first-statement ratings in that window. The volunteer list is separate from response cards. Recheck permission before contact. The system never contacts volunteers.
- New feedback submission is limited to 20 responses per account per day. Only submit non-identifying text. The contact and link filters are guardrails, not comprehensive redaction. Staff should not infer consent from a comment.
- Authentication and role checks use the existing server, deployment pin, a verified identity, the designated founder and the existing operator check. No new admin role was granted. Deleting a workspace removes its research records. The ordinary workspace export covers the household ledger only.

## Release

Draft 6b2f469b2177baa1aa209421. Production 6b2f46e2f8c246f56dfb2b57. The preceding combined release is 6b2cac92672449b1950aab2c. For rollback follow the combined release checklist including the matching pin. The deployment operation set the single founder by checking that the existing operator was unique, verified and matched the founder. No credential, contact email or invitation is in this migration.

The release passed 62 original tests, 15 beta tests and a compiled simulated user journey. Both the Netlify deployment and production URL passed 22 asset and route checks. Linked database checks verified three RLS-enabled tables, no direct reads, no anonymous RPC access and one founder. Actual user sign-in, independent browser profiles and interview choices remain for the [owner-run test](2026-12-26-beta-acceptance.md).
