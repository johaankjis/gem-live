import {
  BODY_PHOTOS,
  BODY_TASK,
  LIVE,
  MEDIA_KEYS,
  mediaSet,
  newAccount,
  photo,
  photoFile,
  scoped,
  scopedMediaSet,
  seedCloudCloset,
  task,
} from "./data"
import { expect, hold, test, type ClosetApp } from "./fixtures"

// These tests are about keeping media apart, not about offering to move it, so any
// account's own media is seeded under its own keys. Where signed-out media must
// also exist, the prompt about it is put off; ownership.spec.ts covers the prompt.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(
    page.getByRole("heading", { name: "Photos saved without an account" }),
    () => page.getByRole("button", { name: "Not now", exact: true }).click()
  )
})

/** Two accounts with empty cloud closets, so that neither imports anything. */
async function newPair() {
  const [a, b] = [newAccount("media-a"), newAccount("media-b")]
  await Promise.all([seedCloudCloset(a), seedCloudCloset(b)])
  return { a, b }
}

const bodyScanTab = (app: ClosetApp) => app.page.getByRole("button", { name: "Body Scan", exact: true })
const generateAvatar = (app: ClosetApp) => app.page.getByRole("button", { name: "Generate 3D Avatar" })

test("an account's saved media and task stay intact beside signed-out media, and generation is available", async ({ app }) => {
  const { a } = await newPair()
  await app.open("/body-scan", { storage: scopedMediaSet("a", a) })
  await app.chooseFile(photoFile("signed-out-front.png"))
  await app.sees("signed-out-front.png")
  await expect.poll(async () => (await app.stored(BODY_PHOTOS))?.front?.fileName).toBe("signed-out-front.png")
  await app.store({ [BODY_TASK]: task("signed-out-body-task") })

  await app.switchTo(a)
  await app.sees("a-body-task")
  await app.sees("a-front.png")
  await app.doesNotSee("signed-out-front.png")
  await expect(generateAvatar(app)).toBeEnabled()
  expect((await app.stored(BODY_PHOTOS)).front.fileName).toBe("signed-out-front.png")
  expect((await app.stored(BODY_TASK)).taskId).toBe("signed-out-body-task")
  expect((await app.stored(scoped(BODY_PHOTOS, a))).front.fileName).toBe("a-front.png")
  expect((await app.stored(scoped(BODY_TASK, a))).taskId).toBe("a-body-task")
})

test("live captures, both body-scan panels and tasks stay separate from A to signed out to B", async ({ app }) => {
  const { a, b } = await newPair()
  await app.open("/live-vision", {
    uid: a,
    storage: { ...mediaSet("signed-out"), ...scopedMediaSet("a", a), ...scopedMediaSet("b", b) },
  })

  await app.withoutReload(async () => {
    await bodyScanTab(app).click()
    await app.sees("a-live-task")
    await app.sees("a-live-body.png")

    await app.switchTo(null)
    await bodyScanTab(app).click()
    await app.sees("signed-out-live-task")
    await app.sees("signed-out-live-body.png")
    await app.doesNotSee("a-live-task")
    await app.doesNotSee("a-live-body.png")

    await app.switchTo(b)
    await bodyScanTab(app).click()
    await app.sees("b-live-task")
    await app.sees("b-live-body.png")
    await app.doesNotSee("a-live-task")
    await app.doesNotSee("signed-out-live-task")

    await app.navigate("/body-scan")
    await app.sees("b-body-task")
    await app.sees("b-front.png")
    await app.doesNotSee("a-front.png")
    await app.doesNotSee("signed-out-front.png")

    await app.navigate("/scan")
    await app.sees("Live captures waiting for review")
  })

  for (const [key, id] of [[LIVE, "signed-out"], [scoped(LIVE, a), "a"], [scoped(LIVE, b), "b"]]) {
    expect((await app.stored(key)).liveCaptures.map((capture: { id: string }) => capture.id)).toEqual([`${id}-live`])
  }
})

