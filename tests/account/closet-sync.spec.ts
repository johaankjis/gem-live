import { CLOSET, cloudCloset, newAccount, photoFile, seedCloudCloset, wardrobe } from "./data"
import { expect, hold, listenHandshakeOwner, test, type ClosetApp, type Network } from "./fixtures"

const retryButton = (app: ClosetApp) => app.page.getByRole("button", { name: "Retry closet sync" })

/** Signs in to an existing cloud closet whose server read is denied. */
async function openPausedCloset(app: ClosetApp, network: Network) {
  const uid = newAccount("paused")
  await seedCloudCloset(uid, "Cloud garment")
  network.denyReads(uid)
  await app.open("/scan", { storage: { [CLOSET]: wardrobe("Signed-out garment") } })
  await app.switchTo(uid)
  await expect(retryButton(app)).toBeVisible()
  const warning = app.page.getByRole("alert").filter({ hasText: "Closet edits are not saved" })
  await expect(warning).toBeVisible()
  // A trial click fails if another element, such as the sidebar, covers the start of the text.
  await warning.getByText("Could not load your cloud closet").click({ trial: true, position: { x: 4, y: 8 } })
  return uid
}

test("a save while sync is paused keeps the draft and starts no upload or 3D job", async ({ app, network }) => {
  await openPausedCloset(app, network)

  await app.submitGarment("Blocked edit", photoFile(), { generate3d: true })
  await app.sees("Item not saved")
  await app.doesNotSee("Added to closet")
  await expect(app.page.getByLabel("Item name")).toHaveValue("Blocked edit")
  // An upload would start with an image conversion. Give that time to finish. The
  // guard fails the test on any Storage or /api/wardrobe/model request.
  await app.page.evaluate(() => new Promise<void>((resolve) => {
    const canvas = document.createElement("canvas")
    canvas.toBlob(() => resolve(), "image/jpeg")
  }))
  await app.settle()
  expect(network.violations).toEqual([])
})

test("a denied server read sends no writes and leaves both closets intact", async ({ app, network }) => {
  const uid = await openPausedCloset(app, network)

  await app.submitGarment("Blocked edit", photoFile())
  await app.sees("Item not saved")
  await app.page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(app.page.getByLabel("Item name")).toHaveCount(0)

  await app.navigate("/closet")
  await app.sees("0 items in your wardrobe")
  await app.doesNotSee("Signed-out garment")
  await app.doesNotSee("Blocked edit")
  expect(await cloudCloset(uid)).toEqual(["Cloud garment"])
  expect(await app.localGarments()).toEqual(["Signed-out garment"])
  expect(network.closetWrites).toEqual([])
})

test("a manual retry loads the cloud closet and later edits reach the same account", async ({ app, network }) => {
  const uid = await openPausedCloset(app, network)
  await app.navigate("/closet")

  network.allowReads(uid)
  await retryButton(app).click()
  await app.sees("Cloud garment")
  await expect(retryButton(app)).toHaveCount(0)

  await app.navigate("/scan")
  await app.submitGarment("Edit after retry", photoFile())
  await expect.poll(() => cloudCloset(uid)).toEqual(["Edit after retry", "Cloud garment"])
  expect(network.closetWrites).toEqual([uid])
})

test("signing in to an account with no closet imports the signed-out closet without a reload", async ({ app }) => {
  const uid = newAccount("new")
  await app.open("/scan")
  await app.submitGarment("Signed-out garment", photoFile())
  await app.sees("Added to closet")
  await app.navigate("/closet")
  await app.sees("Signed-out garment")

  await app.withoutReload(async () => {
    await app.switchTo(uid)
    await expect.poll(() => cloudCloset(uid)).toEqual(["Signed-out garment"])
    await app.sees("Signed-out garment")
  })
})

test.describe("a closet read that outlives its account", () => {
  async function seedPair() {
    const [a, b] = [newAccount("race-a"), newAccount("race-b")]
    await seedCloudCloset(a, "Race A garment")
    await seedCloudCloset(b, "Race B garment")
    return { a, b }
  }

  async function expectOnlyB(app: ClosetApp, network: Network, { a, b }: { a: string; b: string }) {
    await app.settle()
    await app.sees("Race B garment")
    await app.doesNotSee("Race A garment")
    await expect(retryButton(app)).toHaveCount(0)
    expect(await cloudCloset(a)).toEqual(["Race A garment"])
    expect(await cloudCloset(b)).toEqual(["Race B garment"])
    expect(network.closetWrites).toEqual([])
  }

  test("a response still in flight at the switch does not reach the next account", async ({ app, network }) => {
    const pair = await seedPair()
    await app.open("/closet")
    const read = await hold(app.page, (_url, request) => listenHandshakeOwner(request) === pair.a, (route) => route.continue())

    await app.switchTo(pair.a)
    await read.started
    await app.switchTo(pair.b)
    await app.sees("Race B garment")
    await read.release()
    await expectOnlyB(app, network, pair)
  })

  // Holding the network cannot produce a *successful* late read: on an account
  // change the Firestore SDK drops its open channel, so the old read is abandoned.
  // That ordering needs the SDK call itself delayed, so this one test wraps
  // getDocFromServer in the served development bundle, and fails if it cannot.
  test("a successful read that resolves after the switch does not reach the next account", async ({ app, network }) => {
    const pair = await seedPair()
    let patched = 0
    await app.page.route(/\/_next\/.*firestore.*\.js(\?|$)/, async (route) => {
      const response = await route.fetch()
      const body = (await response.text()).replace(
        /function getDocFromServer\((\w+)\)\s*\{/g,
        (_match, ref: string) => {
          patched += 1
          return `function getDocFromServer(${ref}) {
            const read = unpatchedGetDocFromServer(${ref});
            if (${ref}.path !== ${JSON.stringify(`users/${pair.a}/private/closetState`)}) return read;
            return read.then((snapshot) => new Promise((resolve) => {
              window.releaseLateRead = () => resolve(snapshot);
            }));
          }
          function unpatchedGetDocFromServer(${ref}) {`
        }
      )
      await route.fulfill({ response, body })
    })

    await app.open("/closet")
    expect(patched, "getDocFromServer was not found once in the Firestore bundle; update this patch").toBe(1)

    await app.switchTo(pair.a)
    await app.page.waitForFunction(() => "releaseLateRead" in window)
    await app.switchTo(pair.b)
    await app.sees("Race B garment")
    await app.page.evaluate(() => (window as unknown as { releaseLateRead: () => void }).releaseLateRead())
    await expectOnlyB(app, network, pair)

    // Still B after leaving the page and returning to it.
    await app.navigate("/settings")
    await app.sees(`${pair.b}@example.test`)
    await app.navigate("/closet")
    await expectOnlyB(app, network, pair)
  })
})
