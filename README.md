# Gem Live · Closet Copilot

Closet Copilot is an experimental AI wardrobe and personal styling app. It tracks clothing and outfits, recommends combinations from the closet, and runs photo-based style checks. Optional integrations add a live camera and voice stylist, garment and body reconstruction, and face-textured GLB previews.

> **Phase 1 is partly integrated.** The backend now requires a verified Firebase identity for paid provider work, but the browser UI does not send one yet. Today only local mode works from end to end: style check, Live sessions and 3D generation fail from the UI even when configured. Read [Known gaps](#known-gaps-pending-integrated-verification) before you connect real accounts or existing data. Verification evidence is in [docs/phase-1-verification.md](docs/phase-1-verification.md). Nothing here is deployed, and the app is not ready to be exposed publicly.

## Prerequisites

| Tool | Needed for |
| --- | --- |
| Node.js 24.x | Everything. |
| pnpm 10.32.1 | Everything. The package manifest pins it. With Corepack installed, run `corepack enable` or prefix each pnpm command with `corepack`. |
| Java 25 or newer | Firebase emulator rule tests only. See [Java without a system install](docs/firebase-security.md#java-without-a-system-install). |
| Chromium for Playwright | Browser tests only. Install with `pnpm exec playwright install --with-deps chromium`. On Linux, `--with-deps` installs system libraries and needs root. |

## Local development

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). No environment file is needed. In local mode the dashboard, closet, outfits, scan form and settings work, and inventory, saved outfits and captured frames stay in browser storage. The inventory starts empty. The scan form adds items from a photo and the details you enter. Recommendations come from the local scoring engine, which needs at least a top, a bottom and shoes.

For a production-mode local run, use `pnpm build` followed by `pnpm start`.

## Environment and integrations

Copy [`.env.example`](.env.example) to `.env.local` and fill in only what you use. Restart the dev server after changing it. Never commit credentials.

| Variables | Read by | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Server | Enables Gemini classification, recommendations, style check, live text replies and Live session tokens. |
| `GEMINI_API_BASE_URL`, `GEMINI_MODEL` | Server | Optional overrides for Gemini REST calls. Live tokens do not use them. |
| `NEXT_PUBLIC_GEMINI_LIVE_MODEL` | Browser | Optional Live model override. |
| `FIREBASE_ADMIN_PROJECT_ID` | Server | Project used to verify ID tokens and to store task ownership and quotas. Required for every privileged feature. |
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `..._AUTH_DOMAIN`, `..._PROJECT_ID`, `..._STORAGE_BUCKET`, `..._MESSAGING_SENDER_ID`, `..._APP_ID` | Browser | Firebase web app. With any of these missing, the app uses browser storage. The server also reads the storage bucket to validate Tripo source URLs. |
| `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID` | Browser | Optional. |
| `TRIPO_API_KEY`, `GARMENT_3D_PROVIDER`, `TRIPO_API_BASE_URL` | Server | Garment reconstruction. Only the `tripo` provider exists. |
| `FAL_API_KEY` or `FAL_KEY`, `HUMAN_3D_PROVIDER`, `FAL_QUEUE_BASE_URL`, `FAL_HUMAN_MODEL_ID` | Server | Body reconstruction. Only the `fal` provider exists. |

- Next.js writes `NEXT_PUBLIC_*` values into the build, including the server's copy of the storage bucket. Rebuild after changing them.
- An empty value is not the same as a missing one. Delete an optional URL, model or provider line instead of blanking it. To use `FAL_KEY`, delete the `FAL_API_KEY` line.
- The server sends provider API keys to whatever the `*_BASE_URL` settings name. Treat those settings as trusted operator input.

### Firebase web app

Create a Firebase web app with Google sign-in enabled and your development host authorized, plus Firestore (the `(default)` database) and Storage. Keep anonymous sign-in disabled. A signed-in user's closet is saved at `users/{uid}/private/closetState`. The access rules in this repository are described in [docs/firebase-security.md](docs/firebase-security.md) and have not been deployed. Deploying them is outside Phase 1.

### Firebase Admin on the server

The server uses the Firebase Admin SDK with [Application Default Credentials](https://cloud.google.com/docs/authentication/application-default-credentials) (ADC). The repository holds no service account key, and there is no variable for pasting key contents.

1. Set `FIREBASE_ADMIN_PROJECT_ID` to the same project as `NEXT_PUBLIC_FIREBASE_PROJECT_ID`. Tokens from any other project are rejected with 401.
2. Provide ADC in one of these ways:
   - Local development: `gcloud auth application-default login`. User credentials also need a quota project, set with `gcloud auth application-default set-quota-project` or `GOOGLE_CLOUD_QUOTA_PROJECT`.
   - A service account key file kept outside the repository, with its absolute path in `GOOGLE_APPLICATION_CREDENTIALS`.
   - On Google Cloud, the service account attached to the runtime. Other hosts need their own way to supply ADC, such as workload identity federation.
3. Enable the Identity Toolkit and Cloud Firestore APIs, and grant the server's identity:

| Role | Why |
| --- | --- |
| Firebase Authentication Viewer (`roles/firebaseauth.viewer`) | Each token check also looks up the user to reject revoked or disabled accounts (`firebaseauth.users.get`). |
| Cloud Datastore User (`roles/datastore.user`) | Read and write task ownership and quota documents. |

These roles come from the calls in the code and have not been exercised against a real project. Admin SDK access bypasses security rules, and the Firestore role reaches every document in the database, including users' closets.

Missing or unusable credentials produce 503. Do not set `FIREBASE_AUTH_EMULATOR_HOST` or `FIRESTORE_EMULATOR_HOST` for a running app. The first makes the Admin SDK accept unsigned tokens, and the second redirects ownership and quota data.

## Access control, ownership and quotas

Browser clients must send `Authorization: Bearer <Firebase ID token>`. The server takes the user ID only from the verified token.

| Route | Sign-in | Per user, per minute / per UTC day |
| --- | --- | --- |
| `POST /api/recommend` | Optional | 10 / 100 |
| `POST /api/live` | Optional | 15 / 150 |
| `POST /api/scan` | Required | 10 / 100 |
| `POST /api/style-check` | Required | 10 / 100 |
| `POST /api/gemini/live-token` | Required | 3 / 20 |
| `POST /api/wardrobe/model` (Tripo) | Required | 3 / 10 |
| `POST /api/body-scan/model` (Fal) | Required | 2 / 5 |
| `GET` on both model routes | Required, task owner | 60 / 3000, shared |
| `POST /api/body-scan/model/face-texture` | Required, task owner | 3 / 20 |
| `GET /api/wardrobe/model/asset` | **None yet** | None |

**Local fallback.** `recommend` and `live` answer locally, without calling a provider, when there is no `Authorization` header or when Gemini or Firebase Admin is unconfigured. With a token and both configured, the caller gets 401 for a bad token, 429 over quota and 503 if verification or the quota store fails. These cases do not fall back. A Gemini failure after admission does.

**Status codes.** 400 invalid input, 401 missing or invalid identity, 404 unknown task or another user's task, 429 quota exceeded, 502 provider failure, 503 unavailable configuration or backing service.

**Quotas**

- Counts live in Firestore at `providerQuotas/{base64url(uid)}.{operation}` and are updated in a transaction. If Firestore fails, the request is refused.
- Windows are fixed UTC minutes and days, so a burst can straddle a boundary.
- A request is counted when it is admitted. A later provider failure is not refunded.
- A Live token allows one session for up to 30 minutes. The quota counts tokens, not what happens inside a session.
- Limits are per user. There is no global or spend limit and no IP rate limit, so also set budgets with each provider and control who can sign in.

**Task ownership**

- A new Tripo or Fal task is bound to its creator at `providerTasks/{provider}-{taskId}`. Polling and face baking check that binding.
- If the provider accepts a job and the binding write then fails, the request returns 503. The job may still be billed, and the app cannot retrieve it.
- There is no automatic cleanup of ownership or quota records.

**Existing data**

- Task IDs created before ownership records existed return 404. There is no backfill tool. Regenerating means a new, billable provider job.
- A garment source image at the old flat path `wardrobe-source-images/{itemId}.jpg` is rejected by the server. Regenerating that garment needs a new upload under `wardrobe-source-images/{uid}/`.
- Old images are not moved or deleted. The new rules would block browser access to them, but download URLs already issued keep working for anyone who has them.

**Request limits.** Images must be single-frame JPEG, PNG or WebP data URLs, at most 5 MiB decoded, 8192 pixels per side and 25 megapixels. `recommend` and `live` accept up to 4 MiB and 100 items.

## Data handling and privacy

Use non-sensitive photos until access, provider retention and consent have been reviewed.

| Data | Where it goes |
| --- | --- |
| Signed-out closet and outfits, including item photos | Browser `localStorage`. |
| Live captures and body scan captures | Browser `localStorage`, even when signed in. Signing out does not clear them. |
| Signed-in closet and outfits, including item photos | Firestore. On first sign-in with no saved closet, the browser's local closet is uploaded to that account. |
| Garment source images | Firebase Storage. The download URL, which works without sign-in, is passed to Tripo. |
| Full inventory, including item photos | Posted by the dashboard to this app's `/api/recommend`. |
| Item names, categories, colors, scores, wear counts and tags, plus occasion and weather | Gemini, for an admitted recommendation. |
| Outfit or item photo, occasion and weather | Gemini, for style check and classification. |
| Camera frames and microphone audio | Sent by the browser directly to Gemini during a Live session. |
| Body image, optional mask | Fal. |
| Face crop | This app's server, which bakes it into the model. It is not sent to Fal. |
| Model asset URLs | Query strings to the asset proxy, so they can appear in access logs. |
| Page analytics | The app includes Vercel Analytics, which reports when hosted on Vercel. |

Keep Gemini, Tripo and Fal keys server-side. Firebase web settings are public identifiers, and security rules govern access.

## Known gaps (pending integrated verification)

These describe the current tree. Frontend, provider-adapter and asset-proxy work was still in progress when this was written, so recheck each item after integration.

- **The UI sends no ID token.** Signed-in users get local recommendations, and style check, Live tokens, 3D creation, polling and face baking return 401.
- **Saved garment model links can be overwritten.** Opening the closet polls the selected item's Tripo task automatically. On any error the UI saves the item as failed without its model, thumbnail and preview URLs. That happens today for every saved task (401). Owned tasks can recover on a later successful poll, but old tasks return 404 and cannot. Do not open a closet with saved 3D models that you need to keep.
- **The scan page uploads to the old flat path**, which the new rules deny and the server rejects.
- **Item photos are not resized** and are posted with recommendation requests, so a closet with large or several photos can exceed the request limits. The dashboard then shows local recommendations.
- **The scan page does not call `/api/scan`**, so photo classification has no UI.
- **The asset proxy is not hardened.** It needs no sign-in and will fetch most `http(s)` URLs, including some internal addresses. The face-bake download follows redirects without a size limit. Do not expose this app publicly.
- **Provider timeouts, retries and error handling** are being revised.

## Architecture

| Path | Responsibility |
| --- | --- |
| `app/(app)/` | Dashboard, closet, outfits, scan, settings, Live Vision, style check, and body scan pages. |
| `app/api/` | Route handlers for AI requests, Live session tokens, 3D tasks, model assets, and face baking. |
| `components/` | Feature UI, model viewer, shared components, and the closet provider for state and persistence. |
| `lib/wardrobe-intelligence.ts` | Deterministic outfit scoring, wardrobe gaps, and style scoring. |
| `lib/client/`, `lib/firebase/` | Browser Live and face-processing helpers and Firebase client setup. |
| `lib/server/security/` | Identity, request validation, task ownership, and quotas. |
| `lib/server/`, `lib/shared/` | Gemini and 3D provider adapters, GLB face baking with Sharp, and shared face-warp geometry. |
| `firestore.rules`, `storage.rules` | Per-user client access rules. |
| `tests/`, `.github/workflows/` | Credential-free tests and CI. |

## Checks

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:rules     # needs Java 25
pnpm test:browser   # needs Chromium
```

None of these needs credentials or calls a paid provider. Unit tests stub providers, rule tests use the local `demo-gem-live` emulators, and the browser configuration blanks the integration keys. CI also starts the production build and checks that protected routes refuse anonymous requests. `pnpm test:browser` fails until the specs in `tests/browser/` are merged. ESLint reports warnings but no errors.

Exact commands, recorded results and what has not been verified are in [docs/phase-1-verification.md](docs/phase-1-verification.md).

## Experimental status

- The app uses a placeholder weather snapshot. Personal style preferences are not persisted.
- Live Vision depends on browser media support and the configured preview model. Camera and microphone need permission and a secure context, such as localhost or HTTPS.
- Fal reconstruction and face placement vary with pose, lighting, asset geometry and browser support. Provider asset URLs can expire.

Later work includes live weather, persisted style preferences, additional 3D providers, avatar redesign, a Gemini Live model migration, UI changes and production deployment.
