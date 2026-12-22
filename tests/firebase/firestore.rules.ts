import assert from "node:assert/strict"
import { after, before, beforeEach, describe, it } from "node:test"
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing"
import { connectToEmulators, OTHER, OWNER, type Firestore } from "./environment"

const closetPath = (uid: string) => `users/${uid}/private/closetState`

const closet = (overrides: Record<string, unknown> = {}) => ({
  items: [{ id: "scan-1", name: "Test jacket", category: "Tops" }],
  outfits: [{ id: "outfit-1", items: ["scan-1"] }],
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
})

describe("Firestore rules", () => {
  let env: RulesTestEnvironment
  let owner: Firestore
  let other: Firestore
  let anonymous: Firestore

  const seed = (path: string, data: Record<string, unknown>) =>
    env.withSecurityRulesDisabled(async (context) => {
      await context.firestore().doc(path).set(data)
    })

  const readStored = async (path: string) => {
    let data: Record<string, unknown> | undefined
    await env.withSecurityRulesDisabled(async (context) => {
      data = (await context.firestore().doc(path).get()).data()
    })
    return data
  }

  before(async () => {
    env = await connectToEmulators()
    owner = env.authenticatedContext(OWNER).firestore()
    other = env.authenticatedContext(OTHER).firestore()
    anonymous = env.unauthenticatedContext().firestore()
  })
  beforeEach(() => env.clearFirestore())
  after(() => env?.cleanup())

  describe("closet document owner", () => {
    it("reads a closet that does not exist yet, then creates it with a merge", async () => {
      const ref = owner.doc(closetPath(OWNER))
      assert.equal((await assertSucceeds(ref.get())).exists, false)
      await assertSucceeds(ref.set(closet(), { merge: true }))
      assert.deepEqual((await assertSucceeds(ref.get())).data(), closet())
    })

    it("updates and deletes an existing closet", async () => {
      await seed(closetPath(OWNER), closet())
      const ref = owner.doc(closetPath(OWNER))
      await assertSucceeds(ref.set(closet({ items: [], outfits: [] }), { merge: true }))
      await assertSucceeds(ref.update({ updatedAt: "2026-01-02T00:00:00.000Z" }))
      await assertSucceeds(ref.delete())
      assert.equal(await readStored(closetPath(OWNER)), undefined)
    })

    it("saves over a legacy document without disturbing its extra fields", async () => {
      await seed(closetPath(OWNER), { items: [], legacyField: "keep" })
      const ref = owner.doc(closetPath(OWNER))
      await assertSucceeds(ref.set(closet(), { merge: true }))
      assert.deepEqual(await readStored(closetPath(OWNER)), closet({ legacyField: "keep" }))
      await assertFails(ref.update({ legacyField: "changed" }))
    })
  })

  describe("closet document shape", () => {
    const { updatedAt, ...withoutTimestamp } = closet()
    const invalid: Array<[string, Record<string, unknown>]> = [
      ["an unknown field", closet({ quota: 1000 })],
      ["items that are not a list", closet({ items: "all" })],
      ["outfits that are not a list", closet({ outfits: { a: 1 } })],
      ["a non-string timestamp", closet({ updatedAt: 1 })],
      ["an oversized timestamp", closet({ updatedAt: updatedAt.repeat(10) })],
      ["a missing field", withoutTimestamp],
    ]
    for (const [label, data] of invalid) {
      it(`rejects ${label} on create and update`, async () => {
        const ref = owner.doc(closetPath(OWNER))
        await assertFails(ref.set(data))
        await seed(closetPath(OWNER), closet())
        await assertFails(ref.set(data))
        assert.deepEqual(await readStored(closetPath(OWNER)), closet())
      })
    }
  })

  describe("closet document isolation", () => {
    for (const [label, client] of [
      ["another signed-in user", () => other],
      ["a signed-out visitor", () => anonymous],
    ] as const) {
      it(`denies ${label} every operation`, async () => {
        const ref = client().doc(closetPath(OWNER))
        await assertFails(ref.get())
        await assertFails(ref.set(closet()))
        await seed(closetPath(OWNER), closet())
        await assertFails(ref.get())
        await assertFails(ref.set(closet({ items: [] }), { merge: true }))
        await assertFails(ref.update({ items: [] }))
        await assertFails(ref.delete())
        assert.deepEqual(await readStored(closetPath(OWNER)), closet())
      })
    }

    it("denies collection and collection group queries, even to the owner", async () => {
      await seed(closetPath(OWNER), closet())
      for (const client of [owner, other, anonymous]) {
        await assertFails(client.collection(`users/${OWNER}/private`).get())
        await assertFails(client.collection("users").get())
        await assertFails(client.collectionGroup("private").get())
      }
    })
  })

  describe("server-managed data", () => {
    // The backend chooses its own collection names. These stand in for any path
    // other than closetState, at the root and inside the user's own subtree.
    const serverPaths = [
      "providerTasks/task-1",
      "quotas/owner-user",
      `users/${OWNER}`,
      `users/${OWNER}/providerTasks/task-1`,
      `users/${OWNER}/private/quota`,
      `users/${OWNER}/private/closetState/history/1`,
    ]
    for (const path of serverPaths) {
      it(`denies all browser access to ${path}`, async () => {
        const record = { uid: OWNER, used: 1 }
        for (const client of [owner, other, anonymous]) {
          await assertFails(client.doc(path).set(record))
        }
        await seed(path, record)
        for (const client of [owner, other, anonymous]) {
          const ref = client.doc(path)
          await assertFails(ref.get())
          await assertFails(ref.parent.where("uid", "==", OWNER).get())
          await assertFails(ref.update({ used: 0 }))
          await assertFails(ref.delete())
        }
        assert.deepEqual(await readStored(path), record)
      })
    }

    it("rejects a whole batch that pairs a valid closet save with a quota write", async () => {
      const batch = owner.batch()
      batch.set(owner.doc(closetPath(OWNER)), closet())
      batch.set(owner.doc(`quotas/${OWNER}`), { used: 0 })
      await assertFails(batch.commit())
      assert.equal(await readStored(closetPath(OWNER)), undefined)
    })
  })
})
