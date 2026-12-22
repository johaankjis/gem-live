import {
  BODY_PHOTOS,
  CLOSET,
  LIVE,
  LIVE_BODY_TASK,
  MEDIA_KEYS,
  cloudCloset,
  liveCaptures,
  mediaSet,
  newAccount,
  photoFile,
  scoped,
  scopedMediaSet,
  seedCloudCloset,
  task,
  wardrobe,
} from "./data"
import { ClosetApp, expect, test } from "./fixtures"

// The contract for data saved without an account: a wardrobe has one owner after
// it is imported, and captured media changes hands only when the user says so.

test.describe("importing the signed-out wardrobe", () => {
  const signedOutWardrobe = { [CLOSET]: wardrobe("Signed-out garment") }

  async function importInto(app: ClosetApp, uid: string) {
    await app.open("/closet", { storage: signedOutWardrobe })
    await app.sees("Signed-out garment")
    await app.switchTo(uid)
    await expect.poll(() => cloudCloset(uid)).toEqual(["Signed-out garment"])
    await app.sees("Signed-out garment")
    await expect.poll(() => app.localGarments(), "local wardrobe after the import").toEqual([])
  }

  test("moves it to the first account, and a second new account gets only later items", async ({ app }) => {
    const [first, second] = [newAccount("first"), newAccount("second")]
    await importInto(app, first)

    await app.switchTo(null)
    await app.sees("0 items in your wardrobe")
    await app.doesNotSee("Signed-out garment")

    await app.navigate("/scan")
    await app.submitGarment("Later garment", photoFile())
    await app.sees("Added to closet")
    await expect.poll(() => app.localGarments()).toEqual(["Later garment"])
    expect(await cloudCloset(first)).toEqual(["Signed-out garment"])

    await app.navigate("/closet")
    await app.switchTo(second)
    await expect.poll(() => cloudCloset(second)).toEqual(["Later garment"])
    await app.doesNotSee("Signed-out garment")
    expect(await cloudCloset(first)).toEqual(["Signed-out garment"])
  })

  test("keeps it when the import fails, and a retry succeeds", async ({ app, network }) => {
    const uid = newAccount("refused")
    network.denyCommits(uid)
    await app.open("/closet", { storage: signedOutWardrobe })
    await app.switchTo(uid)
    const retry = app.page.getByRole("button", { name: "Retry closet sync" })
    await expect(retry).toBeVisible()
    expect(network.deniedCommits).toContain(uid)
    expect(await cloudCloset(uid)).toBeNull()
    expect(await app.localGarments()).toEqual(["Signed-out garment"])

    network.allowCommits(uid)
    await retry.click()
    await expect.poll(() => cloudCloset(uid)).toEqual(["Signed-out garment"])
    await app.sees("Signed-out garment")
    await expect.poll(() => app.localGarments(), "local wardrobe after the retry").toEqual([])
  })

  test("neither duplicates nor overwrites when the account signs in again", async ({ app, network }) => {
    const uid = newAccount("returning")
    await importInto(app, uid)
    const writes = network.closetWrites.length

    await app.switchTo(null)
    await app.sees("0 items in your wardrobe")
    await app.navigate("/scan")
    await app.submitGarment("Later garment", photoFile())
    await expect.poll(() => app.localGarments()).toEqual(["Later garment"])

    await app.navigate("/closet")
    await app.switchTo(uid)
    await app.sees("1 items in your wardrobe")
    await app.sees("Signed-out garment")
    await app.settle()
    expect(await cloudCloset(uid)).toEqual(["Signed-out garment"])
    expect(await app.localGarments()).toEqual(["Later garment"])
    expect(network.closetWrites).toHaveLength(writes)
  })

  test("shows the imported wardrobe in both of two open tabs, and an edit keeps it", async ({ app, context }) => {
    const uid = newAccount("two-tabs")
    await app.open("/closet", { storage: signedOutWardrobe })
    const other = new ClosetApp(await context.newPage())
    await other.page.goto("/closet")
    await other.sees("Signed-out garment")

    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    await context.route((url) => url.pathname.endsWith(":commit"), async (route) => {
      await gate
      await route.fallback()
    })
    await app.switchTo(uid)
    await other.expectSignedIn()
    // One tab holds the import lock at its commit. The other has read a missing
    // closet and queues for the lock, so it continues with an outdated read.
    await expect.poll(() => app.page.evaluate(async () => {
      const waiting = (await navigator.locks.query()).pending ?? []
      return waiting.filter((lock) => lock.name === "closet-copilot-import").length
    })).toBe(1)
    release()

    await expect.poll(() => cloudCloset(uid)).toEqual(["Signed-out garment"])
    for (const tab of [app, other]) {
      await tab.sees("1 items in your wardrobe")
      await tab.sees("Signed-out garment")
    }
    await other.navigate("/scan")
    await other.submitGarment("Later garment", photoFile())
    await expect.poll(() => cloudCloset(uid)).toEqual(["Later garment", "Signed-out garment"])
  })

  /** Stops the app when the import is committed but its confirmation has not arrived. */
  async function interruptImport(app: ClosetApp, uid: string) {
    const isCommit = (url: URL) => url.pathname.endsWith(":commit")
    let committed!: () => void
    const commit = new Promise<void>((resolve) => { committed = resolve })
    await app.page.route(isCommit, async (route) => {
      await route.fetch()
      committed()
      // Never answered. Leaving the page cancels the request.
    })
    await app.open("/closet", { storage: signedOutWardrobe })
    await app.switchTo(uid)
    await commit
    expect(await cloudCloset(uid)).toEqual(["Signed-out garment"])
    expect(await app.localGarments()).toEqual(["Signed-out garment"])
    // Leave first. Removing the route would send the held request a second time.
    await app.page.goto("about:blank")
    await app.page.unroute(isCommit)
  }

  test("is finished when its commit is delivered twice and the second answer is a conflict", async ({ app }) => {
    const [uid, other] = [newAccount("repeated"), newAccount("other")]
    const answers: number[] = []
    await app.page.route((url) => url.pathname.endsWith(":commit"), async (route) => {
      answers.push((await route.fetch()).status())
      const repeated = await route.fetch()
      answers.push(repeated.status())
      await route.fulfill({ response: repeated })
    })
    await app.open("/closet", { storage: signedOutWardrobe })
    await app.switchTo(uid)
    await app.sees("1 items in your wardrobe")
    expect(answers).toEqual([200, 409])
    expect(await cloudCloset(uid)).toEqual(["Signed-out garment"])
    await expect.poll(() => app.localGarments()).toEqual([])

    await app.switchTo(other)
    await app.sees("0 items in your wardrobe")
    expect((await cloudCloset(other)) ?? []).toEqual([])
  })

  test("is finished by the same account after an interruption", async ({ app }) => {
    const uid = newAccount("interrupted")
    await interruptImport(app, uid)

    await app.open("/closet", { uid })
    await app.sees("1 items in your wardrobe")
    await app.sees("Signed-out garment")
    await expect.poll(() => app.localGarments(), "local wardrobe after the import is finished").toEqual([])
    expect(await cloudCloset(uid)).toEqual(["Signed-out garment"])
  })

  test("is retried by the same account after an unconfirmed attempt and a signed-out edit", async ({ app }) => {
    const uid = newAccount("edited")
    const isCommit = (url: URL) => url.pathname.endsWith(":commit")
    let attempted!: () => void
    const attempt = new Promise<void>((resolve) => { attempted = resolve })
    // Never sent and never answered, so the app cannot know the outcome.
    await app.page.route(isCommit, () => attempted())
    await app.open("/closet", { storage: signedOutWardrobe })
    await app.switchTo(uid)
    await attempt

    // Leave first. Removing the route would send the held request.
    await app.page.goto("about:blank")
    await app.page.unroute(isCommit)
    await app.open("/scan")
    await app.submitGarment("Later garment", photoFile())
    await expect.poll(() => app.localGarments()).toEqual(["Later garment", "Signed-out garment"])
    expect(await cloudCloset(uid)).toBeNull()

    await app.navigate("/closet")
    await app.switchTo(uid)
    await expect.poll(() => cloudCloset(uid)).toEqual(["Later garment", "Signed-out garment"])
    await app.sees("2 items in your wardrobe")
    await expect.poll(() => app.localGarments()).toEqual([])
  })

  test("is not given to a different account after an interruption", async ({ app }) => {
    const [owner, other] = [newAccount("interrupted"), newAccount("other")]
    await interruptImport(app, owner)

    await app.open("/closet", { uid: other })
    await app.sees("0 items in your wardrobe")
    await app.doesNotSee("Signed-out garment")
    await expect(app.page.getByRole("button", { name: "Retry closet sync" })).toHaveCount(0)
    expect((await cloudCloset(other)) ?? []).toEqual([])
    expect(await cloudCloset(owner)).toEqual(["Signed-out garment"])
  })
})

