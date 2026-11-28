# Integrated weekly preorder — local acceptance

November 28, 2026. **Integrated local workflow passed; no deployment or real payment activation.** This report supersedes the remaining-local-work list in `WEEKLY_PREORDER_IMPLEMENTATION.md`. The exact approved specification remains `APPROVED_WEEKLY_PREORDER_MVP.md`.

## Completed experience

The same shared Product identifiers now connect the existing Product writer and photo gallery to weekly menu publication, the customer bag, immutable paid orders, production totals and pickup completion. No individual flavor inventory is introduced.

- **Products and photography:** create/edit through the existing writer; reuse gallery upload, validated processing, replacement, arrangement, primary image and alternative text. The real Sharp processor creates approved variants. Product ownership and manifest revisions are enforced. Published menus retain their selected photo/recipe snapshots when the reusable Product changes later. Local images are explicitly illustrative and do not depict the three named recipes accurately.
- **Weekly menu:** choose 3–5 active Products and prices; configure Monday opening, fixed Wednesday 9 PM America/Denver closing, Friday/Saturday pickup and one aggregate capacity. Default 96; next draft inherits the latest limit. Save, preview, publish locally, pause/resume and adjust capacity. Published prices/recipes/pickup instructions are frozen. Another week can be drafted while the current week is open; publication waits until that week closes.
- **Customer:** menu → persistent browser bag → contact and pickup → durable simulated payment → itemized confirmation and pickup instructions. Bags and quotes hold no capacity. Payment admission atomically commits capacity. Recovery uses the original checkout identity and an order-specific access capability. A lost response or refresh does not create a second order. US phone input is normalized; no customer account is required.
- **Production and fulfillment:** consistently read paid-order reports, quantities by flavor/day, paid orders, gross sales, tax/fees/refunds/net collected, CSV and individual orders. A separate idempotent fulfillment record marks a paid order collected. Collection does not erase the week's production totals. Unpaid or unresolved attempts never become baking requirements.
- **Availability:** server checks enforce opening/deadline, aggregate capacity and manual pause. The preview refreshes availability/reporting every ten seconds when visible; checkout admission remains authoritative between refreshes. The approved fully booked message is retained verbatim.

## Browser acceptance actually performed

Desktop 1280×900 and mobile 390×844, using only loopback services and fictional contact information:

1. Edited Chocolate chunk while retaining its Product identity. Uploaded the illustrative PNG through the Product editor; processed it, attached it as the second image, selected it as primary and saved. The weekly menu used that new primary image.
2. Selected Chocolate chunk ($6), Cookies & cream ($6.50) and Lemon sugar ($6), with Monday November 30 opening at 9 AM, Wednesday December 2 closing at 9 PM, Friday/Saturday 1–3 PM example pickups and capacity 96. Preview did not publish; explicit local publication did.
3. Ordered two Chocolate chunk and one Cookies & cream for Saturday December 5: **3 cookies, $18.50**. Chose an uncertain simulated payment, refreshed the browser and recovered that same checkout. Dashboard showed 3 pending and **0 to bake**.
4. Completed that simulated payment. Confirmation included reference **7663D5FCDE8F**, lines, $18.50 total and pickup window/location/instructions. One confirmation was generated in the local outbox; **no email was sent**.
5. Dashboard showed **1 paid order, 3 cookies, $18.50 sales, 93 remaining**. Saturday production was Chocolate chunk 2 and Cookies & cream 1. Downloaded CSV matched those rows exactly.
6. Advanced the local clock to Saturday, opened the order and marked it collected. The customer receipt and administrator order showed Collected; production remained 3.
7. In the test clock, returned to ordering hours, paused, increased capacity to 120 and verified the pause persisted, then resumed. Lowered the local test limit to 3: the storefront automatically displayed the exact fully booked message with quantity controls disabled. Advanced to Wednesday's deadline: ordering closed, and raising capacity back to 96 did not reopen it.
8. Checked mobile storefront, dashboard, and confirmation. Both storefront and dashboard document widths were 390 px with no page overflow. The mobile dashboard navigation scrolls horizontally. Verified the saved gallery remained attached after reload.

