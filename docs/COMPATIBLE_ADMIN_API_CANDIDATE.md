# Local compatible administrator API candidate — 1N-AZ

Status: ready for local release review following the 1N-BC draft-save correction.
The reproducible candidate ZIP has SHA-256 `c9447c78fa9b2b736743ca3fb015ff6fa707af10d6bdc18e45b6b9d087d1d6ac`.

The weekly editor still submits a full Drop. The draft-save transaction takes
name, description, opening and optional closing times, quantity limit, Denver
timezone, pickup location and instructions from that validated request. Omitting
the closing time clears it. Stored identity, lifecycle, creation time and opening
revision are authoritative. Supplying or omitting an opening revision preserves
both its stored value and its absence. The outer revision guards the transaction;
the server computes the next update timestamp.

The ordinary API baseline is the downloaded, hash-verified installed ZIP:
`3301a523d92ec3c48246ec922226042f678cb1353de01b31aca2700581a2697a`.
The builder embeds its `handler.js` unchanged inside a CommonJS closure. A separate
administrator closure dispatches only these additional routes:

- `GET /admin/products`
- `GET /admin/products/{productId}`
- `GET /admin/drops`
- `PUT /admin/drops/{dropId}/draft`

Every other event, route, context and return value is delegated to the installed
handler. Current financial source is excluded from the administrator bundle.
The current whole-backend build remains incompatible with installed financial
workers and must not be selected instead of this build.

## Reproduce locally

Using a separately retrieved local installed API ZIP (never commit the ZIP):

```sh
cd backend
node scripts/build-api.mjs --compatible-admin /absolute/path/installed-api.zip
node scripts/validate-compatible-admin.cjs /absolute/path/installed-api.zip /absolute/path/payment-worker.zip /absolute/path/expiry-worker.zip dist/api-release/api.zip "$REVIEWED_CANDIDATE_SHA256"
```

The validator requires compiled local test fixtures (`tsc`) and checks the three installed ZIP hashes and the independently supplied candidate digest.
Each handler is extracted from the same verified byte buffer. The public entry
point is exercised directly from the candidate ZIP. It instruments in-memory copies only;
it does not invoke live AWS or Stripe. It exercises the actual embedded legacy
repositories using a synthetic transactional store, compares candidate/baseline
records and state, checks installed worker schemas, quote-free payment start,
reservation/payment replay, generated events and representative HTTP parity.
This is not managed-DynamoDB concurrency or hosted payment acceptance.

Output is `backend/dist/api-release/api.zip`, with one `handler.js` and provenance
in `evidence.json`. Ordinary packaging tests overwrite this output: rebuild this
explicit mode LAST, then verify its mode, baseline hash and candidate hash. The
bounded release validator must receive a fresh installed infrastructure snapshot.
It permits only four JWT routes with their integrations/permissions, Catalog Scan,
and API Code. Its acceptance does not itself prove runtime compatibility.

## Fence and rollback

`TemporaryProductIntegrityFence-1NAX-20261030` MUST remain installed. This candidate
preserves legacy Product create/edit code; those paths do not become integrity-safe
merely because the four new routes were added. They remain denied by IAM.

The new reads tolerate existing ownership and READY records; draft changes use
existing revision and inventory guards. No Product write enablement is approved.
Removing the fence requires a separate integrity-safe Product writer upgrade and
verification. Do not remove it after this candidate's installation. Any rollback
to the accepted legacy API must also retain the fence and migrated records.

Public Job 10, restricted administrator Job 4, disabled payment admission and
locked checkout remain mandatory. Retained baseline dependencies and the composed
artifact require the normal release security/audit review; no exception is granted.
Hosted duplicate-activation acceptance remains NOT PASSED.
