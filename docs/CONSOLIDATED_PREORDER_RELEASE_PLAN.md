# Consolidated weekly preorder release and hosted acceptance plan

**November 30 proposal:** the [consolidated existing-stack update and acceptance request](HOSTED_PREORDER_RELEASE_20261130.md) supersedes prior release proposals. It reuses the installed resources and retained TEST credential. The proposed 7:30–10 PM MST window is not authorized yet.

**Latest status — November 29, 10:00:29 PM MST:** the approved backend installed, but hosted acceptance stopped on a Cognito identifier validation defect. The exclusive window is closed, the frontend remains undeployed, and no synthetic business/payment records were created. See [closeout](HOSTED_PREORDER_CLOSEOUT_20261129.md) and [tested local correction / next acceptance plan](PREORDER_IDENTITY_CORRECTION.md). Earlier preparation/authorization statements below are historical.

**November 29 evening update:** local packaging, financial adapters, private hosted routes, email configuration and fresh read-only baseline checks are complete. The exact candidate, evidence, remaining hosted gates and single authorization request are in [Controlled hosted release](HOSTED_PREORDER_RELEASE.md). The plan below remains background; its preparation tasks are superseded by that report. The revised proposal is Sunday November 29, 9:30–11:30 PM MST, using one private synthetic deadline at 11 PM; the regular Wednesday 9 PM rule is unchanged. No deployment is authorized.

Prepared November 28, 2026 after integrated local acceptance. **Planning only; deployment, AWS writes, Stripe test-mode calls and commercial launch remain unauthorized.** No new approval is needed to finish local packaging and adapter tests. Ask for deployment authorization only when the exact candidate and rollback are reviewable.

## Release scope

Deliver the shared Product/photo editor, weekly menu administration, minimalist storefront/bag/checkout/confirmation, paid-order production/CSV, and pickup completion as one coherent release. Retain the current host applications, Cognito, Catalog/Commerce tables and reusable financial/media/notification components. Use distinct `WEEKLY_PREORDER_V1` records. Do not rewrite historical orders into the new shape or retire legacy workers during this release.

Existing accepted recovery references are recorded in `WEEKLY_PREORDER_IMPLEMENTATION.md`: administrator Job 7 and public Job 10, original artifacts and SHA-256 digests, Product writer/fence, historical data digests and checkout/payment lock state. Those references must be freshly verified before any future release window; a historical checkpoint is not current deployment approval.

## Finish locally before requesting deployment

| Release binding | Required implementation and evidence |
| --- | --- |
| Hosted frontend and API | Connect the verified UI to existing authenticated server boundaries; remove the local view/clock/payment controls and synthetic owner. Explicitly dispatch new preorder routes by version without changing legacy order handling. Strict request validation, CSRF/origin protection, administrator JWT/group checks, restricted preview and guest order access. Client errors must preserve uncertain checkout identity. |
| Shared photography | Package the reviewed shared-Product media integration using existing processor/gallery contracts. Prove exact Product ownership, checksum/type/dimension validation, replacement/reorder and private upload permissions. Deliver only published approved variants publicly. Preserve variants referenced by published menu/order snapshots; do not apply unreferenced-image cleanup to pinned historical images. Isolated Photography stays intact. |
| Payment adapter and recovery | Bind the provider-neutral coordinator to the existing Stripe transport and durable execution safeguards. Verify account, test/live mode, metadata ownership, amount/currency, captured amount and trusted completion timestamp before reconciling. A `find` miss cannot authorize another create after the safe idempotency interval. No fresh identity after ambiguity. Reuse existing recovery infrastructure through explicit version dispatch; prove it will continue even when no customer revisits. |
| Webhooks and refunds | Authenticate webhook signatures and account/mode, then use canonical provider state. Verify duplicate, delayed and out-of-order deliveries. Persist/refetch the idempotent full-refund command; unknown refunds retain capacity and stay off production. The local synchronous refund simulation does not prove delivery retries. |
| Confirmation and guest access | Route the existing durable paid-only confirmation record through the accepted notification boundary with deduplication and retry evidence. Production delivery status must replace the local-outbox marker. Bind customer capabilities to the existing secure guest/session pattern; avoid exposing customer records or capabilities in public caches/logs. |
| Business configuration | Apply owner-verified ingredients, allergens, prices, tax classification/fees, pickup details and customer terms. Production pricing must fail closed without an explicit verified policy. No commercial zero-tax assumption from local fixtures. Keep actual apartment details out of public pages until the owner explicitly approves their placement. |
| Reproducible release bundle | Produce final deployable frontend/backend/media artifacts, checksums, parameter diff, IAM diff, exact route destinations, actual resource change list and rollback artifacts. Confirm no simulator, fake identity, seed data or test-only endpoint is included. Run the complete acceptance/regression suite against those candidate entrypoints. |

These bindings remain engineering work, not merely an authorization gap. The current local harness is intentionally not offered as a deployment ZIP. Avoid adding new services unless an existing boundary cannot meet a measured requirement.

## One controlled DEV acceptance window

Before requesting the window, provide the owner with the immutable source commit/artifact manifest, expected resource and route changes, synthetic record scope, credentials/sign-in handoff needs, Stripe test-account scope, cleanup plan and time-bounded rollback. Obtain separate explicit permission for Stripe test-mode acceptance and synthetic hosted writes; previous November deployment windows have ended.

