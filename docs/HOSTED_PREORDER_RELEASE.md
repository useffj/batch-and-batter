# Controlled weekly preorder DEV release

**Latest status — November 29, 10:00:29 PM MST:** the approved backend installed, but hosted acceptance stopped on a Cognito identifier validation defect. The exclusive window is closed. See [closeout](HOSTED_PREORDER_CLOSEOUT_20261129.md) and [tested local correction / next acceptance plan](PREORDER_IDENTITY_CORRECTION.md). The original proposal below and its archived hashes remain historical; it does not authorize another deployment.

Prepared November 29, 2026. **Local preparation is complete; hosted installation and acceptance have not occurred.** No deployment, verification email, DNS change, Stripe account call or customer email was performed. This document describes the consolidated approval scope; it does not authorize execution.

The candidate connects shared Products and photographs, weekly menus, a bag that does not reserve capacity, controlled Stripe test checkout, email, paid-only production reports and collection. Capacity defaults to 96 cookies across all flavors. Existing public checkout remains locked. Confirmation uses the requested checkmark and copy; newly paid orders remain awaiting pickup until collected.

**Preflight amendment pending:** the existing Stripe key lacks account/event/refund access. See [Dedicated test-key amendment](STRIPE_KEY_AMENDMENT.md). No cloud mutation has begun; the amended worker/template require separate approval.

## Candidate and local evidence

Operation: `90582e20-2a83-4158-b04c-ffb8061d9671`. Branch: `codex/hosted-preorder-release-20261129`. The accompanying manifest records the final commit, bytes and exact S3 keys. Nothing has been uploaded.

| Artifact                         | SHA-256                                                            |
| -------------------------------- | ------------------------------------------------------------------ |
| `preorder-api.zip`               | `627b2d771cb3921369b53b60613f3d8c632c9159a4f4f567cc299cf739198a32` |
| `preorder-worker.zip`            | `c370f6742ebe6a7c2622d008f133a4fd21f1a391aa6bd6deeaf8cae9a18497c3` |
| `shared-media-processor.zip`     | `991b55292757638cdfc6e812cc8c1a84d4b0a3c5997ed51c10435b3048cc3a27` |
| `preorder.template.json`         | `1788382b53de2b3ea7a2e32883676b22e24c4d255bf1b5f5b345526fa75eac72` |
| `restricted-frontend-source.zip` | `ca4b4174d79a407f987d290e43da4c2ab0ed3ef5f5bb23d7426b47a137c2ef57` |

The frontend ZIP is a source archive, **not an Amplify SSR deployment ZIP**. Amplify will build the same committed source and lockfile on the restricted branch; inspect its resulting hosted artifact and digest during acceptance. A fresh frontend-only extraction passed installation, configuration generation and production build without backend dependencies. Its deliberately nonfunctional build-only publishable key must never be deployed.

| Check                                                                     | Result                                                             |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Backend regressions                                                       | 1,188 passed                                                       |
| Existing worker/API artifact checks                                       | 10 + 4 passed                                                      |
| Frontend                                                                  | 644 tests passed; lint, typecheck and build passed                 |
| Media processor                                                           | 26 tests passed; Linux package prepared                            |
| Hosted payment adapter, disposable local database and simulated providers | 23 passed for each of normal and private schedules                 |
| Hosted service with actual local Product/Media/Menu repositories          | 11 scenarios passed                                                |
| Integrated bakery / aggregate capacity regressions                        | 19 / 19 passed                                                     |
| New infrastructure scope                                                  | 4 local scope tests passed; renewed AWS validation pending sign-in |
| Current infrastructure regressions                                        | 199 passed                                                         |
| Fresh dependency audits                                                   | Zero known vulnerabilities across all four packages                |

**Historical limitation:** the full infrastructure suite reports 199 passes and nine failures. Those nine tests reuse a frozen approval for a different, older isolated deployment artifact; the current bundle correctly fails `SOURCE_HASH_MISMATCH`. The guard was not weakened. That closed deployment path is not used here; the separate preorder template and manifest define this release. This report does not claim the entire historical suite is green.

