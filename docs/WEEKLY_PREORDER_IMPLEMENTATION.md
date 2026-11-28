# Weekly preorder MVP — implementation and launch report

> Historical foundation checkpoint. For the completed integrated local workflow and current remaining release work, see [integrated acceptance](INTEGRATED_PREORDER_ACCEPTANCE.md) and [consolidated release plan](CONSOLIDATED_PREORDER_RELEASE_PLAN.md).

Date: November 28, 2026. Owner location: ZIP 80205, City and County of Denver, Colorado. Status: **local foundation and functional preview completed; not launch-ready or deployed**.

## A. Revised implementation strategy

The exact owner-approved document is preserved in `APPROVED_WEEKLY_PREORDER_MVP.md` (SHA-256 `e3525e8a44612af17d998117796170fa380919bbbcd6f49d1ac9d19a14b5fe56`). It governs the new MVP. Inventory requirements in older documents are superseded; their deployed implementations remain recovery dependencies until separately retired.

| Option inspected                                       | Consequence                                                                                                                                                                                                                              | Decision                       |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| Change legacy carts and Drop inventory in place        | Existing payment workflow and settlement verify Cart status, reservation identity, inventory quantities, payment deadlines and expiry work keys. Removing those checks would affect historical financial recovery.                       | Do not use this as a shortcut. |
| Narrow versioned preorder path in the same application | A weekly menu snapshot and one aggregate capacity record replace per-flavor reservations. Reuse hosting, identity, Product data and suitable financial components through explicit adapters. Historical orders keep their existing path. | Selected and started locally.  |
| New application or broad infrastructure rewrite        | Duplicates useful completed work and increases launch effort.                                                                                                                                                                            | Not needed.                    |

Use the existing Catalog and Commerce tables for distinctly prefixed preorder records after authorization, with no new deployed table, queue, scheduler or notification service proposed at this stage. The model is internally named `WEEKLY_PREORDER_V1`; published legacy Drops are not converted in place. Reuse Product selection and pickup concepts while keeping the new record contract independent from reservation-specific Drop fields.

**Capacity mechanism:** one conditional transaction checks the published menu revision, updates the weekly commitment counter, creates one immutable checkout identity and writes one durable payment-work record. Revision conflicts force a reload; they cannot oversell. A bag writes only browser storage. Admission holds capacity at payment start, with paid, unresolved and retained production quantities counted together. Increasing the limit preserves the pause flag. Limit reductions below commitments fail. The default of 96 is a preparation suggestion, not a financial constant; the previous limit can supply the next suggestion. There is no twelve-cookie restriction.

**Deadline:** Monday opening is configurable; the menu must close Wednesday at 21:00 America/Denver. Friday and Saturday each have an owner-configured window. On-time verified payment completion qualifies even when its notification arrives later. Completion at or after closing becomes `REFUND_REQUIRED`, stays off the bake list and retains its commitment until a full refund is verified. Uncertain evidence never releases capacity. A provider-confirmed terminal cancellation with zero captured funds releases pending capacity. An authorization requiring capture is not a paid order.

**Conservative cancellation policy implemented locally:** a refund of an already paid order removes its production obligation but retains its capacity commitment. The owner can deliberately increase the limit before closing if production permits. A partial monetary refund alone never invents canceled cookie quantities; explicit canceled lines drive production. Confirm the customer cancellation/refund policy before launch. This conservative default needs no permission to continue local work.

## B. Existing work retained and inspected

The independent workspace preserves the latest local backend/infrastructure/documents from primary commit `28e0c294433e4920e3cd3a3d53c39ace8e8b6375` plus its existing local work, and the accepted-dashboard/shared-photography frontend candidate `231c3a04407f86090eabb45c3042e96590c737e3`. Combined source baseline: `8186b926370301d994d5274f23821591b3d444e7`. No protected legacy files were edited. No remote push occurred.

Retained: branding and hosting; Cognito and confirmed global sign-out; dedicated shared Product writer and slug/receipt integrity; shared Product editor; local shared-photography frontend candidate; isolated media processing; Stripe transport and command safeguards; immutable pricing and payment evidence concepts; confirmation, guest-access and fulfillment source and tests. Retained source is not a claim that every capability is installed or accepted end to end.

Fresh read-only AWS inspection after private access renewal, November 28 at 17:45 UTC:

