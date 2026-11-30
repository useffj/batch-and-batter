# Dedicated preorder TEST key — approval amendment

November 29, 2026, before the approved 9:30–11:30 PM MST window. **Prepared locally; awaiting explicit approval. No AWS or Stripe configuration was changed.**

Read-only Stripe preflight confirmed that the existing `batch-and-batter-dev-payment-worker` restricted key has only Payment Intents Write. Actual requests returned HTTP 403 for account identity, event history and refund history, while PaymentIntent search succeeded. The approved preorder adapter requires those reads and refund writes for safe recovery. The approved plan says a missing capability is a blocker, not permission to broaden the existing key.

The bounded amendment is:

- Create one separate restricted **TEST-only** key named `batch-and-batter-dev-preorder-worker` in account `acct_1UL8LdDz3QSwRsAl`.
- Allow **Payment Intents: Write; Accounts: Read; Events: Read; Charges and Refunds: Write**. No other permissions or connected-account delegation. Stripe groups refunds with charges, so that permission is broader than refund-only at the provider level; the application retains exact owner/menu/intent/amount checks and the approved test limits.
- Store only that new key in new SecureString `/batch-and-batter/dev/stripe/preorder-payment-worker-key`, using existing Stripe KMS key `bbab61f8-a4a7-4627-a4fb-4016a8bfc803`.
- Change only the **new** preorder worker's secret path and exact SSM/KMS parameter grants. It will have no access to the old `/stripe/payment-worker-key`. Preserve existing keys, permissions, parameters, financial workers and webhook.
- Keep the key available for the already-authorized narrow reconciliation of this run after admission closes. It creates no new ordering access, live-payment authority, production-email access or public exposure.

The CloudFormation resource list remains exactly **24 additions**, with no extra function, role, bucket, database, queue or route. The additional SecureString is created explicitly during the window, like the separately approved dedicated webhook secret. Existing policies are untouched. All original synthetic-record limits, sole test inbox, 11 PM menu cutoff and 11:30 PM end remain binding.

Only two upload artifacts change:

| Artifact                 | New SHA-256                                                        |
| ------------------------ | ------------------------------------------------------------------ |
| `preorder-worker.zip`    | `c370f6742ebe6a7c2622d008f133a4fd21f1a391aa6bd6deeaf8cae9a18497c3` |
| `preorder.template.json` | `1788382b53de2b3ea7a2e32883676b22e24c4d255bf1b5f5b345526fa75eac72` |

API, media and frontend bytes are unchanged. The new manifest and five-key staging policy replace the earlier versions only upon approval. Typecheck, deterministic packaging, four scope/IAM tests and read-only AWS template validation passed. The earlier 1,188 backend tests, 644 frontend tests, ten real-clock checks and both 23-scenario financial suites cover the unchanged application behavior.

No key permissions will be expanded automatically. If this amendment is declined, payment admission stays closed and paid-order/email acceptance remains blocked. Other checks may proceed only within the already-approved scope. Do not start the frontend release after 10 PM or new payment attempts after 10:50 PM; preserve recovery time even if setup is delayed.

**Requested approval:** create this one dedicated restricted TEST key and encrypted parameter, bind only the new worker to it, and use the two replacement artifact hashes within tonight's existing window. No change to the existing payment key is requested.
