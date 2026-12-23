import { defineConfig, devices } from "@playwright/test"

const port = 3210
const baseURL = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: "./tests/browser",
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chromium", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${port}`,
    url: baseURL,
    timeout: 90_000,
    env: {
      NEXT_TELEMETRY_DISABLED: "1",
      NEXT_PUBLIC_FIREBASE_API_KEY: "",
      FIREBASE_ADMIN_PROJECT_ID: "",
      GEMINI_API_KEY: "",
      TRIPO_API_KEY: "",
      FAL_API_KEY: "",
      FAL_KEY: "",
    },
  },
})