| Check                                                                | Observed result                                                                                                     |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Restricted administrator                                             | Job 7 succeeded, commit `13c01029344d072614935464da5f686c1e49916b`; Basic Authentication on; automatic builds off   |
| Administrator artifact SHA-256                                       | `e08c16abe660a7d6c39646ec9546aa9eaaa90129a8a4933f672570b3b066ecb8`                                                  |
| Public storefront                                                    | Job 10 succeeded; automatic builds off                                                                              |
| Public artifact SHA-256                                              | `6db7173801baad456138f9fdc33b56d47db04353c17de1ab207ecc0c0c4088c7`                                                  |
| Catalog                                                              | 129 records; SHA-256 `812d3d98c79eed23de032784456bf9deaa2a043d9a6615c366398ff5fb522bcc`; exact match to November 21 |
| Commerce                                                             | 85 records; SHA-256 `534cd4ff1b3585b1a7f86d58bf64b559a4c6ac1e5a3d942855efde72d6552634`; exact match to November 21  |
| Historical order metadata                                            | 4 PAID, 5 EXPIRED, 2 FAILED; preserved                                                                              |
| Operations                                                           | 125 records; only 16 existing expiry reconciliation checkpoint rows advanced scheduled cutoff/revision fields       |
| Functions, routes, integrations, schedules, stacks and Product fence | Matched November 21 checkpoints                                                                                     |
| Checkout/payment admission                                           | Checkout locked on both frontends; API and isolated Catalog admission false                                         |

The Product write routes still target the dedicated writer. The existing inactive synthetic Product remains in the unchanged Catalog. No new live synthetic Product, Cognito user, temporary permission or live menu was created this turn. No deployment window was reopened; the November 21 windows remain closed.

## C. Eventual retirement inventory

Nothing listed here was disabled or removed from AWS.

