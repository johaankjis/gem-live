# Phase 1 hardening plan

The integration branch is `gem-live/phase-1-hardening`. Its base is the independently reviewed Phase 0 commit `5cc6e856ad8dd7a336e06c48a88c3a355057fd17`. Phase 1 hardens the existing prototype and verifies its local and optional integrated workflows. Deployment and product expansion remain deferred.

## Shared contracts

- Browser clients attach a Firebase ID token as `Authorization: Bearer <token>` to same-origin provider API calls when signed in. The backend verifies tokens with Firebase Admin, configured via Application Default Credentials and `FIREBASE_ADMIN_PROJECT_ID`. Disabled or unconfigured privileged features degrade without outbound calls. Never accept client-supplied identity or include tokens in URL parameters.
- Recommendations and the legacy live text route retain their local fallback for signed-out users. Gemini scan, style check, Live tokens, Tripo and Fal tasks, and face baking require verified identity whenever they can initiate privileged work. Missing or invalid identity uses 401, unavailable configuration 503, invalid input 400, denied or missing task 404, quota exceeded 429, and upstream failure a sanitized response. The UI presents the corresponding local-mode or sign-in state.
- Firebase Firestore client access covers only `users/{uid}/private/closetState` for the signed-in owner. Provider task ownership and per-user quota records are server-managed and inaccessible to browser clients. The backend uses atomic quota accounting and verifies task ownership before polling or baking. Existing task IDs without an ownership record require regeneration. Provider credentials are used only after authorization and validation.
- New source uploads use `wardrobe-source-images/{uid}/{itemId}.jpg`. Storage rules restrict reads and writes to that owner and bound uploaded image type and size. The old flat directory has no verified ownership. Existing document data stays intact. An approved migration can address legacy images separately if needed.
- Face baking accepts `taskId` and the face image fields, resolves the model from the authenticated owner's provider result, and applies the shared outbound asset policy before fetching it. UI callers pass ownership context through the authenticated request. A model previously generated in local storage can still display where it satisfies the asset policy.
- External asset retrieval uses an explicit approved HTTPS host policy, redirect and response constraints, private caching semantics, and bounded work. The specialist owns the shared asset helper and the asset proxy. The backend and specialist coordinate the face-bake dependency before final verification.
- All tests use non-sensitive fixtures, local emulators, or mocked providers. Running the local app carries no authorization for external paid provider calls. Browser runtime checks and external live verification are recorded independently.

## Worker ownership and order

| Wave | Worker | Owned files and result |
| --- | --- | --- |
| 1 | Codex backend | API route handlers except the asset proxy, new `lib/server/security/` helpers, and `tests/backend/`. Owns authentication, ownership, quotas, request validation, and backend route regression tests. |
| 1 | Claude Firebase | `firebase.json`, Firebase rules, `tests/firebase/`, and `docs/firebase-security.md`. Owns emulator rules and data isolation. |
| 1 | Antigravity frontend | `app/(app)/`, app feature components, Firebase client and client helpers. The closet detail drawer, stage panel, and native model viewer are reserved for Ember. |
| 1 | Claude provider reliability | `lib/server/gemini.ts`, `lib/server/model-providers/` and `tests/provider-parsing.test.ts` or `tests/providers/`. Reports operational limits and procedures in `docs/provider-verification.md`. |
| 2 | OpenCode Ember | Asset proxy, dedicated server asset helper, model-viewer and closet stage/drawer files, and `tests/assets/`. Coordinates caller authentication and the face-bake downloader seam after the backend contract is available. |
| 2 | OpenCode Qwen | `tests/browser/` specs and fixtures only, after the Playwright configuration and stable frontend/backend interfaces are committed. |
| 3 | Subscription documentation and CI | README, `.env.example`, security and acceptance notes and `.github/workflows/`, coordinated with rules and provider documentation. |
| 4 | OpenCode GLM | Read-only review in a fresh T3 worktree at the integrated SHA. Review findings must cite evidence, severity, and affected files. |

The manager owns shared package and lockfile changes, contract decisions, branch integration, and final acceptance. Each editing worker verifies its T3 checkout before changes and returns branch, worktree, base and final SHA, owned files, tests and outcomes, defects, and limitations. Record actual provider/model, duration, remediation rounds, acceptance decision, and billed usage where T3 exposes it. Preserve all worker branches and worktrees.

Subscription workers carry the bulk of implementation. Use paid OpenRouter only for the three scoped assignments after an explicit budget, with no free or automatic variants. No unapproved external provider calls, publishing, pushes, upstream merges, or deployment.

## Acceptance

Run the frozen installation, typecheck, lint, unit tests and production build. Run Firebase emulator rule tests, browser regression tests, and credential-free production startup checks. Verify signed-out local persistence, protected endpoint failures, ownership isolation, quotas, and bounded asset handling. Track interactive or credential-dependent checks separately. Take a final exact-SHA independent review, resolve blockers with the original workers when practical, and verify again if integration changes before handoff.
