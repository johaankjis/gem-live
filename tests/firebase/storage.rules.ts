import assert from "node:assert/strict"
import { after, before, beforeEach, describe, it } from "node:test"
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing"
import { connectToEmulators, OTHER, OWNER, type Storage } from "./environment"

const ROOT = "wardrobe-source-images"
const MAX_BYTES = 10 * 1024 * 1024
const JPEG = { contentType: "image/jpeg" }

const imagePath = (uid: string, itemId = "scan-1") => `${ROOT}/${uid}/${itemId}.jpg`

/** Filler that starts with a JPEG marker. Rules only see declared type and size. */
function jpegBytes(size = 64) {
  const bytes = new Uint8Array(size)
  bytes.set([0xff, 0xd8, 0xff, 0xe0].slice(0, size))
  return bytes
}

describe("Storage rules", () => {
  let env: RulesTestEnvironment
  let owner: Storage
  let other: Storage
  let anonymous: Storage

  const upload = (client: Storage, path: string, bytes: Uint8Array<ArrayBuffer> = jpegBytes(), metadata = JPEG) =>
    // put() returns an UploadTask, which is thenable but is not a Promise.
    Promise.resolve(client.ref(path).put(bytes, metadata))

  const seed = (path: string) =>
    env.withSecurityRulesDisabled(async (context) => {
      await context.storage().ref(path).put(jpegBytes(), JPEG)
    })

  const storedMetadata = async (path: string) => {
    let metadata: { size: number; contentType?: string | null } | undefined
    await env.withSecurityRulesDisabled(async (context) => {
      const { size, contentType } = await context.storage().ref(path).getMetadata()
      metadata = { size, contentType }
    })
    return metadata
  }

  const assertUntouched = async (path: string) =>
    assert.deepEqual(await storedMetadata(path), { size: 64, contentType: "image/jpeg" })

  const assertMissing = (path: string) =>
    assert.rejects(storedMetadata(path), { code: "storage/object-not-found" })

  // env.clearStorage() only removes root-level objects.
  const clearFolder = async (folder: ReturnType<Storage["ref"]>): Promise<void> => {
    const { items, prefixes } = await folder.listAll()
    await Promise.all([...items.map((item) => item.delete()), ...prefixes.map(clearFolder)])
  }

  before(async () => {
    env = await connectToEmulators()
    owner = env.authenticatedContext(OWNER).storage()
    other = env.authenticatedContext(OTHER).storage()
    anonymous = env.unauthenticatedContext().storage()
  })
  beforeEach(() => env.withSecurityRulesDisabled((context) => clearFolder(context.storage().ref())))
  after(() => env?.cleanup())

  describe("image owner", () => {
    it("uploads, reads, replaces and deletes an image", async () => {
      const ref = owner.ref(imagePath(OWNER))
      await assertSucceeds(upload(owner, imagePath(OWNER)))
      assert.match(await assertSucceeds(ref.getDownloadURL()), /^http:\/\/127\.0\.0\.1:/)
      assert.equal((await assertSucceeds(ref.getMetadata())).size, 64)
      await assertSucceeds(upload(owner, imagePath(OWNER), jpegBytes(128)))
      assert.equal((await storedMetadata(imagePath(OWNER)))?.size, 128)
      await assertSucceeds(ref.delete())
      await assertMissing(imagePath(OWNER))
    })

    it("uploads a JPEG data URL the way the scan page does", async () => {
      const dataUrl = `data:image/jpeg;base64,${Buffer.from(jpegBytes()).toString("base64")}`
      await assertSucceeds(Promise.resolve(owner.ref(imagePath(OWNER)).putString(dataUrl, "data_url")))
      await assertUntouched(imagePath(OWNER))
    })

    it("cannot list the folder, which the app does not need", async () => {
      await seed(imagePath(OWNER))
      await assertFails(owner.ref(`${ROOT}/${OWNER}`).listAll())
    })
  })

  describe("upload limits", () => {
    it("accepts an image of exactly the maximum size", async () => {
      await assertSucceeds(upload(owner, imagePath(OWNER), jpegBytes(MAX_BYTES)))
    })

    const invalid: Array<[string, Uint8Array<ArrayBuffer>, string]> = [
      ["an image one byte over the maximum", jpegBytes(MAX_BYTES + 1), "image/jpeg"],
      ["an empty file", new Uint8Array(0), "image/jpeg"],
      ["a PNG type under a .jpg name", jpegBytes(), "image/png"],
      ["an SVG type", jpegBytes(), "image/svg+xml"],
      ["an HTML type", jpegBytes(), "text/html"],
      ["a type that only starts like JPEG", jpegBytes(), "image/jpeg-other"],
    ]
    for (const [label, bytes, contentType] of invalid) {
      it(`rejects ${label} as a new file and as a replacement`, async () => {
        await assertFails(upload(owner, imagePath(OWNER), bytes, { contentType }))
        await assertMissing(imagePath(OWNER))
        await seed(imagePath(OWNER))
        await assertFails(upload(owner, imagePath(OWNER), bytes, { contentType }))
        await assertUntouched(imagePath(OWNER))
      })
    }

    it("rejects changing a stored image to another type", async () => {
      await seed(imagePath(OWNER))
      const ref = owner.ref(imagePath(OWNER))
      await assertFails(ref.updateMetadata({ contentType: "text/html" }))
      await assertSucceeds(ref.updateMetadata({ cacheControl: "private, max-age=60" }))
      await assertUntouched(imagePath(OWNER))
    })

    for (const fileName of ["scan-1.png", "scan-1", "scan-1.jpg.html", "scan 1.jpg", ".jpg", `${"a".repeat(129)}.jpg`]) {
      it(`rejects the file name ${fileName.slice(0, 24)}`, async () => {
        await assertFails(upload(owner, `${ROOT}/${OWNER}/${fileName}`))
      })
    }
  })

  describe("isolation", () => {
    for (const [label, client] of [
      ["another signed-in user", () => other],
      ["a signed-out visitor", () => anonymous],
    ] as const) {
      it(`denies ${label} every operation on an owner's image`, async () => {
        await assertFails(upload(client(), imagePath(OWNER)))
        await seed(imagePath(OWNER))
        const ref = client().ref(imagePath(OWNER))
        await assertFails(ref.getMetadata())
        await assertFails(ref.getDownloadURL())
        await assertFails(client().ref(`${ROOT}/${OWNER}`).listAll())
        await assertFails(upload(client(), imagePath(OWNER), jpegBytes(128)))
        await assertFails(ref.updateMetadata({ cacheControl: "public" }))
        await assertFails(ref.delete())
        await assertUntouched(imagePath(OWNER))
      })
    }

    for (const path of [
      `${ROOT}/scan-1.jpg`,
      `${ROOT}/${OWNER}.jpg`,
      `${ROOT}/${OWNER}/nested/scan-1.jpg`,
      `other-folder/${OWNER}/scan-1.jpg`,
      "scan-1.jpg",
    ]) {
      it(`denies everyone access to ${path}, outside the per-user contract`, async () => {
        for (const client of [owner, other, anonymous]) {
          await assertFails(upload(client, path))
        }
        await seed(path)
        for (const client of [owner, other, anonymous]) {
          await assertFails(client.ref(path).getMetadata())
          await assertFails(client.ref(path).delete())
        }
        await assertUntouched(path)
      })
    }

    it("denies listing the shared source image folder", async () => {
      await seed(`${ROOT}/scan-1.jpg`)
      for (const client of [owner, other, anonymous]) {
        await assertFails(client.ref(ROOT).listAll())
      }
    })
  })
})
