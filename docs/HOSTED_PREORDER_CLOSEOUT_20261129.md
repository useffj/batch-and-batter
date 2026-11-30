# Hosted preorder closeout — November 29, 2026

**Acceptance blocked; exclusive window closed at 10:00:29 PM MST.** No second deployment was attempted. Other sessions may resume. This closeout supersedes the preparation and approval-hold status in the earlier release documents; those archived approval artifacts remain unchanged.

The approved 24-resource backend installation completed. The new services then rejected the existing administrator's valid Cognito subject because configuration used strict RFC UUID validation. Owner and nonadministrator requests returned HTTP 400 before their authorization checks could complete. Anonymous access returned 401. This is a release defect, not an owner sign-in failure. The restricted frontend was never pushed or deployed, and no Product, menu, photo, order, payment, capacity hold or confirmation was created during this run.

## Installed resources and final destinations

Account `302154194958`, region `us-east-2`; stack `batch-and-batter-dev-weekly-preorder` is `CREATE_COMPLETE`. The executed replacement change set contained exactly the reviewed 24 new resources. The original change set with the ambiguous email subject was left unexecuted. The sole approved subject adjustment was `You're on the baking list!`.

| Resource type | Installed resources |
| --- | --- |
| Three Lambda functions | `batch-and-batter-dev-preorder-api`, `batch-and-batter-dev-preorder-worker`, `batch-and-batter-dev-media-processor` |
| Four IAM roles | `batch-and-batter-dev-preorder-api-role`, `batch-and-batter-dev-preorder-worker-role`, `batch-and-batter-dev-media-processor-role`, `batch-and-batter-dev-preorder-recovery-role` |
| Three log groups | `/aws/lambda/` followed by each function name; 14-day retention |
| Four alarms | `batch-and-batter-dev-preorder-api-errors`, `batch-and-batter-dev-preorder-worker-errors`, `batch-and-batter-dev-media-processor-errors`, `batch-and-batter-dev-preorder-recovery-attention` |
| One metric filter | Recovery-attention events in the new worker log group |
| Two integrations, two routes, two invoke permissions | New private preorder API and signed Stripe webhook routes below |
| One recovery schedule | `batch-and-batter-dev-preorder-recovery` — **disabled at closeout** |
| Two SES email identities | `orders@batchandbatter.com` and `hello@batchandbatter.com` — both verified |

| Route | Final integration / destination | Result |
| --- | --- | --- |
| `ANY /admin/preorder/{proxy+}` | `290my7d` → `batch-and-batter-dev-preorder-api` | JWT required; runtime acceptance blocked |
| `POST /preorder/stripe-webhook` | `kojazn4` → `batch-and-batter-dev-preorder-worker` | New Stripe destination disabled; signed-handler acceptance pending |
| `POST /admin/products` | `uvyzvrd` → `batch-and-batter-dev-shared-product-writer` | Unchanged |
| `PUT /admin/products/{productId}` | `tgjo8ic` → `batch-and-batter-dev-shared-product-writer` | Unchanged |

Five approved artifacts were uploaded once, read back, and hash-verified. Installed function code, configuration, role policies/trust and API invocation restrictions matched the reviewed release. The five immutable staged versions are retained as evidence; temporary staging permissions are removed.

Outside the 24-resource stack, the two approved encrypted Stripe settings and one disabled TEST webhook remain. No frontend resources or deployment jobs were created.

## Permissions and authorization

The new API cannot write legacy Product/Drop records; its record permissions are restricted to the reviewed preorder and shared-media keys. Only the new payment worker role can decrypt the two exact new Stripe settings, using the approved KMS context, and send SES messages from the exact approved sender to the exact approved recipient. API/media roles have no Stripe-secret or email-send access. Existing roles, Product-integrity fence and invocation boundaries were unchanged.

The dedicated key was verified in the intended Stripe TEST environment, with only Payment Intents Write, Accounts Read, Events Read, and Charges and Refunds Write. No existing Stripe key was changed. The new signing secret and restricted key remain encrypted in their two approved settings. Their plaintext staging files and private owner-session material were removed.

**Hosted permission acceptance is incomplete:** anonymous 401 passed; expected nonadministrator 403 and successful owner access did not pass because both received 400. The temporary test user was deleted and the original Cognito user set verified unchanged. Local passing tests of the correction do not replace hosted authorization acceptance.

## Business data and payment reconciliation

Every pre-existing Catalog and Commerce record matched the opening baseline. Digests use the same canonicalization as the opening capture.

| Table | Final count | SHA-256 |
| --- | ---: | --- |
| Catalog | 129 | `812d3d98c79eed23de032784456bf9deaa2a043d9a6615c366398ff5fb522bcc` |
| Commerce | 85 | `534cd4ff1b3585b1a7f86d58bf64b559a4c6ac1e5a3d942855efde72d6552634` |
| Operations | 125 | `c3ea04327c28aac6af861b91127a9fe40412e96d0491bfd585b0053c4615fbb8` |

Operations changed only through 16 expected legacy expiry-checkpoint updates. No new preorder records exist in any of the three tables. Stripe search for the approved run's menu returned no PaymentIntents; no payment creation/capture was attempted. There are no paid orders, unresolved attempts, capacity commitments, refunds or confirmation deliveries to recover.

The dedicated TEST credential **is not needed for recovery and can safely be revoked under separate authorization**. It was retained encrypted rather than performing an additional unapproved credential mutation. Nothing in this closeout authorizes its use for another run.

## Cleanup and protected systems

- New Stripe destination `we_1UhMZCDz3QSwRsAl1eVUSr1O`: disabled and visually verified. Legacy destination `we_1UL9sRDz3QSwRsAltZc2CYuR`: active, unchanged.
- New recovery schedule: disabled after proving there were no outstanding obligations. New payment admission remains absent/closed.
- Temporary create-only staging policy: removed; original publisher policies restored exactly.
- Temporary nonadministrator user: deleted; absence and original user set verified.
- Shared image-bucket CORS: restored to its prior absence; no images uploaded. Bucket policy, public restrictions, encryption, ownership and notifications unchanged.
- Private sign-in server: stopped; session/refresh material and temporary plaintext secrets removed.
- Both SES mailbox identities remain verified in the sandbox. Two requested verification messages were sent; **zero order confirmations** were sent. No DNS change or production-email access request occurred.
- Restricted administrator remains accepted **Job 7**, public storefront remains **Job 10**, and restricted remote source remains `13c01029344d072614935464da5f686c1e49916b`.
- Existing financial/expiry workers, legacy routes/schedules/settings, shared Product writer/fence, isolated Photography, checkout lock, disabled payment admission, bakery Products/Drops and protected legacy workspace remain unchanged.

The new stack and its alarms/logs remain installed. This is a safe stopped release, not an accepted launch or deletion of the new infrastructure.

## Remaining acceptance and local correction

Hosted photography/derivatives, menu publication, Stripe purchase/retries/declines/capacity races, signed/delayed webhook recovery, SES confirmation/inbox receipt, production/CSV/collection, desktop/mobile flow and actual after-deadline checkout rejection **remain unverified**. No claim is made that tonight's 11 PM server deadline was exercised. The real Wednesday 9 PM America/Denver rule and system clock were unchanged.

The minimal local correction and passing tests are documented in [Identity correction and next acceptance plan](PREORDER_IDENTITY_CORRECTION.md). It is not deployed. A fresh exclusive window, consolidated artifact/configuration scope and explicit authorization are required before any subsequent cloud changes or controlled purchase.