test("a style-check photo and its pending result are discarded on an account switch", async ({ app }) => {
  const { a, b } = await newPair()
  const check = await hold(app.page, (url) => url.pathname === "/api/style-check", (route) =>
    route.fulfill({
      json: {
        scores: { overall: 81, fit: 82, colorHarmony: 80, occasionMatch: 85, weatherApprop: 79 },
        recommendations: ["synthetic style result"],
      },
    })
  )
  await app.open("/style-check", { uid: a })
  await app.chooseFile(photoFile())
  await check.started
  await expect(app.page.getByAltText("Outfit preview")).toBeVisible()

  await app.switchTo(b)
  await expect(app.page.getByAltText("Outfit preview")).toHaveCount(0)
  await app.doesNotSee("Analyzing your outfit...")
  await check.release()
  await app.settle()
  await app.doesNotSee("synthetic style result")
  await expect(app.page.getByAltText("Outfit preview")).toHaveCount(0)
})

test("a delayed body-scan submission does not update the next account", async ({ app }) => {
  const { a, b } = await newPair()
  const submission = await hold(
    app.page,
    (url, request) => url.pathname === "/api/body-scan/model" && request.method() === "POST",
    (route) => route.fulfill({ json: { provider: "fal", taskId: "late-a-submit", status: "queued" } })
  )
  await app.open("/body-scan", { uid: a, storage: { ...scopedMediaSet("a", a), ...scopedMediaSet("b", b) } })
  await app.sees("a-front.png")
  await generateAvatar(app).click()
  await submission.started

  await app.switchTo(b)
  await app.sees("b-body-task")
  await submission.release()
  await app.settle()
  await app.doesNotSee("late-a-submit")
  expect((await app.stored(scoped(BODY_TASK, b))).taskId).toBe("b-body-task")
  expect((await app.stored(scoped(BODY_TASK, a))).taskId).toBe("a-body-task")
})

test("a stale poll is ignored and a failed refresh keeps the saved model", async ({ app }) => {
  const { a, b } = await newPair()
  const isPoll = (url: URL, taskId: string) =>
    url.pathname === "/api/body-scan/model" && url.searchParams.get("taskId") === taskId
  await app.page.route((url) => isPoll(url, "saved-model-b"), (route) =>
    route.fulfill({ status: 404, json: { error: "synthetic missing task" } })
  )
  const poll = await hold(app.page, (url) => isPoll(url, "poll-a"), (route) =>
    route.fulfill({ json: { provider: "fal", taskId: "poll-a", status: "ready", modelUrl: "/synthetic.glb" } })
  )
  await app.open("/body-scan", {
    uid: a,
    storage: {
      [scoped(BODY_TASK, a)]: task("poll-a", { status: "processing" }),
      [scoped(BODY_TASK, b)]: task("saved-model-b", { status: "processing", modelUrl: "/saved-b.glb" }),
    },
  })
  await app.sees("poll-a")
  await poll.started

  await app.switchTo(b)
  await app.sees("saved-model-b")
  await poll.release()
  await app.settle()
  await app.doesNotSee("poll-a")
  expect((await app.stored(scoped(BODY_TASK, a))).status).toBe("processing")

  await app.page.getByRole("button", { name: "Refresh", exact: true }).click()
  await app.sees("Generation issue")
  const saved = await app.stored(scoped(BODY_TASK, b))
  expect(saved).toMatchObject({ taskId: "saved-model-b", modelUrl: "/saved-b.glb" })
})