test.describe("captured media saved without an account", () => {
  const prompt = (app: ClosetApp) => app.page.getByRole("heading", { name: "Photos saved without an account" })
  const action = (app: ClosetApp, name: string) => app.page.getByRole("button", { name, exact: true })
  const scopedKeys = (uid: string) => MEDIA_KEYS.map((key) => scoped(key, uid))

  /** An account with a visible cloud garment, whose appearance shows that loading is over. */
  async function newOwner() {
    const uid = newAccount("owner")
    await seedCloudCloset(uid, "Cloud garment")
    return uid
  }

  async function expectNothingMoved(app: ClosetApp, uid: string) {
    expect(Object.values(await app.snapshot(scopedKeys(uid)))).toEqual(MEDIA_KEYS.map(() => null))
  }

  test("is offered at sign-in and not moved", async ({ app }) => {
    const uid = await newOwner()
    await app.open("/closet", { storage: mediaSet("signed-out") })
    await app.sees("0 items in your wardrobe")
    await expect(prompt(app)).toHaveCount(0)
    const before = await app.snapshot(MEDIA_KEYS)

    await app.switchTo(uid)
    await expect(prompt(app)).toBeVisible()
    for (const name of ["Add to my account", "Not now", "Delete from this browser"]) {
      await expect(action(app, name)).toBeVisible()
    }
    expect(await app.snapshot(MEDIA_KEYS)).toEqual(before)
    await expectNothingMoved(app, uid)
  })

  test("is offered on a load while already signed in, and Not now leaves it in place", async ({ app }) => {
    const uid = await newOwner()
    await app.open("/closet", { uid, storage: mediaSet("signed-out") })
    await expect(prompt(app)).toBeVisible()
    const before = await app.snapshot(MEDIA_KEYS)

    await action(app, "Not now").click()
    await expect(prompt(app)).toHaveCount(0)
    await app.settle()
    expect(Object.values(before)).not.toContain(null)
    expect(await app.snapshot(MEDIA_KEYS)).toEqual(before)
    await expectNothingMoved(app, uid)
  })

  test("is not offered for an empty capture list", async ({ app }) => {
    const uid = await newOwner()
    // Signed-out use always leaves this behind, even when nothing was captured.
    await app.open("/closet", { uid, storage: { [LIVE]: liveCaptures() } })
    await app.sees("Cloud garment")
    await app.settle()
    await expect(prompt(app)).toHaveCount(0)
  })

  test("Add fills only the account's empty places and shows the media without a reload", async ({ app }) => {
    const uid = await newOwner()
    await app.open("/body-scan", {
      uid,
      storage: { ...mediaSet("signed-out"), [scoped(LIVE_BODY_TASK, uid)]: task("existing-live-task") },
    })
    await expect(prompt(app)).toBeVisible()
    await app.doesNotSee("signed-out-front.png")

    await app.withoutReload(async () => {
      await action(app, "Add to my account").click()
      await app.sees("signed-out-front.png")
      await app.sees("signed-out-body-task")
      await expect(app.page.getByRole("button", { name: "Generate 3D Avatar" })).toBeEnabled()
    })

    for (const key of MEDIA_KEYS.filter((name) => name !== LIVE_BODY_TASK)) {
      expect(await app.stored(key), key).toBeNull()
      expect(await app.stored(scoped(key, uid)), key).not.toBeNull()
    }
    expect((await app.stored(LIVE_BODY_TASK)).taskId).toBe("signed-out-live-task")
    expect((await app.stored(scoped(LIVE_BODY_TASK, uid))).taskId).toBe("existing-live-task")
  })

  test("Add keeps the source when the browser's storage is full", async ({ app }) => {
    const uid = await newOwner()
    await app.open("/body-scan", { uid, storage: { [BODY_PHOTOS]: mediaSet("signed-out")[BODY_PHOTOS] } })
    await expect(prompt(app)).toBeVisible()
    const before = await app.snapshot([BODY_PHOTOS])
    await app.exhaustQuotaFor(scoped(BODY_PHOTOS, uid))

    await action(app, "Add to my account").click()
    await app.settle()
    expect(await app.snapshot([BODY_PHOTOS])).toEqual(before)
    expect(await app.stored(scoped(BODY_PHOTOS, uid))).toBeNull()
  })

  test("Delete asks first, then removes only the media without an account", async ({ app }) => {
    const [uid, other] = [await newOwner(), newAccount("other")]
    await app.open("/closet", {
      uid,
      storage: {
        ...mediaSet("signed-out"),
        ...scopedMediaSet("own", uid),
        ...scopedMediaSet("other", other),
        [CLOSET]: wardrobe("Signed-out garment"),
      },
    })
    await expect(prompt(app)).toBeVisible()
    const kept = [...scopedKeys(uid), ...scopedKeys(other), CLOSET]
    const before = await app.snapshot([...MEDIA_KEYS, ...kept])
    expect(Object.values(before)).not.toContain(null)

    await action(app, "Delete from this browser").click()
    const confirmation = app.page.getByRole("alertdialog")
    await expect(confirmation).toBeVisible()
    expect(await app.snapshot([...MEDIA_KEYS, ...kept]), "nothing is deleted before confirming").toEqual(before)

    await confirmation.getByRole("button", { name: /^Delete/ }).click()
    for (const key of MEDIA_KEYS) await expect.poll(() => app.stored(key), key).toBeNull()
    await expect(prompt(app)).toHaveCount(0)
    const after = await app.snapshot(kept)
    expect(after).toEqual(Object.fromEntries(kept.map((key) => [key, before[key]])))
  })
})