Desktop/mobile storefront, dashboard and confirmation screenshots accompany the release. The local scenario showed three paid cookies, 93 remaining of 96, correct pickup-day production and an awaiting-pickup confirmation. Mobile had no horizontal overflow or broken images. The preview stopped cleanly and its disposable database tables were removed. No local test data is packaged for deployment.

## Tonight’s private deadline adaptation

This candidate supersedes the unexecuted Wednesday proposal. The original implementation cannot publish a Sunday menu: its normal validator requires Monday opening and Wednesday 9 PM closing. The smallest safe adaptation is a **separate, default-disabled deployment setting**, accepted only by the locked private DEV handlers. It binds one menu ID, run ID and exact opening/closing instants. No HTTP input, dashboard field or public setting can supply an override.

The stored synthetic menu carries an explicit private-acceptance marker and retains its normal weekly schedule for validation. The ordinary menu parser rejects it; the private parser requires the exact configured identity and times and still validates Products, Friday/Saturday pickup and the underlying Wednesday rule. The test interval is at most two hours, with a whole-second cutoff compatible with provider timestamps. Changing the week, menu, run or deadline fails closed. Future menus do not inherit the exception, and the configured menu cannot be republished as a new week.

For this operation the exact `AcceptanceSchedule` parameter is in `release-config.json`. It opens at `2026-11-30T05:15:00.000Z` and closes at `2026-11-30T06:00:00.000Z`. The admission control uses the same menu/run and expires at `2026-11-30T06:10:00.000Z`, allowing a ten-minute period to prove that the menu deadline independently rejects checkout. Disable it manually after that proof; it also expires automatically. Retain the expired configuration to read/reconcile this run’s records; it cannot reopen the menu. The bakery’s production rule remains **Wednesday, 9 PM America/Denver**. No system clock changes or hosted clock controls are introduced.

A disposable-database test used unmodified `Date.now`, waited through a real short cutoff, and passed ten checks: publication, exact binding, stale/new checkout rejection, crossing the deadline during an awaited control read, no provider creation after closing, safe replay, no reopening through pause/resume or added capacity, and run mismatch rejection. The payment suite separately passed 23 scenarios against both the ordinary schedule and the private synthetic schedule. UI labels display the private cutoff and continue identifying the regular Wednesday rule.

The only cloud-template difference from the prior proposal is the default-empty `AcceptanceSchedule` parameter passed to the two new preorder functions. Resource count, roles, IAM policies, routes, media processor and all accepted legacy resources are unchanged. API/worker/frontend/template hashes have changed; the new manifest and staging policy replace the old ones. The revised template passed local scope checks; read-only AWS validation could not run because SSO expired and must precede change-set creation during the approved window.

## Fresh accepted baseline

Read-only inspection at **2026-11-29 15:53:49 UTC**, account `302154194958`, region `us-east-2`:

| Protected component      | Baseline                                                                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Restricted administrator | Amplify `d1aw7cfglvejmo`, branch `admin-dev-3b23b18`, Job 7, commit `13c01029344d072614935464da5f686c1e49916b`; Basic Authentication on, automatic builds off |
| Job 7 artifact           | `e08c16abe660a7d6c39646ec9546aa9eaaa90129a8a4933f672570b3b066ecb8`                                                                                            |
| Public storefront        | Same app, `main`, Job 10; automatic builds off, checkout locked                                                                                               |
| Job 10 artifact          | `6db7173801baad456138f9fdc33b56d47db04353c17de1ab207ecc0c0c4088c7`                                                                                            |
| Catalog                  | 129 records; `812d3d98c79eed23de032784456bf9deaa2a043d9a6615c366398ff5fb522bcc`                                                                               |
| Commerce                 | 85 records; `534cd4ff1b3585b1a7f86d58bf64b559a4c6ac1e5a3d942855efde72d6552634`                                                                                |
| Operations               | 125 records; `fe3508f49378352693d44462a3e9d551643add138aa930b15b6f025eded12201`                                                                               |