test("a photo still being read at the switch is saved to neither account", async ({ app }) => {
  const { a, b } = await newPair()
  await app.open("/body-scan", { uid: b, storage: { ...scopedMediaSet("a", a), ...scopedMediaSet("b", b) } })
  await app.sees("b-front.png")

  type HeldUpload = Window & { releaseUpload?: () => Promise<void> }
  await app.page.evaluate(() => {
    const native = FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL = function (blob) {
      FileReader.prototype.readAsDataURL = native
      ;(window as HeldUpload).releaseUpload = () =>
        new Promise((resolve) => {
          this.addEventListener("loadend", () => resolve())
          native.call(this, blob)
        })
    }
  })
  await app.chooseFile(photoFile("late-b-upload.png"))
  await app.page.waitForFunction(() => Boolean((window as HeldUpload).releaseUpload))

  await app.switchTo(a)
  await app.sees("a-front.png")
  await app.page.evaluate(() => (window as HeldUpload).releaseUpload?.())
  await app.settle()
  await app.doesNotSee("late-b-upload.png")
  expect((await app.stored(scoped(BODY_PHOTOS, a))).front.fileName).toBe("a-front.png")
  expect((await app.stored(scoped(BODY_PHOTOS, b))).front.fileName).toBe("b-front.png")
})

test("a face bake in flight is discarded on an account switch", async ({ app }) => {
  const { a, b } = await newPair()
  const bake = await hold(app.page, (url) => url.pathname === "/api/body-scan/model/face-texture", (route) =>
    route.fulfill({ body: Buffer.from("synthetic GLB response"), contentType: "model/gltf-binary" })
  )
  await app.open("/body-scan", {
    uid: a,
    storage: {
      [scoped(BODY_PHOTOS, a)]: { front: photo("a-front.png"), face: photo("a-face.png") },
      [scoped(BODY_TASK, a)]: task("bake-a", { status: "ready", modelUrl: "/a.glb" }),
      [scoped(BODY_PHOTOS, b)]: { front: photo("b-front.png") },
      [scoped(BODY_TASK, b)]: task("b-body-task", { modelUrl: "/saved-b.glb" }),
    },
  })
  await bake.started

  await app.switchTo(b)
  await app.sees("b-front.png")
  await bake.release()
  await app.settle()
  await app.doesNotSee("Face-textured GLB ready")
  await app.doesNotSee("a-face.png")
  expect(await app.stored(scoped(BODY_TASK, b))).toMatchObject({ taskId: "b-body-task", modelUrl: "/saved-b.glb" })
})

test("clearing captured media in Settings leaves another account's media alone", async ({ app }) => {
  const { a, b } = await newPair()
  await app.open("/settings", {
    uid: b,
    storage: { ...mediaSet("signed-out"), ...scopedMediaSet("a", a), ...scopedMediaSet("b", b) },
  })
  const keysOfA = MEDIA_KEYS.map((key) => scoped(key, a))
  const before = await app.snapshot(keysOfA)

  await app.page.getByRole("button", { name: "Clear Captured Media", exact: true }).click()
  for (const key of MEDIA_KEYS) {
    await expect.poll(() => app.stored(scoped(key, b)), key).toBeNull()
    await expect.poll(() => app.stored(key), key).toBeNull()
  }
  expect(Object.values(before)).not.toContain(null)
  expect(await app.snapshot(keysOfA)).toEqual(before)
})

test("signed-out media stays usable when the account's storage is full", async ({ app }) => {
  const { a } = await newPair()
  await app.open("/body-scan")
  await app.chooseFile(photoFile("quota-capture.png"))
  await expect.poll(async () => (await app.stored(BODY_PHOTOS))?.front?.fileName).toBe("quota-capture.png")
  await app.exhaustQuotaFor(scoped(BODY_PHOTOS, a))

  await app.switchTo(a)
  await app.doesNotSee("quota-capture.png")
  await app.settle()
  expect(await app.stored(scoped(BODY_PHOTOS, a))).toBeNull()
  expect((await app.stored(BODY_PHOTOS)).front.fileName).toBe("quota-capture.png")

  await app.switchTo(null)
  await app.sees("quota-capture.png")
})