| Current component                                                                                                                       | Eventual action and prerequisite                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /carts`, cart read/delete/item routes and cart payment start/read/confirm                                                         | Replace new-customer entry with preorder endpoints. Keep necessary financial recovery for old cart identities until all obligations settle.                         |
| `cart-domain`, `cart-repository`, per-flavor allocations and inventory-derived sold-out UI                                              | Retire from new ordering; retain historical schemas until no recovery path needs them.                                                                              |
| Drop composition, opening/reconcile-opening, reservation-oriented lifecycle and inventory fields                                        | Adapt reusable menu concepts; stop presenting inventory quantities to the bakery. Retire obsolete routes only after new menu publication and rollback are accepted. |
| `batch-and-batter-dev-expiry-worker`, `batch-and-batter-dev-expiry-reconciler`                                                          | Candidates for later removal once their historical cart/payment obligations and scheduled work are reconciled.                                                      |
| `batch-and-batter-dev-cart-expiry-reconcile`, cart-expiry event mapping, reservation queue/DLQ and reservation scheduler resources      | Candidate inventory-specific retirement after dependency and backlog audit. Not a blanket deletion of recovery infrastructure.                                      |
| Inventory waitlist routes/components, eight-minute bag countdown and twelve-cookie limit                                                | Excluded from the new flow; retain deployed baseline until the replacement is accepted.                                                                             |
| Reservation-only IAM statements, alarms, indexes and monitoring projections                                                             | Remove only with the component that owned them and a reviewed permission diff.                                                                                      |
| Payment worker, Stripe webhook, payment queue/DLQ, notification infrastructure, shared API, Cognito, Product writer and integrity fence | Preserve. The new workflow still needs financial reconciliation, notifications and identity safeguards.                                                             |
| Isolated Photography                                                                                                                    | Preserve its current isolation. Real shared Product photography remains a separate integration gap.                                                                 |

A read-only stack inventory found six shared-stack Lambda functions, seven queues, two event mappings, 32 alarms, three tables and 35 API routes/integrations. Resource counts alone do not justify deletion. Historical paid orders and recovery evidence must survive retirement.

## D. Local implementation delivered

- `backend/src/preorder-domain.ts`: Denver schedule validation, three-to-five-flavor menu schema, aggregate commitments, admission states, server quote snapshot, immutable checkout identity and verified-outcome transitions.
- `backend/src/preorder-repository.ts`: actual DynamoDB transactions, durable replay after lost responses, intent ownership, menu revision checks, capacity and pause operations, outcome reconciliation and order queries.
- `backend/src/preorder-production.ts`: paid-only fulfillment projection by flavor/pickup day, explicit partial cancellations, gross captured sales/tax/customer fees/refunds/net collected, unresolved-payment exceptions and spreadsheet-safe CSV. Processor settlement fees are not yet connected.
- Local React storefront and dashboard preview: approved wording and colors, illustrative photography, plus/minus controls, non-reserving persisted bag, contact/pickup form, synthetic payment progression, Overview/Products/Weekly Menu/Production/Orders navigation, editable capacity, pause/resume, paid-order production and CSV.
- A loopback-only synthetic preview uses the same repository against DynamoDB Local. Sample outcomes never reach Stripe. The new source is absent from all Next production routes and Lambda entrypoints.

**Still to implement:** authenticated weekly menu editing/publication, authoritative shared Product validation/photo delivery, production endpoint authorization, actual provider command/recovery adapter, signed webhook evidence and completion-time verification, stable authenticated guest order access, confirmations, partial-adjustment persistence and mark-collected wiring. Draft preparation currently validates a complete three-to-five-flavor menu; incomplete draft editing needs its own relaxed input schema before UI integration. The preview’s Products/Menu/Orders panels explicitly identify these gaps.

## E. Test and validation evidence

- Backend regression: 1,179 tests passed, plus 10 artifact tests and 4 API artifact tests; zero failures. Expected negative archive-validation tests emit diagnostic tracebacks while their assertions pass.
- Frontend: 637 tests across 33 files passed; strict type-check, lint and production build passed. The normal release build retains existing routes; it does not install the preview.
- DynamoDB Local 3.3.2: 19 acceptance checks using actual transactions. Sixteen concurrent identical requests produced one order and a single 24-cookie commitment. Twelve competing distinct requests filled the remaining 72 places and rejected six; aggregate total stopped at 96. Rejected requests created no orphan work or orders.
- Local acceptance also covered changed-payload replay rejection, lost transaction response recovery, stale quotes/revisions, pause surviving capacity increases, unsafe reductions, unresolved holds, cancellation release, deadline rejection, delayed/duplicate success, late-paid refund quarantine, verified refund release and paid-refund capacity retention.
- Domain tests cover Denver standard/daylight time, ambiguous/nonexistent wall times, exact cutoff, quantities above twelve, 80% warning, pickup/menu mismatch, nonzero synthetic tax, partial cancellations, production totals and CSV formula protection.
- Preview cleanup: verified shutdown removes both uniquely named local tables. Preview and in-memory database processes are stopped.
- Browser checks at desktop 1280×900 and mobile 390×844: bag/pickup/contact/synthetic payment/confirmation; the three-cookie Saturday order increased production from 48 to 51 with Friday 36 and Saturday 15; CSV matched those rows. Bag survived reload. Capacity increased from 96 to 120 while remaining paused. Fully booked/pending/closed messaging and mobile overflow were checked. Screenshots and CSV are preserved with the report.

**Acceptance boundary:** no Stripe test-mode call, hosted duplicate-charge acceptance, email delivery, real tax calculation, authentication acceptance for new endpoints or real Product photo association occurred. The concurrency test proves the local database transaction invariant, not deployed Stripe integration. The preview is a working local milestone, not a commercial launch claim.

## Financial compatibility work next

The legacy `payment-workflow.ts` and `payment-settlement.ts` compare Cart/attempt/order/inventory identities and deadlines. Do not fabricate a legacy cart or simply skip those checks. Introduce an explicit version dispatch for new order and work identities. Reuse the existing provider transport and durable command/execution rules through a preorder adapter; keep the old branch intact for historical recovery.

Before hosted acceptance:

1. Persist one provider-create command per admitted checkout. Acquire execution ownership before calling Stripe; bind the returned intent to exactly one order. Recover ambiguous creates without generating fresh identities.
2. Verify provider account, test mode, intent metadata, amount, currency, captured amount and trustworthy completion time. Recheck the menu deadline immediately before provider initiation/capture. Payment begun near closing may require cancellation or refund; capture authorization alone does not qualify.
3. Reconcile duplicate/out-of-order notifications against canonical provider state. Make full refund commands durable and idempotent; late payment remains visible until refund confirmation. Never release from browser abandonment, timer, transport failure or TTL alone.
4. Retain expired-command ambiguity protections. Stripe may prune idempotency keys after at least 24 hours, so a stale command cannot simply be sent again under a new key. [Stripe idempotent requests](https://docs.stripe.com/api/idempotent_requests).
5. Atomically create compatible immutable paid-order/confirmation/guest-access records without duplicate messages or fulfillment obligations. Preserve canonical prices and a verified jurisdiction-specific tax policy. [Stripe manual capture](https://docs.stripe.com/payments/place-a-hold-on-a-payment-method), [Stripe webhook delivery](https://docs.stripe.com/webhooks).
6. Test repeated activation, lost responses, concurrent attempts, retries across restarts, late/canceled/unknown outcomes, refunds, confirmations and production agreement with one provider charge per checkout. Replace obsolete stock-allocation acceptance with aggregate-capacity acceptance; keep financial idempotency checks.

The local work record is only the durable handoff foundation: it is not yet a leased executable Stripe command. Hosted deployment remains blocked until that adapter and authorization are complete.

## F. Launch-critical owner verification

The address is in Denver; ZIP alone does not establish a particular apartment’s zoning or lease permission. No private address, password or token is requested in chat.

- **Apartment and pickup:** verify the unit’s zone district and obtain the appropriate home-occupation approval; obtain landlord/building permission for production and customer pickup. Denver distinguishes cottage-food sales from generic online retail, which does not allow residential handoff. Confirm access, customer traffic and the permitted pickup hours. [Denver home businesses](https://www.denvergov.org/Government/Agencies-Departments-Offices/Agencies-Departments-Offices-Directory/Community-Planning-and-Development/Plan-Review-Permits-and-Inspections/Zoning-Permits/Apply-for-Commercial-Zoning-Permits/Home-Businesses).
- **Hours, recipes and labels:** Denver’s linked guide lists sales between 8 AM and dusk, traceable producer/product labels, ingredient/subingredient disclosure and a cottage-food disclaimer. Its older tax and eligibility statements must not be treated as a current determination for every recipe. Verify the specific six-ounce recipes, fillings, allergens, final package weight/label wording and permitted pickup windows with current authorities. Preview windows are synthetic examples, not approved apartment pickup hours. [Denver cottage-food guide](https://www.denvergov.org/files/assets/public/v/1/community-planning-and-development/documents/ds/commercial-zoning/handout_residential_sales_english.pdf).
- **Food safety:** complete current qualifying training, including safe preparation, cooling, storage, packaging, sanitation and allergen cross-contact controls. CSU explicitly identifies a January 2027 transition. [CSU cottage-food training](https://extension.colostate.edu/offering/cottage-food-safety-training/).
- **2027 rule change:** HB26-1033’s relevant amended cottage-food provisions take effect January 1, 2027. Registration, labeling and eligible-food requirements need to be checked against the actual launch date. Do not apply the expanded 2027 permissions to a 2026 launch. CDPHE’s page returned HTTP 403 during research; the signed act and CSU guidance were reviewed instead. [Signed HB26-1033](https://leg.colorado.gov/bill_files/117161/download).
- **Taxes and fees:** confirm whether these particular sales qualify for cottage-food/food exemptions, required registrations, applicable Denver/state/district treatment and any customer fee policy. Denver’s older cottage-food guide says no sales tax, while general prepared-food tax guidance describes taxable categories. This requires a classification decision, not an assumed percentage. The local zero-tax fixture is explicitly synthetic; production must refuse to quote without an approved pricing policy. [Denver tax FAQs](https://www.denvergov.org/Government/Agencies-Departments-Offices/Agencies-Departments-Offices-Directory/Department-of-Finance/Our-Divisions/Treasury/Business-Tax-Information/Business-Tax-FAQ), [Colorado sales tax guide](https://tax.colorado.gov/sales-tax-guide).
- **Business settings:** provide final recipes/photos/prices, Monday opening, permitted Friday/Saturday pickup windows/location/instructions, customer cancellation/refund/no-show terms and production verification that 96 six-ounce cookies fit the actual oven/time/cooling/packaging plan. These do not prevent continued local implementation.

## G. Maintenance and cost implications

One weekly counter and one live paid-order query eliminate per-flavor reservation allocation from the intended new path. No new recurring cloud service was installed. At the initial bakery volume, a direct weekly order query avoids a separate reporting pipeline and schedule. Strongly consistent pages are not an atomic multi-page snapshot; a report revision/check is needed if concurrent updates span pages before release.

Costs remain at the existing deployment baseline until authorized retirement. Later savings should come from less expiry/inventory work and fewer associated queues, alarms and policies, but no dollar estimate is claimed without usage/billing evidence. Temporary dual-path maintenance is necessary for financial recovery. The new command adapter should reuse existing operational facilities rather than add another queue or scheduler without a demonstrated gap.

## H. Shortest path and next authorization

1. Finish the local versioned payment/recovery adapter and production-order integration; prove financial idempotency and late/refund behavior with controlled test fixtures.
2. Finish real shared Product photography and the weekly menu editor/publisher using the accepted auth/Product boundaries; connect the reusable storefront and five-section dashboard to authorized server endpoints.
3. Prepare one concrete restricted DEV release with exact artifacts, IAM/resource/API change scope, rollback and synthetic-data acceptance plan. Only then request a new exclusive window and authorization for that specific deployment and Stripe test-mode acceptance.
4. Pass the owner’s full 18-point acceptance, including confirmation delivery and marking a test order collected. Reconcile old obligations before requesting separate legacy retirement.
5. Obtain explicit commercial launch authorization after business/legal/tax gates are verified. Real payments and customer-facing menu publication remain unauthorized.

**No authorization is needed for the next local engineering work.** No approval request is being made for an unfinished release. Protected AWS systems, bakery Products/Drops, checkout locks and disabled payment admission remain unchanged by this work.