Catalog and Commerce match November 21. Operations differs only in 16 existing expiry-reconciliation shard checkpoints (`revision` and `roundCutoff`), consistent with the preserved scheduled worker. Functions, API routes/integrations, schedules, stacks and Product-integrity fence match the accepted checkpoint. Legacy API and isolated Catalog payment admission remain false. The protected legacy workspace was not edited. Repeat all critical observations before the future release; this checkpoint alone does not establish exclusivity.

## Exact proposed release scope

Create only **`batch-and-batter-dev-weekly-preorder`**, with the supplied template's 24 additions:

| Count | Resources                                                                                                                    |
| ----- | ---------------------------------------------------------------------------------------------------------------------------- |
| 3     | Lambdas: `batch-and-batter-dev-preorder-api`, `batch-and-batter-dev-preorder-worker`, `batch-and-batter-dev-media-processor` |
| 4     | One IAM role per function plus the preorder recovery role                                                                    |
| 3     | Function log groups, 14-day retention, retained on stack removal                                                             |
| 5     | Four alarms and one recovery-attention metric filter; no new notification email subscription                                 |
| 6     | Two API integrations, two routes, two invocation permissions                                                                 |
| 1     | `batch-and-batter-dev-preorder-recovery`, every minute, invokes only the new worker                                          |
| 2     | SES mailbox identities for the approved sender and recipient                                                                 |

No new database, bucket, queue, API or Cognito pool. Reuse the existing three tables and shared Product-media bucket. Functions use Node 24, concurrency 4/4/2, memory 512/512/1536 MB and exact artifact **VersionIds**.

| Route                                      | Destination/access                                                                                             |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| New `ANY /admin/preorder/{proxy+}`         | Preorder API; existing JWT authorizer `g2md57`, administrator group and exact owner subject                    |
| New `POST /preorder/stripe-webhook`        | Preorder worker; raw-body Stripe signature, timestamp, API version, test mode, account and metadata validation |
| Existing `POST /admin/products`            | Accepted shared Product writer, integration `uvyzvrd`, unchanged                                               |
| Existing `PUT /admin/products/{productId}` | Accepted shared Product writer, integration `tgjo8ic`, unchanged                                               |

Other explicitly proposed changes:

1. One temporary inline policy on `batch-and-batter-dev-api-artifact-publisher`: create-only upload/read-back of the **five exact manifest keys**, under `api-releases/<operation>/`, with the existing staging KMS key and expiry at the window end. Require `If-None-Match: *`; record VersionIds and independently verify downloaded bytes. Preserve its boundary/unrelated policies; remove only this temporary policy before closeout.
2. CORS only on the shared media bucket: restricted Amplify origin, `POST`, `content-type`, 300 seconds. Current bucket has no CORS. Preserve encryption, public-access blocks, ownership, policy and notifications; no public-read permission.
3. One **test-only** Stripe webhook for `payment_intent.succeeded`, API `2026-08-26.dahlia`, at the new route. Store its secret in new SecureString `/batch-and-batter/dev/stripe/preorder-webhook-signing-secret`, using the existing Stripe KMS key. Preserve old endpoint, secret and financial workers. No live keys. The pending key amendment adds one separate restricted TEST key and SecureString `/batch-and-batter/dev/stripe/preorder-payment-worker-key`; all existing keys/parameters remain unchanged.
4. Fast-forward only repository branch `admin-dev-3b23b18` to the reviewed `[skip ci]` commit after verifying its expected head. Add only `PREORDER_MODE=CONTROLLED_DEV` and the matching nonsecret `PREORDER_STRIPE_PUBLISHABLE_KEY` to its environment. Preserve accepted administrator settings, Basic Authentication, disabled automatic builds, compute role and `CHECKOUT_SUBMISSION_MODE=locked`. Start one explicit Amplify release. Do not push/deploy `main`.
5. Specified synthetic records and one controlled-admission record; create/delete one temporary unprivileged Cognito user. Do not change the existing owner account or group membership.

**Do not deploy the whole main CDK stack or reuse old approvals.** Its old release configuration predates the accepted Product writer. Inspect the actual new change set: exactly 24 additions, no existing-resource modification/replacement/deletion, and reviewed IAM. Any discrepancy stops execution.

## Permissions and financial behavior

