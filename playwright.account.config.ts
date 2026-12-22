import { defineConfig, devices } from "@playwright/test"
import { API_KEY, APP_ORIGIN, PROJECT_ID } from "./tests/account/environment"

// Account isolation suite. Run it with `pnpm test:accounts`, which starts the
// Firestore emulator from firebase.accounts.json first. Every Firebase value is
// synthetic and every integration key is blanked, even if .env.local sets one.
export default defineConfig({
  testDir: "./tests/account",
  globalSetup: "./tests/account/global-setup.ts",
  outputDir: "./test-results/account",
  forbidOnly: Boolean(process.env.CI),
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: APP_ORIGIN,
    serviceWorkers: "block",
    trace: "retain-on-failure",
    launchOptions: {
      // Second barrier behind the request guard in fixtures.ts: no external name resolves.
      args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--disable-background-networking"],
    },
  },
  webServer: {
    command: `node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${new URL(APP_ORIGIN).port}`,
    url: `${APP_ORIGIN}/scan`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NEXT_TELEMETRY_DISABLED: "1",
      NEXT_PUBLIC_FIREBASE_API_KEY: API_KEY,
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: `${PROJECT_ID}.firebaseapp.com`,
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: PROJECT_ID,
      NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: `${PROJECT_ID}.appspot.com`,
      NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "1",
      NEXT_PUBLIC_FIREBASE_APP_ID: "1:1:web:1",
      NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID: "",
      FIREBASE_ADMIN_PROJECT_ID: "",
      GEMINI_API_KEY: "",
      TRIPO_API_KEY: "",
      FAL_API_KEY: "",
      FAL_KEY: "",
    },
  },
})