After authorization:

1. Verify window/time, exclusive activity, AWS identity, artifact hashes, current frontend jobs, IAM, route destinations, integrity fence and lock states. Capture fresh paginated business-data baselines and expected checkpoint-only activity. Stop on unrelated changes or scope drift.
2. Inspect actual infrastructure change sets. Install only the approved versioned application/media/payment bindings behind disabled customer admission. Preserve restricted authentication and accepted rollback artifacts. No historical business-record conversion or worker retirement.
3. Perform owner-assisted private authentication through the appropriate private interface. Test missing identity and an explicitly authorized temporary non-admin identity. Never collect passwords/tokens in chat.
4. Use explicitly approved synthetic shared Products/photos and one local-equivalent weekly menu in restricted DEV. Verify Product writer/fence, image ownership, menu preview/publication, public privacy, deadline and pause controls.
5. Exercise the acceptance matrix below using Stripe test mode only. Capture provider-object/command/order relationships and canonical outcomes; exclude payment secrets from evidence. Confirm test confirmations arrive only at approved addresses.
6. Verify every pre-existing business record is unchanged, apart from explicitly allowed operational checkpoints. Confirm all synthetic record deltas are authorized. Remove temporary permissions/users and verify their deletion. Retain synthetic records according to the approved scope; never silently delete financial evidence.
7. Recheck route destinations, effective IAM, invocation limits, legacy fence, isolated Photography, legacy recovery workers and frontend artifact hashes. Close the exclusive window with a concise pass/fail report. Customer payment admission stays disabled pending separate launch authorization.

## Hosted acceptance matrix

| Scenario | Pass evidence |
| --- | --- |
| Product/photo lifecycle | Same Product ID from editor to weekly menu and order snapshot; valid upload/replace/order/primary; stale/cross-Product operations rejected. |
| Menu lifecycle | Exactly 3–5 flavors, authoritative prices, Monday opening, Wednesday 21:00 Denver close through DST, Friday/Saturday windows, default 96 aggregate limit; preview remains private. |
| Bag/quote | Adding/editing/reloading bag writes no capacity. Old menu bag cannot use new menu price/identity. Tampered totals rejected. |
| Happy path | One paid provider charge → one paid order → one confirmation → correct flavor/day/total/revenue/CSV → pickup list → collected. |
| Duplicate actions | Concurrent/repeated starts and webhook retries yield one checkout/intent/capture/confirmation. Same key with changed payload is rejected. |
| Lost/uncertain response | Browser reload, service restart and delayed response recover the original identity. No new charge is dispatched after an ambiguous command ages beyond its safe retry interval. Holds stay visible until canonical resolution. |
| Failure and cancellation | Confirmed zero-funds terminal failure releases exactly its commitment; new deliberate checkout may retry. Mere abandonment or timeout cannot release unknown money. |
| Capacity race | Competing final-capacity payments cannot exceed the limit; quantities above twelve work when capacity permits. Pending holds prevent oversell without becoming production. No per-flavor inventory. |
| Pause/limit | Pause rejects new admission; already admitted attempts can resolve. Capacity increase preserves pause; decrease below commitments fails; explicit resume works only while ordering time permits. |
| Deadline | Exact cutoff rejects new starts; on-time completed payment delivered late qualifies; payment completed at/after cutoff triggers full refund, no production, and hold until verified refund. More capacity never extends time. |
| Production/fulfillment | Snapshot-consistent paginated report; unpaid/unknown/refunded orders excluded from baking; money/refund totals agree with canonical orders. Only paid orders can be collected; replay is harmless. |
| Access and operations | Public reads expose no customer/internal capacity data. Admin requires correct JWT/group; guest order access scoped. Signed webhook/mode/account restrictions hold. Reconciliation runs without browser activity. |
| Responsive UX | Repeat the full flow on desktop/mobile; keyboard focus, validation/errors, photo layout, collected state, legal notice and exact fully booked wording remain correct. |

## Rollback and stop rules

Stop on artifact mismatch, broader-than-approved changes, weakened Product fence/authentication/IAM restrictions, conflicting deployment, unexpected business-data changes or unrecoverable payment ambiguity. Do not repeatedly redeploy or repair unrelated infrastructure.

Disable new preorder admission first. Restore only the approved frontend/route/configuration destinations using verified rollback artifacts. **Keep financial reconciliation, immutable order/confirmation records and required image snapshots available** for attempts already admitted; a UI rollback cannot erase a charge or release an uncertain hold. Any recovery outside the approved scope/window requires escalation. Never roll back live data by restoring an old table dump.

## Commercial launch gates

After hosted test acceptance, obtain final owner evidence for address-specific apartment/zoning permission, training, eligible recipes, physical labels/allergen declarations, pickup access/hours, tax accounts/classification, applicable CDPHE registration, actual photographs and customer terms. See `DENVER_LAUNCH_CHECKLIST.md`, including January 1, 2027 changes.

Only a separate commercial-launch authorization may publish a real weekly menu or activate real payments. Start with the verified 96-cookie aggregate plan unless the owner chooses another capacity. Retire obsolete infrastructure later under a separate request, after historical financial obligations are resolved.
