# Combined production release

The owner requested that the approved production homepage survive future merges to main. The existing Netlify project follows main. The integration commit skips a redundant publication because the public files already match the live release and a new deploy creates a new workspace credential. The skip applies only to this push.

## Reproduce the deployment

1. Use Node 22.12 or newer within 22.x. Install both dependency trees from the repository root with `npm ci` and `npm ci --prefix phase1 --include=dev`. Export REACT_APP_SUPABASE_URL and REACT_APP_SUPABASE_ANON_KEY using the existing public project settings. Keep private credentials out of both clients.
2. Run `CI=true npx react-scripts test --watchAll=false --runInBand` and `CI=true npm run build`. The original dashboard goes into phase1/dist/legacy. The public homepage and beta go into phase1/dist/client. Only the combined build/ directory is for publication, with phase1/dist/functions for the API. Never publish either intermediate directory.
3. Run `npm --prefix phase1 test` and `(cd phase1 && node journey.cjs ../build)`. The journey exercises the built client against an isolated database and simulated authentication. The Netlify build runs those beta checks before publication.
4. Use `(cd phase1 && node smoke.mjs https://settleroo.netlify.app)` against the corresponding live build or use a verified Netlify deployment origin. The check compares public files and verifies protected routes deny signed-out access. It cannot establish saved workspace access.

## Before a future main push

A normal push to main triggers a release. Coordinate publication with the operator who can activate the deployment. Use a commit message containing `[skip netlify]` for documentation-only pushes or when intentionally keeping the current production deploy. This flag does not affect later pushes.

1. Record the previous working deploy and verify that the operator has access to the isolated beta settings. If a rollout requires uninterrupted access, stage the deploy before switching production and coordinate the activation window. Avoid changing the database pin for a preview.
2. For a new approved release, verify the published commit and immutable deploy ID in Netlify. Compare the smoke checks and health fingerprints on that deploy and on the production domain. Reject any mismatch.
3. Apply the conditional single-row fingerprint update described in the [original release notes, steps 5–6](2026-12-22-phase-1-accounts.md#releasing-a-subsequent-version) only for that verified deployment. Never place database credentials in the build. A public health check alone can pass while the workspace is unavailable.
4. Confirm a signed-in test manager can reopen the sample home. Check an existing dashboard login, a test resident link and both homepage spellings. If needed, restore the recorded Netlify deployment and its matching pin together. Preserve all user records.
