import { APP_ORIGIN, EMULATOR_ORIGIN } from "./environment"

const ROUTES = ["/scan", "/closet", "/settings", "/body-scan", "/live-vision", "/style-check"]

export default async function globalSetup() {
  if (process.env.FIRESTORE_EMULATOR_HOST !== new URL(EMULATOR_ORIGIN).host) {
    throw new Error("The account suite needs its Firestore emulator. Run it with `pnpm test:accounts`.")
  }

  // next dev compiles on first use. Do that here, not inside a test's timeout.
  for (const route of ROUTES) {
    const response = await fetch(APP_ORIGIN + route)
    if (!response.ok) throw new Error(`${route} answered ${response.status} during warm-up`)
  }
}
