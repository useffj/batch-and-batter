# Batch & Batter Cookie Co.

Batch & Batter is a weekly, prepaid, made-to-order cookie bakery. The customer-facing wordmark is **Batch & Batter**, with **COOKIE CO.** as its descriptor.

## Governing requirements — November 28, 2026

[Approved Weekly Preorder MVP](docs/APPROVED_WEEKLY_PREORDER_MVP.md) is the authoritative business specification. It supersedes the inventory-based PRD, technical specification, implementation plan and Drop roadmap wherever they conflict. Historical documents and deployed code remain recovery evidence, not the intended new ordering model.

[Implementation and launch report](docs/WEEKLY_PREORDER_IMPLEMENTATION.md) records the inspected deployment, local changes, financial compatibility boundary, test evidence and remaining launch gates. The independent local candidate preserves the accepted storefront, dashboard, Product writer and financial recovery code. The new weekly preorder modules and preview are **not deployed or connected to production routes**.

Read-only inspection on November 28 confirmed restricted administrator Job 7, public Job 10, Catalog 129 unchanged records, Commerce 85 unchanged records, checkout locked and payment admission disabled. Previous milestone status below is historical unless explicitly reconfirmed in the new report.

For the local weekly preview, see [the run instructions](web/preview/preorder/README.md). Do not deploy the simulation server or its sample data.

## Local development

Install Node.js **24.19.0** (Node 24 LTS, pinned in `.nvmrc`) and npm **11.11.0**. If using nvm, run `nvm install` and `nvm use` from the repository root. Use `npm install --global npm@11.11.0` if your npm version differs.

Run all application commands from `web/`:

```sh
cd web
npm ci
npm run dev
```

Open http://localhost:3000. No environment file or external services are required.

| Task                         | Command (from `web/`)  |
| ---------------------------- | ---------------------- |
| Unit tests                   | `npm test`             |
| Watch tests                  | `npm run test:watch`   |
| Lint                         | `npm run lint`         |
| Type-check                   | `npm run typecheck`    |
| Production build             | `npm run build`        |
| Serve local production build | `npm start`            |
| Check repository formatting  | `npm run format:check` |
| Format repository files      | `npm run format`       |

The type-check command generates Next.js route types before running strict TypeScript checks, so it works on a fresh checkout. Unit tests are colocated with application code. Formatting covers the repository; web dependencies live in `web/`, and backend and infrastructure dependencies live independently in `backend/` and `infra/`.

## Environment and security

`web/src/lib/env.ts` validates the existing `NODE_ENV` setting when Next.js loads its configuration. Next.js supplies the appropriate value for its commands. Only development, test, and production are accepted. Future settings should be explicitly validated here when actually introduced; never expose secrets through `NEXT_PUBLIC_` variables or Next.js configuration. No custom environment values are needed, so no `.env.example` is included.

Environment files, credentials (`*.pem`, `*.key`), dependencies, and generated artifacts are ignored. The lockfile is intended to be committed with the source. `.tools/` is ignored local bootstrap tooling, not part of the application.

## Structure and CI

- `web/`: Next.js 15.5.29, App Router, TypeScript, plain CSS, ESLint, Prettier, and Vitest.
- `backend/`: independent TypeScript catalog/API package, offline tests, local seed tooling, and a pinned esbuild Lambda bundle.
- `infra/`: CDK TypeScript app, pinned dependencies, assertions, and local synthesis.
- `shared/`, `tests/`: placeholders for later phases.
- `docs/`: approved governing documents, dependency risk record, and Phase 3A guide.
- `.github/workflows/ci.yml`: clean npm installation, formatting, type-checking, linting, unit tests, and a production build on pushes and pull requests.

CI has read-only repository permissions and no deployment steps, AWS credentials, or secrets. The repository is connected to GitHub and the initial web CI run passed. Separate backend and infrastructure jobs validate the API, deployment artifact, and CDK synthesis without AWS credentials or lookups; remote validation of Phase 4A awaits review and a later push.

The current retained frontend is pinned to Next.js 15.5.29. The November 21 dependency-risk acceptance applied only to its approved build. Recheck dependency advisories before any new deployment; no future risk acceptance is implied.

## Known Dependency Risks

See [the dependency risk record](docs/DEPENDENCY_RISKS.md) for the temporarily accepted Next.js/PostCSS risk, relevant advisories, and required review before production deployment.

## Backend and infrastructure validation

Use the same Node/npm baseline. From the repository root:

```sh
cd backend
npm ci
npm run typecheck
npm test
npm run build
npm audit
cd ../infra
npm ci
npm run typecheck
npm test
npx cdk synth
npm audit
```

The local CDK CLI builds the independent backend bundle and compiles the CDK app before synthesis. No AWS credentials, account ID, fixed Region, Docker, or global CDK installation is required. Generated `infra/dist/` and `infra/cdk.out/` are ignored. Do not deploy or execute the development seed against AWS without separate approval. See [infra instructions](infra/README.md).

See [Phase 4A catalog and Drops](docs/PHASE_4_CATALOG_AND_DROPS.md) for key patterns, public APIs, Lambda packaging, and development seed safeguards.
