import { test as base, expect, type BrowserContext, type Page, type Request, type Route } from "@playwright/test"
import { CLOSET, emailOf } from "./data"
import { API_KEY, APP_ORIGIN, EMULATOR_ORIGIN, PROJECT_ID } from "./environment"

export { expect }

const LIVE_FIRESTORE = "https://firestore.googleapis.com"
const AUTH_LOOKUP = "https://identitytoolkit.googleapis.com/v1/accounts:lookup"
const BLANK_PAGE = `${APP_ORIGIN}/__account-suite-blank`
// Requests that carry no app data. They are still blocked, but do not fail a test.
const HARMLESS_REQUESTS = [
  // Vercel Analytics' debug script, loaded in development.
  "https://va.vercel-scripts.com/",
  // The Firestore SDK's connectivity probe after a channel fails.
  "https://www.google.com/images/cleardot.gif",
]
// Every app route that can start or read billable provider work.
const PROVIDER_ROUTE = /^\/api\/(scan|style-check|gemini|wardrobe\/model|body-scan\/model)(\/|$)/

// ---------------------------------------------------------------------------
// Synthetic Firebase Auth state
// ---------------------------------------------------------------------------

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")

/** An unsigned token. The Firestore emulator accepts it; no real service would. */
function idToken(uid: string) {
  const now = Math.floor(Date.now() / 1000)
  const claims = {
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    aud: PROJECT_ID,
    sub: uid,
    user_id: uid,
    iat: now - 100,
    auth_time: now - 100,
    exp: now + 3600,
    email: emailOf(uid),
    firebase: { sign_in_provider: "password", identities: { email: [emailOf(uid)] } },
  }
  return `${encode({ alg: "none", typ: "JWT" })}.${encode(claims)}.`
}

// Matches an Authorization header, and the same header inside a Firestore channel's
// form-encoded opening request. Token characters need no escaping there.
const TOKEN = /(Bearer(?: |%20))[\w-]+\.([\w-]+)\./

function tokenOwner(text: string | null | undefined): string | null {
  const payload = TOKEN.exec(text ?? "")?.[2]
  return payload ? JSON.parse(Buffer.from(payload, "base64url").toString()).sub : null
}

/** The user record the Auth SDK persists, in the shape of its UserImpl.toJSON(). */
function persistedUser(uid: string) {
  const now = Date.now()
  return {
    uid,
    email: emailOf(uid),
    displayName: uid,
    emailVerified: true,
    isAnonymous: false,
    providerData: [],
    stsTokenManager: {
      accessToken: idToken(uid),
      refreshToken: "synthetic-refresh",
      expirationTime: now + 3_600_000,
    },
    createdAt: String(now - 86_400_000),
    lastLoginAt: String(now),
    apiKey: API_KEY,
    appName: "[DEFAULT]",
  }
}

/**
 * Changes the signed-in account by editing persisted Auth state. The SDK polls
 * it, so a mounted app sees the change as it would one made in another tab.
 */
async function writeAuthState(page: Page, uid: string | null) {
  await page.evaluate(
    async ({ key, user }) => {
      if (user) localStorage.setItem(key, JSON.stringify(user))
      else localStorage.removeItem(key)

      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open("firebaseLocalStorageDb", 1)
        open.onupgradeneeded = () => open.result.createObjectStore("firebaseLocalStorage", { keyPath: "fbase_key" })
        open.onsuccess = () => resolve(open.result)
        open.onerror = () => reject(open.error)
      })
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction("firebaseLocalStorage", "readwrite")
          if (user) tx.objectStore("firebaseLocalStorage").put({ fbase_key: key, value: user })
          else tx.objectStore("firebaseLocalStorage").delete(key)
          tx.oncomplete = () => resolve()
          tx.onerror = () => reject(tx.error)
        })
      } finally {
        db.close()
      }
    },
    { key: `firebase:authUser:${API_KEY}:[DEFAULT]`, user: uid ? persistedUser(uid) : null }
  )
}

// ---------------------------------------------------------------------------
// Network: Firestore goes to the emulator, everything else external is refused
// ---------------------------------------------------------------------------