New database writes are confined to `PREORDER*` and `PRODUCT_MEDIA*`. The API can scan Catalog read-only to list Products; it cannot write existing Product, slug, Drop, legacy order or ledger partitions. Product editing continues through the accepted writer/fence. No database delete permission. Image storage is restricted to Product staging/approved paths and reuses existing processing. Invocations are restricted by route/source or exact-function IAM grants.

Only the new worker can read the proposed dedicated restricted test payment key and new webhook secret, decrypt those exact parameters or send SES email. Email IAM requires the exact sender and sole recipient. API/processor roles have no Stripe-secret or SES permissions.

The separate `WEEKLY_PREORDER_V1` financial contract does not loosen legacy Cart/Drop validation. It verifies actual Stripe account, test mode, manual capture, USD, authoritative amount and menu/order/quote identities. Durable create/capture/cancel/refund commands preserve idempotency keys; ambiguous responses do not create a replacement payment or release capacity. Retry dispatch stops before the provider's idempotency retention boundary. Holds release only on canonical failure/cancellation/full-refund evidence.

Admission is checked atomically with capacity commitment: one owner, menu, run and recipient, maximum two-hour window. Bags and quotes never reserve capacity. The menu’s authoritative deadline and control record are checked immediately before capture. Ordinary menus still require Wednesday 9 PM Denver; the one private synthetic menu uses its explicitly bound cutoff. Pause blocks new admission; existing attempts retain recovery obligations. Only paid orders count toward production; unresolved attempts remain separate holds.

