# First customer pickup order

Local engineering checkpoint against restricted Job 6, public Job 10 and the accepted shared API. The existing restricted frontend remains read-only for shared Products. The local writer ZIP is built with `node backend/scripts/build-api.mjs --product-writer` and lives in backend/dist/product-writer-release. Candidate SHA-256: `ca1d5574113e8a60b240983cf8bc1f62e774c392107a00c089ac037dff89ce8e`. Its two routes require JWT authorization at API Gateway and administrator access-token claims inside the function.

| Capability                      | State   | Required evidence or connection                                                                                                                      |
| ------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared Product create/edit      | BLOCKED | Local writer validated. Accept both hosted routes and then enable shared dashboard controls.                                                         |
| Real shared photography         | BLOCKED | The isolated gallery works. Bind media to the actual shared Product ID and verify customer-visible delivery.                                         |
| Weekly Drop configuration       | PARTIAL | Shared reads and synthetic draft persistence accepted. Exercise the complete bakery workflow on the intended shared Drop.                            |
| Price and inventory             | PARTIAL | Per-Drop association exists. Verify shared price, planned stock and reservation limits through purchase.                                             |
| Pickup dates                    | PARTIAL | Draft windows and preview exist. Verify customer selection survives payment and appears in the pickup worklist.                                      |
| Public Drop display             | PARTIAL | Storefront rendering exists. Verify authorized assignment, visibility, images and ordering window for the same Drop.                                 |
| Cart and checkout               | BLOCKED | Cart and quote code exists. Approve tax/fee policy, connect the compatible release and verify totals. Checkout stays locked.                         |
| Stripe payment                  | BLOCKED | Hosted duplicate-activation acceptance remains NOT PASSED. Require controlled test-mode settlement before live admission.                            |
| Customer confirmation           | PARTIAL | Confirmation runtime tested locally. Connect worker, SES, IAM, settings and guest route; verify inbox receipt with frozen totals and pickup details. |
| Administrator orders and pickup | PARTIAL | Local flows exist. Verify an actual test-mode paid order appears once and can be marked collected.                                                   |

## Install and operate

1. Independently review the writer ZIP, generated bundle metadata and dedicated role. Precreate its named log group. Install as a separate Lambda with CATALOG_TABLE_NAME=batch-and-batter-dev-catalog and no route traffic. Keep the existing API role fence. No change to financial or expiry workers. Check effective permissions, including denial of direct writes, READY modification, Product deletion, Drop, Commerce and Operations writes. Check transaction member permissions using the real effective role before enabling UI.
2. Preserve existing route IDs, JWT issuer/audience and stage. Create two restricted Lambda integrations and route-specific invoke grants; switch only POST /admin/products and PUT /admin/products/{productId}. Capture original targets for rollback. Check other integrations and worker hashes before and after.
3. Under a separately approved DEV fixture window, use one identified synthetic inactive Product, one administrator-scoped UUID and no Drop association. Verify 401/403, identical create replay, conflict on reused key with different input and on duplicate slug, edit with If-Match, stale/missing revision, rename ownership, and rejected status transition. Compare Catalog before/after to the expected Product, owner and receipt. Preserve the fixture and receipt unless exact cleanup is separately authorized.
4. Enable only the shared Product create/edit relay and editor after backend acceptance. Preserve same-origin encrypted sessions, key reuse on retry, revision forwarding and isolated Photography. Keep status locked on existing Products. Create launch cookies active from the start. Weekly Drop inclusion controls which cookies are offered; global status transitions can wait.
5. If acceptance fails, disable shared UI writes, restore only the two previously fenced integration targets, verify legacy writes still fail closed and reads work. Retain committed Products, slug owners and receipts. Do not remove the fence or roll back Catalog data.

## Three deliverables in order

1. A real shared cookie managed safely in the dashboard, with an approved photograph attached and delivered using its shared identity.
2. One complete shared weekly Drop whose customer view matches the bakery's prices, quantities, ordering window and pickup dates. Obtain separate approval for publication.
3. One controlled test-mode order through payment, confirmation and collection. Resolve hosted duplicate activation, production pricing and confirmation delivery before seeking live payment admission.