Screenshots and downloaded CSV are in `../../outputs/integrated-preorder-20261128/` relative to this checkout. Test logs are in `../integrated-preorder-20261128/`. The screenshot toolbar and date controls are local acceptance tools, not intended customer features. A screenshot's simulated date can differ from the actual capture date.

## Automated verification

| Check | Result |
| --- | --- |
| Backend regression tests | 1,179 passed |
| Worker artifact verification | 10 passed |
| API artifact verification | 4 passed |
| Web regression tests | 637 passed |
| Real image processor tests | 26 passed |
| Existing DynamoDB Local preorder scenarios | 19 passed |
| New integrated DynamoDB Local scenario groups | 19 passed |
| Backend compilation; web type checking, lint and production build | Passed |

The integrated script tests actual DynamoDB transactions and the existing Product/media repositories. It includes concurrent checkout replay, simultaneous last-capacity admissions, >12-cookie orders, stale prices/revisions, Product/photo ownership, administrator policy denial, order capability denial, paid-only collection, one confirmation per paid order, lost create-response recovery across coordinator restart, failed payment retry, deadline rejection, on-time payment delivered late, late payment refund uncertainty/recovery, and expired ambiguous commands. Provider amounts are simulated; no card or Stripe endpoint is used.

Its independent scenario ends with **7 paid orders, 41 cookies (Friday 26, Saturday 15), $271.50 gross captured sales, $12 refunded, $259.50 net collected**. One deliberately unresolved additional attempt retains one cookie and appears as an exception; it is excluded from the 41-cookie production requirement. These are disposable acceptance records, separate from the browser's three-cookie example.

## Important acceptance boundaries

The browser harness uses an explicit synthetic administrator and a local payment provider. Its HTTP adapter is loopback-only and rejects production mode, but **must never be deployed**. Local 401/403 tests exercise the real administrator policy with missing/non-admin claims; they are not new hosted Cognito acceptance. Order access capabilities are tested locally, not accepted as a production session design.

There is no installed preorder Stripe adapter, signed webhook/reconciliation binding, production email delivery, real tax policy, or hosted weekly-menu route wiring in this milestone. The provider-neutral coordinator and durable records are exercised with simulation. The existing accepted app still builds and stays on its existing routes. Local completion is not a claim that the preview server is a releasable application artifact.

The next consolidated release work and hosted acceptance gates are in `CONSOLIDATED_PREORDER_RELEASE_PLAN.md`; owner and website compliance responsibilities are in `DENVER_LAUNCH_CHECKLIST.md`.

## Preservation and cleanup

Base source: `af653a4ba95bd86d990d261682107d888928986f`; work branch: `codex/integrated-weekly-preorder-20261128`. All changes are in the independent checkout. No remote push, AWS operation, live Catalog/Commerce write, Cognito change, infrastructure retirement, live menu publication or Stripe call was performed in this milestone.

The previously recorded recovery baseline remains restricted administrator Job 7, public storefront Job 10, the shared Product fence, isolated Photography, existing financial/expiry workers, locked checkout and disabled payment admission. Earlier Job 6 was superseded by the separately accepted Job 7. This milestone did not re-inspect AWS and makes no new assertion about unrelated external activity. The protected legacy workspace was not edited.

Acceptance cleanup verified zero remaining local tables before stopping DynamoDB Local. Both owned services are stopped (ports 4176 and 18765 closed), and the browser viewport was reset. The accompanying `cleanup.json` records these checks.

## Repeat locally

Use the existing Node 24 toolchain and installed repository dependencies. Start DynamoDB Local on **127.0.0.1:18765**, using `-inMemory -sharedDb`; never point the scripts at AWS. Compile with `backend/node_modules/.bin/tsc --project backend/tsconfig.json`, then run `node backend/scripts/test-integrated-preorder-local.mjs` for the automated scenario or `node web/scripts/preview-integrated-preorder.mjs` for the browser workflow at `http://127.0.0.1:4176`.

Each run creates uniquely named `bb-integrated-local-*` tables using fixed fake credentials and a transport guard that rejects other endpoints. The browser harness seeds illustrative Products and an unpublished empty weekly draft. It needs no AWS sign-in. Stop the preview before stopping DynamoDB Local so cleanup can complete. No preview data is intended to survive teardown.
