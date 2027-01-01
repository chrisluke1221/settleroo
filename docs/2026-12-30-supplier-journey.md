# Supplier inbox and tenancy preview

Make the inbox discoverable from the portfolio and from every property. Reuse the local email, PDF and image readers and the existing production split engine. A sample delivery exercises the same parser and review steps as a downloaded email. Keep new charges in memory only. Review the supply property, current charges, dates, tenant list and shares. Group utilities by period end month into one message per person while respecting separate deadlines. Keep rent separate. Prevent duplicates, flag ambiguous inputs, and leave conflicting amounts unfilled. No sender credentials or raw messages in storage.

Read dated rates with the existing owner policy. Keep the weekly basis, show each person's payment frequency and estimate, and test changes from an explicit date. Keep a local rehearsal for new receipts and move-outs, with preserved prior bills and warnings about any affected period. Isolate rehearsals from production saves and sending. No schema changes, automatic rent generation or external communication.

## Scope update

Keep the supplier inbox out of this test deployment at the owner's request. Keep the property-integrated inbox in the release candidate. Netlify has no forwarding receiver configured, so automatic mail routing remains an explicit prelaunch integration. The test pass covers tenancy changes, receipts and the existing statement journey.

## Acceptance and prelaunch gates

- Build phase1/property-preview/build.cjs with the existing public settings and PROPERTY_RELEASE=no for the rent preview. Only add PREVIEW_CALLBACKS=yes with an exact approved redirect. Use the draft root with ?example=rent to open an isolated fictional example. Run model.test.mjs with node --test, journey.cjs and rent-journey.cjs from the same folder.
- Select Overdue and Taylor. Record the 8–21 December payment on 21 December. Verify $600 remains due in January. Change schedule to monthly effective 5 January. Review the short January period and February. Reload the example and try move-out on 21 December. Keep the next period visible for reconciliation.
- Build with PROPERTY_RELEASE=yes for the separate local candidate, including local email, PDF and image readers. Run journey.cjs --release with --callbacks when configured. It checks three manually reviewed bills, exact totals, consolidation and simulation. This build is separate from the root production build. It is not a live mailbox or a permanent bill store.
- Launch requires production routing, a verified and scoped inbound receiver, durable reviewed bills, authenticated statement delivery and duplicate protection across sessions. Do not route the private pilot credentials to production. Require separate review for live financial writes, audit events, move-out and effective-dated generation. Current production chooses the open rate during historical generation. Check transitions for overlap and gaps before enabling live schedule changes in this client.
