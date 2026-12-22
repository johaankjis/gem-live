# Phase 1 verification

Status on 2026-12-22: **not accepted.** This records what was checked from the documentation and CI worker's tree. Frontend, provider-adapter, asset-proxy and browser-test work was not in it. Integrated verification must be repeated on the final SHA.

## What was checked

Application code is the integration base `69fec9ccbbf4e76880817f1b32af460bcc289264`. The change that adds this file touches only `README.md`, `.env.example`, `.github/workflows/ci.yml` and this document.

The plan and rules references are [phase-1-plan.md](phase-1-plan.md) and [firebase-security.md](firebase-security.md). Environment and integration behavior is in the [README](../README.md).

## Reproduce

Use a fresh clone or worktree with no `.env.local`, in a shell without integration keys or `GOOGLE_APPLICATION_CREDENTIALS`. Next.js loads `.env.local` during build and start, which would make these checks use your configuration. Node 24 and pnpm 10.32.1 are required.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test
corepack pnpm build
```

Rule tests need Java 25 or newer on `PATH` and free ports 8080, 9199, 4400, 4500 and 9150:

```sh
corepack pnpm test:rules
```

Browser tests need Chromium and free port 3210:

```sh
corepack pnpm exec playwright install --with-deps chromium
corepack pnpm test:browser
```

The production startup checks are the step named "Credential-free production startup checks" in [`ci.yml`](../.github/workflows/ci.yml). After `pnpm build`, its script runs in Bash from the repository root with port 3211 free. It starts `next start` and asserts these statuses:

| Request, with no integration configured | Expected |
| --- | --- |
| `GET /` (readiness) | Below 400 |
| `POST /api/recommend` and `/api/live` with `{}` | 200 |
| `POST` to scan, style check, Live token, both model routes and face texture without a token | 401 |
| `GET` on both model routes with a task ID and no token | 401 |
| `POST /api/scan` with a bearer token | 503 |

## Results

Run locally on Linux x86_64 (Debian 12) with Node 24.22.2 and pnpm 10.32.1.

| Check | Result |
| --- | --- |
| Frozen install | Passed. |
| Typecheck | Passed. |
| Lint | Passed with 0 errors and 29 warnings. |
| Unit tests | 29 of 29 passed. |
| Production build | Passed. |
| Production startup checks | All 11 status assertions passed, plus the readiness request. |
| Firebase emulator rule tests (Temurin 25.0.5.1) | 44 of 44 passed. |
| Workflow validation (actionlint 1.7.12 with shellcheck 0.12.0) | No findings. |
| Pinned `pnpm/action-setup` commit, run outside GitHub | Selected pnpm 10.32.1; frozen install left the lockfile unchanged. |
| Browser tests | **Failed: "No tests found".** `tests/browser/` does not exist on this base. |

## Not verified

- **Hosted CI.** The workflow has not run on GitHub. Runner setup, `actions/setup-node`, `actions/setup-java`, dependency caching and `playwright install --with-deps` are unexercised.
- **Browser behavior.** No browser test ran. The machine used here also lacks Chromium's system libraries, so none could.
- **Live providers.** No call was made to Gemini, Tripo or Fal.
- **A real Firebase project.** ADC, token verification and revocation checks, the IAM roles named in the README, API enablement and rule deployment are untested.
- **Quotas and ownership against Firestore.** Unit tests cover them with an in-memory substitute. Rule tests cover browser access only, not the server's transactions.
- **Interactive paths.** Google sign-in, camera, microphone, Live sessions and 3D viewing.

## Expected CI state

The workflow has three independent jobs.

| Job | Runs | State on this base |
| --- | --- | --- |
| Typecheck, lint, unit tests and build | Frozen install, checks, build, startup checks | Expected to pass, from the local results. |
| Firebase emulator rules | `pnpm test:rules` on Java 25 | Expected to pass, from the local results. |
| Browser tests | `pnpm test:browser` | **Expected to fail** until the browser specs are merged. |

The browser job deliberately does not pass `--pass-with-no-tests`. A missing or empty suite must block final acceptance.

No job reads a repository secret. Actions are pinned to release commits, and the workflow token is read-only.

## Acceptance against the plan

| Plan item | Status |
| --- | --- |
| Frozen install, typecheck, lint, unit tests, build | Passed locally on the base application code. |
| Firebase emulator rule tests | Passed locally. |
| Credential-free production startup | Passed locally. |
| Protected endpoint failures | Passed for anonymous and unconfigured cases; invalid tokens covered by unit tests with a substitute verifier. |
| Ownership isolation and quotas | Unit tests with substitutes only. |
| Browser regression tests | Pending: specs not merged. |
| Signed-out local persistence | Pending: needs a browser. |
| Bounded asset handling | Pending: asset proxy and downloader work not merged. |
| Live provider and credential-dependent checks | Not run. |
| Final exact-SHA independent review | Pending. |

## Pending integrated verification

These come from reading the base code, not from running it in a browser. Confirm each is resolved or accepted on the integrated SHA.

**Frontend**

- No client request carries an ID token (`components/`, `lib/client/`).
- A failed Tripo poll replaces the item's `model3d` record without `modelUrl`, `thumbnailUrl` or `previewUrl`, and the change is saved (`components/closet/closet-stage-panel.tsx`, `components/closet/item-detail-drawer.tsx`). The closet page selects its first item automatically, so this needs no click. A later successful poll can restore an owned task's links. A task with no ownership record always returns 404.
- The scan page uploads to `wardrobe-source-images/{itemId}.jpg` and does not resize images (`components/scan/scan-content.tsx`).
- The dashboard posts whole items, including photo data URLs, to `/api/recommend`.
- The UI has no sign-in, quota or unavailable states for 401, 429 and 503.
- No UI calls `/api/scan` or `/api/live`.

**Provider adapters**

- Request timeouts, retries and sanitized errors. Operational limits are expected in `docs/provider-verification.md`, which was not on this base.
- The `TRIPO_API_BASE_URL` host check accepts any hostname containing `tripo3d.ai`. `GEMINI_API_BASE_URL` and `FAL_QUEUE_BASE_URL` have no host check. Provider keys are sent to these hosts.

**Asset handling**

- `/api/wardrobe/model/asset` has no authentication, has an incomplete host blocklist, follows redirects and does not bound response size.
- The face-bake download follows redirects and reads the whole response into memory.

**Operations**

- Live tokens are single-use and time-limited but not restricted to a model or configuration.
- Ownership and quota documents have no retention policy.