/**
 * The app has no emulator setting, and Playwright cannot change a request from
 * https to http, so Firestore URLs are rewritten where the browser sends them.
 */
function redirectFirestore({ from, to }: { from: string; to: string }) {
  const redirect = <T extends string | URL>(input: T): T | string => {
    const url = String(input)
    return url.startsWith(`${from}/`) ? to + url.slice(from.length) : input
  }

  const nativeFetch = window.fetch
  window.fetch = async (input, init) => {
    if (!(input instanceof Request)) return nativeFetch(redirect(input), init)
    const url = redirect(input.url)
    if (url === input.url) return nativeFetch(input, init)
    return nativeFetch(url, {
      method: input.method,
      headers: input.headers,
      signal: input.signal,
      body: input.body ? await input.clone().arrayBuffer() : undefined,
      ...init,
    })
  }

  const nativeOpen = XMLHttpRequest.prototype.open
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    return Reflect.apply(nativeOpen, this, [method, redirect(url), ...rest])
  } as typeof nativeOpen

  // Firestore closes its channels with a beacon.
  const nativeBeacon = navigator.sendBeacon
  navigator.sendBeacon = function (url, data) {
    return nativeBeacon.call(this, redirect(url), data)
  }
}

export class Network {
  /** Closet documents the browser tried to write, by account. */
  readonly closetWrites: string[] = []
  /** Import commits refused by {@link denyCommits}. */
  readonly deniedCommits: string[] = []
  /** Reasons to fail the test even if its assertions pass. */
  readonly violations: string[] = []

  private readonly deniedReads = new Set<string>()
  private readonly deniedCommitUids = new Set<string>()
  private readonly deniedChannels = new Map<string, string>()

  /**
   * Makes the account's closet reads fail with a real PERMISSION_DENIED.
   *
   * firestore.rules always lets an owner read their closet, so an owner's read
   * cannot be denied without a forked rules file. Instead the unchanged rules see
   * the request under another account's token and refuse it themselves.
   */
  denyReads(uid: string) {
    this.deniedReads.add(uid)
  }

  allowReads(uid: string) {
    this.deniedReads.delete(uid)
  }

  /** Refuses the account's transaction commits, in the same way as {@link denyReads}. */
  denyCommits(uid: string) {
    this.deniedCommitUids.add(uid)
  }

  allowCommits(uid: string) {
    this.deniedCommitUids.delete(uid)
  }

  async install(context: BrowserContext) {
    await context.addInitScript(redirectFirestore, { from: LIVE_FIRESTORE, to: EMULATOR_ORIGIN })
    await context.route("**/*", (route) => this.handle(route))
    await context.routeWebSocket(
      (url) => url.host !== new URL(APP_ORIGIN).host,
      (socket) => {
        this.violations.push(`WebSocket to ${new URL(socket.url()).host}`)
        void socket.close()
      }
    )
  }

