# Phase 1 · Accounts and isolated preview

> Historical release notes. Use the [current combined build and release checklist](2026-12-24-combined-release.md) for future deployments.

Base is main at 0ab9a49e. The initial test used an independent draft. The owner then requested the new homepage on the production domain while retaining all existing data. The standalone phase1 package preserves the design and sample workspace flow of the private beta. The combined deployment serves the new experience at the root and the existing app at its original dashboard, login and tenant URLs. The preview has a public sign-in shell. Restrict saved records using Supabase authentication, a one-use enrolment ticket and a server-only credential for the preview.

## Boundaries
Use the existing Supabase login directory. Never read existing property, bill, tenant, plan or subscription tables. Never use the service role. The beta stores fictional data in its own schema. The Netlify function validates Supabase access tokens, calls authenticated, narrowly scoped RPCs and runs the shared deterministic preview engine. A resident link grants no operator access. The first authenticated claimant gets access to one fictional statement. Require verified recipient identity before real delivery.

## Review of alternatives
Sharing existing property tables would mix test data into live workflows. A second Supabase project has unconfirmed cost. Using an isolated namespace in the linked project satisfies the owner's explicit choice. No production URL changes, outbound tenant email, new subscriptions or extra paid services. The current two-home free allowance and A$9.90 total price above it remain illustrative.

## Recovery and operations
Keep a previous version of the isolated workspace for controlled recovery. Deleting a beta workspace clears these snapshots. The shared login is retained because it can own data outside the pilot. Test restore on disposable fictional data only. Ship a health check and measure failures in the existing provider logs. Never log credentials or request bodies. Supabase Auth email and redirect settings must be verified before broader access.

## Production release and verification · 24 December

The authorisation now covers a combined production release on the existing domain. The production homepage says “Private beta”. Display currency, example PayIDs and time-zone defaults remain Australian. The regular app and beta share an identity directory, with distinct session keys. A password change affects both. Real records remain in the original dashboard. No live payment, mail forwarding, OCR document storage or data migration was added to the beta. Its two single-use onboarding codes are private and stored outside the repository.

- Netlify project settleroo, production deploy 6b29ee030bf6939fc4c856a4. Prior stable deploy 6a827a56124b140008e45a05. The combined release reused the verified original static files from the prior deployment. The root build alone is the original app.
- Netlify serves the combined beta at /, original app routes via /existing.html and the old landing page via /classic. The original implicit sign-in callback and marketing anchors are handled before the beta hash router starts.
- Verified production files, the API health endpoint and signed-out denials, and completed the five demo steps on the live domain. Supabase confirmed the active deployment fingerprint, invitation availability and RLS on all three isolated tables. The API health endpoint confirms credential availability only. It cannot prove a user can successfully sign in and save.
- The saved-workspace test uses a simulated Auth response and PGlite. Remaining acceptance tests include a real Google return, password recovery with a disposable login, persistence after sign-out, the old dashboard using the owner's account, and a second signed-in account. See the [test guide](2026-12-24-settleroo-beta-test.md).
- Provider backup availability was unconfirmed. The one previous snapshot is useful for undoing a single update. It cannot recover a deleted workspace or a lost database. Before handling real households, verify provider backups, test restore on an isolated environment, and confirm recipient ownership before granting access. Do not restore a previous access grant during recovery.

## Releasing a subsequent version

The current upload is manual. A new deploy from the existing main branch would restore only the original application. Keep production changes coordinated until a combined build is integrated into the release process. Do not publish the standalone phase1 client to production.

1. Build the original app with its verified public Supabase URL and publishable key. Keep its build directory. For an unchanged original app, use the verified previous static assets instead. Use the root test suite and production build as checks.
2. From phase1 with the same two public variables, run npm ci, npm test, SETTLEROO_COMBINED=yes npm run build, npm run test:journey and node scripts/design/combined.cjs. The final command accepts a verified legacy asset directory as an optional argument and defaults to ../build.
3. Test a separate draft with dist/combined and dist/functions from phase1 and no additional build. Check both clients and all original login, tenant and payment routes. Record the current production deploy for rollback before changing it.
4. After authorised publication, check the deploy ID on Netlify. The function uses an encrypted, deployment-specific Netlify Blobs store with a fixed key. A GET to /api/health initialises the credential. Compare the fingerprint returned on the verified immutable deployment and the primary domain. Match the homepage and app.js to the intended build. Never trust a fingerprint provided by a visitor.
5. Pin the verified fingerprint in settleroo_phase1.settings with an update conditional on the previously recorded fingerprint. Check that exactly one row changed. This retires the previous deploy's storage access. Confirm the signed-out response is 401 for both private endpoints. Repeat the signed-in test. Review the existing Netlify function logs for phase1.storage, phase1.auth or phase1.config errors. Never record request bodies or authentication values.
6. If routes fail, restore the last verified Netlify production deploy. For a previous combined build repeat the pinning step. For an original-only rollback disable the beta credential in its private schema. Keep all user data intact. Do not undo the schema or change any shared login.
