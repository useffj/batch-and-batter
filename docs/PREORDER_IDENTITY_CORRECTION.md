# Preorder identity correction — local candidate only

Prepared after the November 29 hosted acceptance stop. **Not deployed; no cloud writes after the window closed.** See [closeout](HOSTED_PREORDER_CLOSEOUT_20261129.md) for the installed state and evidence.

## Minimal correction

Change the owner configuration parser in `backend/src/preorder-hosted-config.ts` from `z.uuid()` to `z.guid()`. The existing subject is GUID-shaped but does not satisfy RFC UUID variant bits. AWS documents Cognito subjects as Cognito-specific identifiers rather than RFC UUIDs; Zod's GUID parser removes the RFC version/variant constraint. The exact owner comparison, verified JWT/admin-group requirements, malformed/missing-value rejection, locked DEV configuration and payment/deadline controls remain unchanged. [AWS Cognito attributes](https://docs.aws.amazon.com/cognito/latest/developerguide/user-pool-settings-attributes.html), [Zod UUID/GUID validation](https://zod.dev/api#uuids).

Only the two new preorder Lambda bundles change. A comparison against the installed ZIPs shows exactly this parser change plus its two explanatory comments in each bundle. IAM, templates, routes, dependencies, frontend/media implementation and business rules do not change. The existing administrator account is not modified.

| Local artifact | SHA-256 |
| --- | --- |
| `preorder-api.zip` | `3243e49f99f11eb0898349cd940c5ea7caa79aa66617215bff6519a029dbfd1f` |
| `preorder-worker.zip` | `05ee71b532309b138d90869ccfded8f7bb4f6c8e468a307cd9fe3d6f29a8cec0` |

The accompanying local correction manifest records the source commit, bytes and proposed immutable keys. Nothing in that manifest is uploaded or approved for deployment. Prior approved artifacts were preserved unchanged.

## Verification

- Reproduced the original failure in the packaged handlers before changing the parser, using a fabricated Cognito-shaped subject with the same non-RFC characteristic.
- Backend typecheck passed. All **1,190 backend tests**, **10 existing worker-artifact tests** and **4 existing API-artifact tests** passed.
- Added configuration cases for non-RFC version/variant bits, ordinary UUIDs, missing/short/nonhex/undashed/whitespace values.
- Added six packaged-handler scenarios: anonymous 401; nonadministrator 403; another administrator 403; exact owner 200 with unpublished shop; worker rejection of another owner; scheduled empty-registry recovery. Node reports seven passing tests including the containing test.
- Extracted and executed the actual ZIP members; verified they equal the built handler bytes. All external network access is blocked by the test, with loopback AWS responses and dummy credentials.
- Repeated the six scenarios locally using the saved installed environment, without printing or committing the owner's subject. Cloud credentials are replaced and AWS calls remain loopback-only. All passed.
- Rebuilt both ZIPs reproducibly with identical digests. New package tests are included in the ordinary backend `npm test` command.

These tests validate the correction and authorization behavior locally. They do not claim cloud IAM, Stripe, SES or end-to-end hosted acceptance has passed.

## Consolidated next acceptance plan

1. Prepare one new time-bounded exclusive window with a real-clock private menu opening/closing inside it and recovery time after closing. Keep ordinary Wednesday 9 PM America/Denver unchanged. Rebind the exact private menu/run/time configuration; do not reuse the expired schedule or alter the system clock.
2. Freeze the consolidated manifest and authorization request before mutations. The backend correction is limited to code for the two existing preorder functions and the explicitly reviewed private schedule configuration. Reuse the unchanged media/template/frontend content where practical; any repackaged source archive must receive its own exact hash in that manifest. No extra IAM, resource creation, user-account repair or legacy changes are required by the identity fix.
3. Obtain fresh authorization covering the window, exact artifact uploads, actual UPDATE change-set inspection, restricted frontend release, re-enabling only the new webhook/schedule, scoped CORS, synthetic limits, one new temporary nonadministrator user, private sign-ins, bounded TEST purchases/confirmations, cleanup and recovery. The consumed November 29 window and test user do not silently roll forward. No mutation is authorized by this local plan.
4. Repeat current AWS/Stripe/SES/baseline/exclusivity checks. Inspect the actual change set and effective policy diff; stop on any unapproved change. Keep admission closed and the new webhook/scheduler disabled until the corrected owner 200, anonymous 401 and nonadministrator 403 pass remotely. If the dedicated key was revoked, any replacement requires separately specified approval.
5. Start the restricted frontend deployment early enough to leave the agreed acceptance/recovery time. Verify restricted access, CSRF, exact owner restrictions, unchanged public Job 10, correct release bytes and no secrets/simulators in browser assets. Restore approved image CORS and prove hosted media derivatives before publishing the synthetic menu.
6. With fresh pre-write baselines, complete the original bounded integrated scenario: three synthetic Products/photos; one private menu; bag without a hold; real Stripe TEST purchase; paid-only confirmation to `hello@batchandbatter.com`; production/CSV/pickup list and collected status. Preserve the original ceilings of 12 attempts, eight successful TEST charges, $100 test charges, four illustrative uploads and eight confirmations unless explicitly revised.
7. Prove duplicate prevention, declines, uncertainty/retry, capacity race, pause/resume and delayed webhook handling within those limits. At the real private menu cutoff, submit a new checkout with a pre-cutoff quote while the separate admission gate is still valid. Require deadline rejection, no new intent/capture and unchanged commitments. Capture desktop/mobile evidence. Clearly distinguish locally simulated failure cases from those actually exercised on Stripe.
8. Close new admission, reconcile every attempt/hold/confirmation, preserve recovery only while obligations exist, verify original data and protected systems, remove temporary access/user, and close the new window. Retain all authorized synthetic/audit records. Commercial launch and real payments remain separately gated.

The original acceptance matrix and limits remain in the archived controlled release. The next authorization request must specify concrete dates/times and final hashes; this plan deliberately does not reopen tonight's closed window.