  private async handle(route: Route) {
    const request = route.request()
    const url = new URL(request.url())

    if (url.origin === EMULATOR_ORIGIN) return this.handleFirestore(route, url)

    if (request.url().startsWith(AUTH_LOOKUP)) {
      const uid = tokenOwner(`Bearer ${request.postDataJSON().idToken}`)
      if (!uid) return route.abort("blockedbyclient")
      return route.fulfill({
        json: { users: [{ localId: uid, displayName: uid, email: emailOf(uid), emailVerified: true, providerUserInfo: [] }] },
      })
    }

    if (url.origin !== APP_ORIGIN) {
      if (!HARMLESS_REQUESTS.some((prefix) => url.href.startsWith(prefix))) this.violations.push(`${request.method()} ${url.origin}${url.pathname}`)
      return route.abort("blockedbyclient")
    }

    if (request.url() === BLANK_PAGE) {
      return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Blank</title>" })
    }

    // Tests answer the provider routes they expect with page.route, which runs first.
    if (PROVIDER_ROUTE.test(url.pathname)) this.violations.push(`Unexpected ${request.method()} ${url.pathname}`)
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_vercel/")) {
      return route.fulfill({ status: 404, json: { error: "Not available in the account suite" } })
    }
    return route.continue()
  }

  private async handleFirestore(route: Route, url: URL) {
    const request = route.request()
    const isCommit = url.pathname.endsWith(":commit")

    if (isCommit || url.pathname.endsWith("/Write/channel")) {
      const body = decodeURIComponent(request.postData() ?? "")
      for (const [, uid] of body.matchAll(/documents\/users\/([^/"]+)\/private\/closetState/g)) this.closetWrites.push(uid)
    }

    if (isCommit) {
      const authorization = request.headers().authorization
      const uid = tokenOwner(authorization)
      if (uid && this.deniedCommitUids.has(uid)) {
        this.deniedCommits.push(uid)
        return route.continue({ headers: { ...request.headers(), authorization: asIntruder(authorization) } })
      }
    }

    if (url.pathname.endsWith("/Listen/channel")) {
      const uid = listenHandshakeOwner(request)
      if (uid && this.deniedReads.has(uid)) {
        const response = await route.fetch({ postData: asIntruder(request.postData() ?? "") })
        const channel = /"c",("[^"]+")/.exec(await response.text())?.[1]
        if (!channel) this.violations.push("Could not read the channel ID from a Listen handshake")
        else this.deniedChannels.set(JSON.parse(channel), uid)
        return route.fulfill({ response })
      }

      // A channel keeps the token it was opened with. Once reads are allowed again,
      // expire it as a server would, so the SDK reconnects as the real account.
      const owner = this.deniedChannels.get(url.searchParams.get("SID") ?? "")
      if (owner && !this.deniedReads.has(owner)) return route.fulfill({ status: 400, body: "Unknown SID" })
    }

    return route.continue()
  }
}

const asIntruder = (text: string) => text.replace(TOKEN, (_match, scheme: string) => scheme + idToken("suite-intruder"))

/** The account opening a Firestore read channel, or null for any other request. */
export function listenHandshakeOwner(request: Request): string | null {
  const url = new URL(request.url())
  if (url.origin !== EMULATOR_ORIGIN || !url.pathname.endsWith("/Listen/channel")) return null
  return tokenOwner(request.postData())
}

// ---------------------------------------------------------------------------
// The app as a user sees it
// ---------------------------------------------------------------------------

export class ClosetApp {
  constructor(readonly page: Page) {}

  /**
   * Loads the app with the given account and storage already in place. Storage is
   * written from a blank page on the app's origin, where no app code can react.
   */
  async open(path: string, { uid = null, storage = {} }: { uid?: string | null; storage?: Record<string, unknown> } = {}) {
    await this.page.goto(BLANK_PAGE)
    await writeAuthState(this.page, uid)
    await this.store(storage)
    await this.page.goto(path)
    if (uid) await this.expectSignedIn()
    else await this.expectSignedOut()
  }

  /**
   * Changes account while the app stays mounted. Between two accounts the header
   * looks the same, so callers also wait for content only the new account has.
   */
  async switchTo(uid: string | null) {
    await writeAuthState(this.page, uid)
    if (uid) await this.expectSignedIn()
    else await this.expectSignedOut()
  }

  async expectSignedIn() {
    await expect(this.page.getByRole("button", { name: "Profile menu" })).toBeVisible()
  }

  async expectSignedOut() {
    await expect(this.page.locator("header").getByRole("button", { name: "Log in" })).toBeEnabled()
  }

  /** Client-side navigation, so the mounted provider and its state survive. */
  async navigate(path: string) {
    await this.page.locator(`[data-sidebar="sidebar"] a[href="${path}"]`).first().click()
    await expect(this.page).toHaveURL(path)
  }

  /** Runs the steps and fails if the page was reloaded meanwhile. */
  async withoutReload(steps: () => Promise<void>) {
    const marker = crypto.randomUUID()
    await this.page.evaluate((value) => { document.documentElement.dataset.mounted = value }, marker)
    await steps()
    expect(await this.page.evaluate(() => document.documentElement.dataset.mounted), "the page was reloaded").toBe(marker)
  }

  async sees(text: string) {
    await expect(this.page.getByText(text, { exact: true }).first()).toBeVisible()
  }

  async doesNotSee(text: string) {
    await expect(this.page.getByText(text, { exact: true })).toHaveCount(0)
  }

  async store(values: Record<string, unknown>) {
    await this.page.evaluate((data) => {
      for (const [key, value] of Object.entries(data)) localStorage.setItem(key, JSON.stringify(value))
    }, values)
  }

  /** Parsed localStorage value. Untyped on purpose: these are the app's own formats. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  stored(key: string): Promise<any> {
    return this.page.evaluate((name) => JSON.parse(localStorage.getItem(name) ?? "null"), key)
  }

  /** Raw values, for asserting that nothing touched them. */
  snapshot(keys: string[]): Promise<Record<string, string | null>> {
    return this.page.evaluate((names) => Object.fromEntries(names.map((name) => [name, localStorage.getItem(name)])), keys)
  }

  async localGarments(): Promise<string[]> {
    const state = await this.stored(CLOSET)
    return (state?.items ?? []).map((item: { name: string }) => item.name)
  }

  async chooseFile(file: { name: string; mimeType: string; buffer: Buffer }) {
    await this.page.locator('input[type="file"]').first().setInputFiles(file)
  }

  /** Fills in the Scan & Add form and presses Save, without checking the outcome. */
  async submitGarment(name: string, file: { name: string; mimeType: string; buffer: Buffer }, { generate3d = false } = {}) {
    await this.chooseFile(file)
    await this.page.getByLabel("Item name").fill(name)
    await this.page.locator("#item-category").click()
    await this.page.locator('[data-slot="command-item"]', { hasText: "Tops" }).first().click()
    const toggle = this.page.getByRole("switch", { name: "Generate 3D model" })
    // Signed out, the switch is off and disabled.
    if (await toggle.isEnabled()) await toggle.setChecked(generate3d)
    await expect(toggle).toBeChecked({ checked: generate3d })
    await this.page.getByRole("button", { name: "Save to Closet" }).click()
  }

  /** Makes every write to one storage key fail as if the browser were full. */
  async exhaustQuotaFor(key: string) {
    await this.page.evaluate((blocked) => {
      const native = Storage.prototype.setItem
      Storage.prototype.setItem = function (name, value) {
        if (name === blocked) throw new DOMException("Synthetic quota error", "QuotaExceededError")
        return native.call(this, name, value)
      }
    }, key)
  }

  /** Lets React handle whatever has just been delivered, before asserting an absence. */
  async settle() {
    await this.page.evaluate(async () => {
      for (let frame = 0; frame < 3; frame += 1) {
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))
      }
    })
  }
}

/**
 * Holds matching requests until release() is called, then answers them. release()
 * resolves once every held request was answered or found to be cancelled.
 */
export async function hold(
  page: Page,
  matches: (url: URL, request: Request) => boolean,
  answer: (route: Route) => Promise<void>
) {
  let arrived!: () => void
  let open!: () => void
  const started = new Promise<void>((resolve) => { arrived = resolve })
  const gate = new Promise<void>((resolve) => { open = resolve })
  const answers: Promise<void>[] = []

  await page.route("**/*", async (route) => {
    const request = route.request()
    if (!matches(new URL(request.url()), request)) return route.fallback()
    // Answering a request the app has cancelled rejects, which is a valid outcome here.
    const answered = gate.then(() => answer(route)).catch(() => {})
    answers.push(answered)
    arrived()
    await answered
  })

  return {
    started,
    release: async () => {
      open()
      await Promise.all(answers)
    },
  }
}

export const test = base.extend<{ network: Network; app: ClosetApp }>({
  // Automatic, so that no test can opt out of the guard by not naming it.
  network: [
    async ({ context }, provide) => {
      const network = new Network()
      const pageErrors: string[] = []
      context.on("weberror", (error) => pageErrors.push(error.error().stack ?? error.error().message))
      await network.install(context)
      await provide(network)
      expect.soft(pageErrors, "uncaught page errors").toEqual([])
      expect.soft(network.violations, "requests to live or billable services").toEqual([])
    },
    { auto: true },
  ],
  app: async ({ page }, provide) => {
    await provide(new ClosetApp(page))
  },
})
