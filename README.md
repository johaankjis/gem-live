# Gem Live · Closet Copilot

Closet Copilot is an experimental AI wardrobe and personal styling app. It tracks clothing and outfits, recommends combinations from the closet, and supports photo-based clothing recognition and style checks. Optional integrations add a live camera and voice stylist, garment and body reconstruction, and face-textured GLB previews.

## Local development

Use **Node.js 24.x** and **pnpm 10.32.1**. The package manifest pins pnpm. With Corepack installed, run `corepack enable` or prefix each pnpm command with `corepack`.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). You can start with no environment file. The dashboard, closet, outfits, scan form, and settings are available in local mode. Inventory, saved outfits, and captured frames can be stored in browser storage. Outfit recommendations can use the local scoring engine when Gemini is unavailable. The inventory starts empty, and the local engine needs at least a top, bottom, and shoes to generate an outfit. Photo recognition, AI style checks, Live sessions, and provider-based 3D generation require their respective integrations.

For a production-mode local run, use `pnpm build` followed by `pnpm start`.

## Environment and integrations

Copy [`.env.example`](.env.example) to `.env.local` when configuring integrations. Restart the dev server after changing it. Next.js embeds `NEXT_PUBLIC_*` values at build time, so a production build needs to be rebuilt after changes to public configuration.

| Integration | Variables | Behavior |
| --- | --- | --- |
| Gemini REST | `GEMINI_API_KEY`. Optional `GEMINI_API_BASE_URL` and `GEMINI_MODEL`. | Server routes use Gemini for item classification, outfit recommendations, and photo style checks. |
| Gemini Live | `GEMINI_API_KEY`. Optional `NEXT_PUBLIC_GEMINI_LIVE_MODEL`. | The server mints short-lived session tokens. The browser streams camera frames and microphone audio to Gemini. Camera and microphone require browser permission and a secure context such as localhost or HTTPS. |
| Firebase | `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`. Optional `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID`. | Enables Google sign-in, Firestore closet state, and Storage uploads. With any required value missing, the app uses browser storage. |
| Tripo | `TRIPO_API_KEY`. Optional `GARMENT_3D_PROVIDER` and `TRIPO_API_BASE_URL`. | Garment reconstruction runs through the Tripo task API. The scan UI requires a signed-in Firebase user and Storage to upload the source image for Tripo. |
| Fal | `FAL_API_KEY` (or `FAL_KEY`). Optional `HUMAN_3D_PROVIDER`, `FAL_QUEUE_BASE_URL`, and `FAL_HUMAN_MODEL_ID`. | Human reconstruction runs through the Fal queue. The app can use image URLs or data URIs and generate a face-textured GLB from the result. |

Firebase setup requires a Firebase web app with Google sign-in enabled and the development host authorized, plus Firestore and Storage. Firestore saves a signed-in user's wardrobe and outfits at `users/{uid}/private/closetState`. Storage receives source images under `wardrobe-source-images/`. Configure access rules around verified identity and ownership before using real data. Design the Storage rules with the existing upload path in mind, which has no user ID segment. The initial Firestore document can be seeded from the current browser's local closet. Live captures remain in browser storage.

## Architecture

| Path | Responsibility |
| --- | --- |
| `app/(app)/` | Dashboard, closet, outfits, scan, settings, Live Vision, style check, and body scan routes. |
| `app/api/` | Next.js route handlers for AI requests, Live session tokens, 3D tasks, model assets, and face baking. |
| `components/` | Feature UI, model viewer, shared components, and the closet provider for state and persistence. |
| `lib/wardrobe-intelligence.ts` | Deterministic outfit scoring, wardrobe gaps, and style scoring. |
| `lib/client/`, `lib/firebase/` | Browser Live and face-processing helpers and Firebase client setup. |
| `lib/server/`, `lib/shared/` | Gemini and 3D provider adapters, server-side GLB face baking with Sharp, and shared face-warp geometry. |
| `tests/`, `.github/workflows/` | Credential-free regression tests and the build verification workflow. |

## Checks

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

Typecheck generates Next.js route types before running TypeScript. Tests use Node's test runner with `tsx` and stub provider requests. CI runs the same checks on Linux without app credentials. ESLint currently reports warnings for HTML images, effect dependencies, and unused declarations. The frozen lockfile retains the prototype's Next.js and React versions. ESLint 9 matches the peer ranges of the installed Next.js lint plugins and should move forward with that lint stack.

## Experimental status and data handling

- The app uses a placeholder weather snapshot. Personal style preferences are not persisted.
- Live Vision depends on browser media support and availability of the configured preview model. Fal reconstruction and face placement vary with pose, lighting, asset geometry, and browser support. Provider-generated asset URLs can expire.
- Photo, camera, and audio input can leave the device when provider-backed features run. Tripo receives garment source images, Fal receives body images or image URLs, and the face-bake endpoint receives the face crop. Use non-sensitive fixtures until storage access, provider retention, and consent are reviewed. Browser storage and Firebase download URLs can also retain or expose personal imagery.
- Keep Gemini, Tripo, and Fal keys server-side. Firebase web settings are public identifiers, and Firebase security rules govern access. The prototype's server routes do not consistently verify caller identity or enforce quotas. Review access controls, request limits, and outbound URL restrictions for model asset fetching before exposing the app publicly.

Later work includes live weather, persisted style preferences, authentication changes, additional 3D providers, avatar redesign, a Gemini Live model migration, UI changes, and production deployment.
