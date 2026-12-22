# Phase 1 verification

**Phase 1 is accepted for local development. It is not production-ready.** The results below are for the application code and tests at `8bf59b53b5b398ee4156dcd4237393db6b40403b`. Later documentation-only commits leave both unchanged. Hosted CI results and the review of the final commit are recorded in the pull request. See [deployment blockers](#deployment-blockers).

## Local acceptance results

| Check | Result at `8bf59b5` |
| --- | --- |
| Frozen install | Passed with pnpm 10.32.1. |
| Typecheck | Passed. |
| Lint | Passed with 0 errors and 21 warnings. |
| Unit tests | 198 passed. |
| Production build | Passed. |
| Firebase emulator rule tests | 44 passed. |
| Production startup checks | All 11 HTTP status assertions matched after the server started. |
| Playwright | 11 passed and 1 skipped across desktop and mobile Chromium. The saved-model case was skipped on mobile because the closet stage viewer is desktop-only. |
| Account isolation | 29 passed in desktop Chromium. |

## Reproduce locally

Use Node 24 and pnpm 10.32.1 in a fresh checkout without local environment files, integration keys or `GOOGLE_APPLICATION_CREDENTIALS`. Next.js reads local configuration during build and startup.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test
corepack pnpm build
```

Run the rule suite with Java 25 or newer on `PATH` and the emulator ports available. See [Firebase emulator setup](firebase-security.md#run-the-rule-tests).

```sh
corepack pnpm test:rules
```

Run the browser suite with Chromium and port 3210 available. The [Playwright configuration](../playwright.config.ts) starts a local development server with integration keys blanked.

```sh
corepack pnpm exec playwright install --with-deps chromium
corepack pnpm test:browser
```

Run the account isolation suite with Java 25, Chromium and ports 3214, 3215 and 3217 to 3219 available. It starts its own Firestore emulator. Do not run it alongside the development server or the browser suite in the same checkout, because they share build output.

```sh
corepack pnpm test:accounts
```

After building, run the Bash script from the credential-free production startup step in the [CI workflow](../.github/workflows/ci.yml) with port 3211 available. It waits for `GET /`, then checks these responses.

| Request | Expected |
| --- | --- |
| Signed-out `POST /api/recommend` and `POST /api/live` with `{}` | 200 |
| Anonymous POST to scan, style check, Live token, garment model, body model and face texture | 401 |
| Anonymous GET on the garment and body model task routes | 401 |
| `POST /api/scan` with a placeholder bearer token and no server integration configured | 503 |

The workflow has four GitHub Actions jobs, covering build and startup checks, emulator rules, the browser suite and account isolation. All four suites pass locally. The workflow references no repository secrets, uses pinned action commits and grants the token read-only repository contents access. An empty browser or account suite fails its job.

## Browser coverage

The [Playwright suite](../tests/browser/phase1.spec.ts) at `8bf59b5` covers signed-out item and outfit persistence, route navigation, missing-credential states and the signed-out Live Vision gate. Its desktop model-viewer case seeds a saved model and synthetic GLB in a post-failure state. The signed-out fixture renders that state without exercising an authenticated poll.

A separate browser worker reported the checks below on `1c2d669b38f87296bb7444e11a553c68f62c77f3`. Later code changes affected account handling, which was checked again as described under [account isolation](#account-isolation). The rest of this table was not repeated by hand afterwards. The worker used Chromium against the loopback app with the indicated fixtures and mocks.

| Area | Worker result and setup |
| --- | --- |
| Dashboard, navigation and mobile drawer | **Pass.** Credential-free loopback app on desktop and mobile Chromium, including the local-mode dashboard, desktop sidebar, mobile navigation and item drawer. |
| Closet and outfits | **Pass.** Synthetic upload and seeded items covered item persistence, filtering, sorting, selection and removal. Signed-out recommendations ran locally. Saved outfits and wear history survived reload. |
| Authentication and error states | **Pass.** Signed-out style check and body generation made no provider API request. Mocked sign-in showed bearer headers and 401, 429 and 503 states for style check and recommendations. The latter kept local recommendations visible. |
| Live Vision | **Pass.** Signed-out startup requested neither media nor a token. Mocked sign-in and synthetic video showed track cleanup after token failure and during navigation away while media acquisition was pending. |
| Body Scan and face dialog | **Pass.** Synthetic upload persisted. Simulated camera denial showed an alert. Synthetic video exercised desktop and mobile dialog controls and track cleanup after capture, dismissal and navigation. |
| Saved models and viewer | **Pass.** Mocked Tripo refresh failures preserved the saved model and displayed an error. A mocked Fal 404 preserved the body model. Real browser rendering with a synthetic GLB and mocked asset responses showed loading, ready and error states. |
| Hydration and console | **Pass in production. Intermittent development warning remains open.** The worker reported no unhandled page errors and no production hydration mismatches. Direct development loads of `/outfits` and `/settings` intermittently logged a Radix hydration mismatch. The production run reported a Vercel Analytics script 404 outside Vercel. |
| Google OAuth, live Firebase, hardware media and live providers | **Not tested.** The credential-free run used mock authentication, synthetic media and controlled responses. |

### Account isolation

The [account suite](../tests/account) uses synthetic Firebase accounts, a local Firestore emulator and the unmodified [Firestore rules](../firestore.rules). It fails on uncaught page errors and on any request to a live or billable service. It covers these behaviors:

- **Cloud sync.** Nothing is written to a cloud closet until it has been read successfully in that session. A failed read keeps scan drafts, starts no upload or 3D job, and can be retried. Late reads do not reach another account.
- **Wardrobe import.** The first import into an account without a closet clears the local copy once Firestore confirms it. A refused import keeps the local copy and can be retried. An import whose outcome is unknown is finished or retried by the same account, even after a signed-out edit, and is not given to another one. With two tabs open, both show the imported wardrobe. Signing in again neither duplicates nor overwrites. Signing out returns to a separate local wardrobe.
- **Captured media.** Live captures, body-scan photos and scan tasks are stored per account. Media saved without an account is never moved automatically. The signed-in user can add it, leave it or delete it after confirming.
- **Late results.** Style-check, scan submission, polling, upload and face-bake results are discarded after an account switch.

The [unit tests](../tests/frontend/identity-storage.test.ts) add claim, fingerprint and storage failure cases.

One test delays a Firestore SDK function in the served development bundle, because the network cannot produce that ordering. It fails if the function cannot be found. Sign-in itself is simulated through stored auth state.

## Independent review

Reviews were made by a separate model, read-only, without running the code.

| Commit | Scope | Result |
| --- | --- | --- |
| `43ca8a1` | All Phase 1 changes | Accepted, no blocking findings. Two account-data findings were then confirmed and treated as blocking. |
| `d460d68` | The fixes for those findings | Accepted, no blocking findings. |
| `3f28fab` | Wardrobe import, media consent and the account suite | Not accepted. With two tabs open at sign-in, the second could overwrite the imported closet. Fixed, together with a repeated-commit case found while testing the fix. |
| Final commit | The corrected import | Recorded in the pull request. |

## Known limitations

- An import whose result cannot be confirmed leaves the wardrobe in the browser. Other accounts see a notice until the original account signs in again or someone clears it in Settings.
- If the import did reach the cloud and the local wardrobe was edited before it was confirmed, the local copy is kept with the same notice. It must be exported or cleared by hand.
- Two tabs or devices that edit the same closet at once do not merge. The last save replaces the item and outfit lists.
- Automatic import needs Web Locks and Web Crypto, which browsers provide only on HTTPS or localhost. Elsewhere, an account without a closet sees a sync error while a local wardrobe is waiting.
- While a cloud read has failed, the closet page shows an empty wardrobe below the sync warning.
- Sign-out is unavailable while the closet is loading.
- Adding media to an account while a scan page is open resets that page's view.

## Deployment blockers

Resolve these before exposing the app publicly:

- Rate and access limits on the public asset proxy.
- Approved-host restrictions for the Gemini and Fal base URLs.
- Approved-host restrictions on additional model URLs returned by providers.
- A timeout on Gemini Live token requests.
- Cleanup of expired ownership and quota records.
- Recovery for 3D jobs that a provider accepts and bills but whose ownership record fails to save.
- Verification against live Firebase and real Google sign-in.
- Verification with real cameras and microphones.
- Verification of live Gemini, Tripo and Fal integrations.
- Confirmation of the reported [Tripo V2 retirement](provider-verification.md#known-provider-changes) and a possible move to V3.

## Acceptance against the plan

| Plan item | Status |
| --- | --- |
| Frozen install, typecheck, lint, unit tests and build | Passed locally. See the acceptance results above. |
| Firebase emulator rules | Passed locally. [Rule tests](../tests/firebase) cover client closet and source-image access plus denial of browser access to server records. |
| Credential-free production startup | Passed locally for the requests in the [CI workflow](../.github/workflows/ci.yml). |
| Protected endpoint failures | Local production checks cover anonymous and unconfigured cases. [Backend tests](../tests/backend) cover invalid identities with a substitute verifier. |
| Ownership isolation and quotas | [Server code](../lib/server/security/usage.ts) checks ownership and updates quotas transactionally. [Backend tests](../tests/backend) cover owner isolation, quotas and storage failures with substitutes. Live Firestore transactions remain unverified. |
| Browser regression tests and signed-out persistence | Passed for the cases exercised. The [suite](../tests/browser/phase1.spec.ts) verifies item and outfit persistence after reload. |
| Bounded asset handling | [Asset tests](../tests/assets/asset-policy.test.ts) cover host, redirects, response type, size, timeout and range handling with mocked fetch. The [face-bake route tests](../tests/backend/models.test.ts) cover ownership and provider model selection. |
| Live provider and credential-dependent checks | Open. Hosted CI, live Firebase Admin and IAM, Firebase rule deployment and sync, real Google sign-in, real camera and microphone hardware, Gemini REST and Live, Tripo, Fal and live provider asset URLs remain unverified. See [provider verification](provider-verification.md#known-provider-changes) for upstream compatibility concerns. |
| Independent exact-commit review | See [independent review](#independent-review). |

## Disposition of earlier findings

| Finding | Disposition |
| --- | --- |
| Client ID tokens | **Resolved.** Signed-in provider calls use the [authenticated fetch helper](../lib/client/api-auth.ts), which puts Firebase ID tokens in same-origin request headers. |
| Failed Tripo polls overwrite saved assets | **Resolved.** The [refresh hook](../components/closet/use-garment-model-refresh.ts) reports request failures without rewriting saved assets. The [task merge](../lib/client/model-task.ts) retains saved URLs and ready status on unsuccessful refreshes. Tasks without ownership still return 404 and require regeneration. |
| Flat uploads and unbounded source photos | **Resolved.** The [scan UI](../components/scan/scan-content.tsx) prepares a JPEG for the [per-user Storage path](../lib/firebase/client.ts). The [upload helper](../lib/client/media-storage.ts) keeps JPEGs within the byte limit and compresses or downsizes as needed, rejecting results that remain too large. Live Storage upload remains unverified. |
| Recommendation payload includes photos | **Resolved.** The [dashboard](../components/dashboard/dashboard-content.tsx) clears the image field and omits source and model fields before posting. |
| Missing 401, 429 and 503 states | **Resolved.** [Client error handling](../lib/client/api-auth.ts) maps these statuses to sign-in, quota and unavailable states. The dashboard retains local recommendations. |
| No UI calls to `/api/scan` or `/api/live` | **Open for AI scan classification.** The [scan UI](../components/scan/scan-content.tsx) uses manual entry. The [legacy live text endpoint](../app/api/live/route.ts) remains API-only. Live Vision uses the [Live token endpoint and session client](../lib/client/gemini-live.ts). |
| Provider timeouts, retry behavior and sanitized errors | **Resolved for REST adapters.** [Upstream requests](../lib/server/model-providers/upstream.ts) use deadlines, response caps and controlled errors. Automatic retries are disabled. A timed-out creation can still be billed. [Provider limits and methods](provider-verification.md#limits) |
| Provider base URL validation | **Resolved for Tripo.** The [Tripo adapter](../lib/server/model-providers/tripo-garment.ts) requires the provider domain or a subdomain. **Open for Gemini and Fal origin allowlists.** Their [shared URL check](../lib/server/model-providers/upstream.ts) requires HTTPS or loopback HTTP, and the server sends keys to the configured origins. |
| Asset proxy authentication and fetch bounds | **Bounds resolved. Public access remains open.** The [proxy](../app/api/wardrobe/model/asset/route.ts) uses the [shared asset policy](../lib/server/asset-policy.ts) for exact HTTPS hosts, redirect revalidation and time and byte bounds. It sends private, no-store responses. The route still accepts approved URLs without sign-in or a task ownership check to support saved previews in local mode. |
| Face-bake downloads | **Resolved for fetch bounds.** The [face-bake route](../app/api/body-scan/model/face-texture/route.ts) resolves the owner's task. The [baker](../lib/server/body-model-face-bake.ts) buffers the model under the shared download limits, including redirect checks. |
| Live token scope | **Open.** The [token route](../app/api/gemini/live-token/route.ts) limits tokens to one use and sets expiry times. It does not bind them to a model or session configuration. |
| Ownership and quota retention | **Open.** [Firestore records](../lib/server/security/usage.ts) have no automatic cleanup. Quota windows reset logically, with one record per user and operation. |