A successful capture response observed before cutoff proves on-time payment. Otherwise recovery needs authenticated provider event-time evidence; a late polling timestamp alone is not late-payment proof. Event times have second precision. Event-history pagination and per-order recovery progress persist across scheduled runs. Late successes follow the full-refund path; ambiguous partial refunds retain capacity. These paths passed local simulated-provider tests; actual provider permissions remain a hosted gate. Sources: [Stripe event objects](https://docs.stripe.com/api/events/object), [event listing](https://docs.stripe.com/api/events/list), [idempotent requests](https://docs.stripe.com/api/idempotent_requests).

## Approved email configuration

| Setting             | Value                         |
| ------------------- | ----------------------------- |
| Region              | `us-east-2`                   |
| Sender name         | Batch & Batter Cookie Co.     |
| Sender              | `orders@batchandbatter.com`   |
| Sole test recipient | `hello@batchandbatter.com`    |
| Reply-to            | `support@batchandbatter.com`  |
| Subject             | You're on the baking list! 🍪 |

These are deployment parameters, not hardcoded application addresses. SES is currently in its sandbox with no verified identities. Creating the two mailbox identities during the authorized window sends verification emails; the owner must click both links. No DNS/domain verification or production-access request is proposed. Reply-to does not require a third identity. [SES identity creation](https://docs.aws.amazon.com/ses/latest/dg/creating-identities.html).

Only paid orders create confirmations. Durable send state prevents automatic duplicate sends after an uncertain result. Website status distinguishes queued, submitted, failed and unknown; SES acceptance is not claimed as inbox delivery. The owner must observe a message in `hello@batchandbatter.com`, with correct reference, items, pickup instructions and reply-to. Messages identify the Stripe test. No real-customer email is authorized.

## Proposed window and synthetic limits

**Sunday, November 29, 2026, 9:30–11:30 PM MST** (`2026-11-30T04:30:00Z`–`06:30:00Z`). The private synthetic menu opens at **10:15 PM** and closes at **11 PM** tonight, using the real server clock and ordinary checkout/capture deadline comparisons. The proposed staging policy uses these exact times; another window requires updating it before execution.

Pause other Codex deployments, AWS changes and Catalog edits. Read-only checks can precede the window; manual release/test/cleanup mutations must remain inside it. Reserve the last 30 minutes for closeout/recovery. Do not start the frontend release after 10 PM or a new payment attempt after 10:50 PM. If setup/sign-ins cannot finish in time, keep admission closed and report the gap; do not compress recovery or improvise another deployment.

`acceptance-record-scope.json` fixes the proposed limits:

- Three synthetic Product slugs: `dev-weekly-20261129-chocolate`, `dev-weekly-20261129-cream`, `dev-weekly-20261129-lemon`. Retain Product/slug-owner/creation-receipt records. Never reuse or edit existing bakery Products.
- At most four illustrative photo uploads, with their metadata, receipts and staging/approved objects. Test replacement, arrangement and primary choice only on new synthetic Products.
- One private synthetic menu `01M8N9FED44ZENSE5VEHTJSWBR`, with ordering from Sunday November 29 at 10:15 PM to 11 PM MST. Its underlying normal weekly schedule remains November 30–December 6, Wednesday December 2 at 9 PM Denver closing, with example Friday/Saturday 1–3 PM pickup and three illustrative $6 flavors. These are not production business settings.
- At most 12 checkout attempts, eight successful Stripe TEST charges, $100 total test charges, and eight emails solely to `hello@batchandbatter.com`. Refund/cancel only this run's intents as needed. Retain order, quote, capacity, command, email and recovery records; no business-record deletion.
- One unprivileged user `dev-preorder-nonadmin-20261129`, created without invitation email/admin membership; delete and verify absence before closeout. One private owner administrator sign-in; private Stripe authentication if needed. Never request credentials in chat.

These are operator-enforced run limits in addition to application owner/menu/time/inbox controls; there is no claim of an application-wide eight-email or $100 budget. Stop initiating attempts at the first limit.

## Hosted execution and acceptance

1. Confirm authorization/exclusivity, renew private AWS sign-in, validate the revised template, then verify AWS identity, active jobs, branch heads/settings, stack events, function hashes/configuration, permissions, routes, fence and business records. Recheck SES/Stripe prerequisites and verify the designated menu/control keys do not already belong to another run. Stop on conflict or unexplained mutation.
2. Upload/read back the five artifacts; record versions. Bind the existing owner's subject and approved configuration. Inspect the actual CloudFormation change set/IAM; install once with admission absent/closed. Verify installed hashes, permissions, invocation restrictions and preserved fence.
3. Apply approved CORS and verify real image upload/derivatives on AWS. Verify both SES mailboxes. Create the dedicated Stripe TEST endpoint/secret; check the dedicated restricted-key capabilities and matching publishable key privately. A missing capability is a blocker, not permission to broaden an existing key.
4. Deploy the restricted frontend once. Verify Basic Authentication, owner login, no anonymous access, nonadministrator HTTP 403, CSRF, no hosted simulator/clock controls or exposed secrets, and unchanged public Job 10. Capture the actual hosted artifact/digest.
5. Capture fresh consistent Catalog/Commerce baselines immediately before writing. Create synthetic Products/photos; configure, preview and privately publish one menu at capacity 96. Verify the bag leaves all 96 available. Open the scoped control only after payment/email prerequisites pass.
6. Complete an actual test-card order; verify confirmation and inbox receipt, items/totals/pickup, paid-only production by flavor/day, CSV and order detail. Mark collected and verify current status. Repeat/retry checkout and prove one original payment.
7. Exercise a decline, an authentication-required card and concurrent checkout for the remaining capacity. Safely lower the adjustable limit for the capacity test, then restore 96; never below committed capacity. Verify the exact fully-booked copy, pause/resume and unresolved-versus-paid reporting.
8. Exercise lost browser response/retry and delayed delivery/replay of an event from the new endpoint/run only. Canonical recovery must not double-count or resend. Deliberately forced provider transport ambiguity and late-capture/refund remain locally proven unless actually exercised on Stripe; do not claim synthetic faults occurred remotely. At 11 PM verify HTTP rejection from a new checkout using a previously obtained quote/stale bag, unchanged capacity and no new Stripe intent/capture. Keep the separate admission gate valid until 11:10 PM during this check so the result proves menu-deadline enforcement rather than gate expiration. Existing-attempt replay remains readable and cannot create another charge. No hosted fake clock/payment endpoint exists.
9. Close admission, pause the new menu, retain the three Products inactive and all audit records, remove temporary staging policy and delete temporary user. Verify cleanup, outcomes, final routes/resources, and every pre-existing Catalog/Commerce record against baseline. Account separately for expected expiry checkpoints. Report and close the exclusive window.

The scheduler/webhook remain available after admission closes **only to reconcile already-admitted test attempts**, including necessary cancellation/refund and queued confirmation to the approved inbox. This narrow continuing recovery is included in the proposed authorization; it cannot create checkouts or capture after the deadline/control expires. Preserve it while any attempt is uncertain.

## Bounded recovery

Stop on artifact mismatch, extra infrastructure changes, materially different IAM, weaker fence, unexpected business mutation, conflict or inability to recover safely. No unrelated repairs or repeated deployment attempts.

Disable new admission and pause the synthetic menu first. Preserve evidence and financial responsibility. If needed, restore the captured Job 7 environment on the restricted branch, preserving Basic Authentication/checkout lock, then use supported Amplify **StartJob `RETRY`, jobId `7`** on that branch. Verify accepted commit `13c01029344d072614935464da5f686c1e49916b`, monitor the new job and recheck login/Product behavior. A retry creates a new build, so inspect its output rather than assuming its bytes match the retained artifact. [AWS StartJob](https://docs.aws.amazon.com/amplify/latest/APIReference/API_StartJob.html).

Do not use manual static hosting for a downloaded SSR artifact, force-reset repository history, restore table dumps or delete the new stack. Existing Product routes need no restoration because they were never changed. Restore prior absent CORS only when no authorized upload is active. Preserve new financial recovery/audit records with admission closed. If restoration cannot finish safely in the reserved time, report for further authorization; no open-ended repair authority is requested.

## Remaining gates, participation and costs

**Hosted gates:** renew expired AWS SSO, revalidate this revised template and fresh baseline, actual change-set/IAM review, restricted Stripe key/account/publishable-key verification, webhook setup, Linux Sharp execution, private authentication, SES verification, inbox receipt and the full hosted scenario. These are not already-passed local results. Current local tests reveal no known implementation blocker. Commercial launch remains separate.

**Owner during DEV acceptance:** approve scope/window and pause other changes; complete private AWS/admin/Stripe sign-in if needed; click both SES verification links; complete the test-card flow and confirm inbox receipt. Actual cookie photos are not needed for this controlled test.

**Owner before real sales:** actual photographs; final flavors, descriptions, ingredients, prices/allergens; cottage-food recipe eligibility, training and physical labels; exact apartment/kitchen/pickup permissions and hours; tax treatment/accounts; cancellation/refund policy. The [Denver launch checklist](DENVER_LAUNCH_CHECKLIST.md) separates these from website work and records the January 1, 2027 legislative transition. Illustrative content/zero tax are not approved business settings.

**Cost estimate:** budget **$5–10/month incremental AWS usage** for a lightly used retained DEV release, plus occasional build/test use. This is neither a cap nor an estimate of the whole existing account. The four alarms/custom metric are the main fixed addition; minute recovery means about 43,200 invocations/month. Existing tables, API, storage, Amplify, alarms and KMS still have their own charges. SES is the only newly used delivery service; no new database, queue, domain or SES production tier is requested. Recheck regional rates/SES tier during deployment. Sources: [CloudWatch](https://aws.amazon.com/cloudwatch/pricing/), [Lambda](https://aws.amazon.com/lambda/pricing/), [EventBridge Scheduler](https://aws.amazon.com/eventbridge/pricing/), [SES](https://aws.amazon.com/ses/pricing/), [Amplify](https://aws.amazon.com/amplify/pricing/).

## Consolidated authorization request

Approve this exact candidate for **Sunday November 29, 2026, 9:30–11:30 PM MST**, with exclusive activity; five create-only uploads; reviewed 24-resource stack with the one-menu private schedule; CORS-only change; restricted-branch source publication/deployment; one Stripe TEST webhook/secret; mailbox verification and bounded confirmations; specified synthetic records/temporary user; scoped test admission and narrow continuing recovery; cleanup and bounded Job 7 restoration.

Real payments, public deployment/menu publication, DNS changes, SES production access, existing bakery-data edits and infrastructure retirement remain excluded. Repeat critical checks at window opening and stop immediately on a stated condition.
