import assert from "node:assert/strict"
import { test } from "node:test"
import {
  canWriteCloudCloset,
  CLOSET_IMPORT_STORAGE_KEY,
  closetImportReceipt,
  closetUpdatedAt,
  discardLocalCloset,
  isCurrentIdentity,
  reconcileClosetImport,
  shouldImportLocalCloset,
  type ClosetRead,
} from "@/lib/client/closet-sync"
import { requestFaceBakedBodyModel } from "@/lib/client/body-model-face-bake"
import {
  BODY_SCAN_CAPTURE_STORAGE_KEY,
  BODY_SCAN_TASK_STORAGE_KEY,
  CLOSET_STATE_STORAGE_KEY,
  LIVE_BODY_SCAN_CAPTURE_STORAGE_KEY,
  LIVE_BODY_SCAN_TASK_STORAGE_KEY,
  LIVE_CAPTURE_STORAGE_KEY,
  clearCapturedMediaLocalStorage,
  deleteSignedOutMedia,
  mediaStorageKey,
  moveSignedOutMedia,
  moveSignedOutMediaValue,
  shouldPromptForSignedOutMedia,
  signedOutMediaDismissalKey,
} from "@/lib/client/media-storage"

const mediaKeys = [
  LIVE_CAPTURE_STORAGE_KEY,
  BODY_SCAN_CAPTURE_STORAGE_KEY,
  BODY_SCAN_TASK_STORAGE_KEY,
  LIVE_BODY_SCAN_CAPTURE_STORAGE_KEY,
  LIVE_BODY_SCAN_TASK_STORAGE_KEY,
]

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    removeItem: (key: string) => { values.delete(key) },
  }
}

test("closet writes require a successful read for the current session", () => {
  const identity = { uid: "account-a" }
  const failed: ClosetRead = { identity, outcome: "failed" }
  const retry: ClosetRead = { identity, outcome: "exists" }

  assert.equal(canWriteCloudCloset(identity, null), false)
  assert.equal(canWriteCloudCloset(identity, failed), false)
  assert.equal(shouldImportLocalCloset(identity, failed), false)
  assert.equal(canWriteCloudCloset(identity, retry), true)
  assert.equal(shouldImportLocalCloset(identity, retry), false)
})

test("only a successful missing-document read for the current signed-in session allows local import", () => {
  const identity = { uid: "account-a" }
  const missing: ClosetRead = { identity, outcome: "missing" }

  assert.equal(shouldImportLocalCloset(identity, missing), true)
  assert.equal(shouldImportLocalCloset({ uid: "account-b" }, missing), false)
  assert.equal(shouldImportLocalCloset({ uid: null }, missing), false)
})

test("identity and write guards reject a read from an earlier session", async () => {
  const accountA = { uid: "account-a" }
  const accountB = { uid: "account-b" }
  const lateRead = Promise.resolve<ClosetRead>({ identity: accountA, outcome: "exists" })
  let current: typeof accountA | { uid: null } = accountA
  const resultApplies = lateRead.then((read) => isCurrentIdentity(current, read.identity))

  current = accountB
  assert.equal(await resultApplies, false)
  const result = await lateRead
  assert.equal(canWriteCloudCloset(current, result), false)

  for (const next of [{ uid: null }, { uid: accountA.uid }]) {
    current = next
    assert.equal(isCurrentIdentity(current, result.identity), false)
    assert.equal(canWriteCloudCloset(current, result), false)
  }
  assert.equal(canWriteCloudCloset(accountB, { identity: accountB, outcome: "exists" }), true)
})

function mediaValue(key: string) {
  return key === LIVE_CAPTURE_STORAGE_KEY ? JSON.stringify({ liveCaptures: [{ id: "synthetic" }] }) : "synthetic media"
}

test("account-scoped media is absent from other account and signed-out keys", () => {
  const storage = memoryStorage()
  for (const key of mediaKeys) {
    assert.equal(mediaStorageKey(key, null), key)
    storage.setItem(mediaStorageKey(key, "account-a"), "A's media")
    assert.equal(storage.getItem(mediaStorageKey(key, null)), null)
    assert.equal(storage.getItem(mediaStorageKey(key, "account-b")), null)
  }

  assert.deepEqual(moveSignedOutMedia("account-b", storage), { moved: [], failed: false, occupied: false })
  for (const key of mediaKeys) {
    assert.equal(storage.getItem(mediaStorageKey(key, "account-b")), null)
    assert.equal(storage.getItem(mediaStorageKey(key, "account-a")), "A's media")
  }
})

test("checking prompt eligibility leaves the signed-out media in place", () => {
  const storage = memoryStorage()
  const session = memoryStorage()
  const uid = "account-a"
  for (const key of mediaKeys) storage.setItem(key, mediaValue(key))

  assert.equal(shouldPromptForSignedOutMedia(null, storage, session), false)
  assert.equal(shouldPromptForSignedOutMedia(uid, storage, session), true)
  session.setItem(signedOutMediaDismissalKey(uid), "1")
  assert.equal(shouldPromptForSignedOutMedia(uid, storage, session), false)
  assert.equal(shouldPromptForSignedOutMedia("account-b", storage, session), true)
  assert.equal(shouldPromptForSignedOutMedia(uid, storage, memoryStorage()), true)
  for (const key of mediaKeys) {
    assert.equal(storage.getItem(key), mediaValue(key))
    assert.equal(storage.getItem(mediaStorageKey(key, uid)), null)
  }
})

test("consent moves media and tasks only for keys absent from the account", () => {
  const storage = memoryStorage()
  const uid = "account-a"
  for (const key of mediaKeys) storage.setItem(key, mediaValue(key))
  const existingKey = mediaStorageKey(BODY_SCAN_TASK_STORAGE_KEY, uid)
  storage.setItem(existingKey, "saved account task")

  const movableKeys = mediaKeys.filter((key) => key !== BODY_SCAN_TASK_STORAGE_KEY)
  assert.deepEqual(moveSignedOutMedia(uid, storage), { moved: movableKeys, failed: false, occupied: true })
  for (const key of movableKeys) {
    assert.equal(storage.getItem(mediaStorageKey(key, uid)), mediaValue(key))
    assert.equal(storage.getItem(key), null)
  }
  assert.equal(storage.getItem(existingKey), "saved account task")
  assert.equal(storage.getItem(BODY_SCAN_TASK_STORAGE_KEY), mediaValue(BODY_SCAN_TASK_STORAGE_KEY))
})

test("a failed scoped write leaves its signed-out media usable", () => {
  const storage = memoryStorage()
  const key = BODY_SCAN_CAPTURE_STORAGE_KEY
  storage.setItem(key, "signed-out capture")
  const failingStorage = {
    ...storage,
    setItem: () => { throw new DOMException("Storage full", "QuotaExceededError") },
  }

  assert.equal(moveSignedOutMediaValue(key, "account-a", failingStorage), "failed")
  assert.equal(storage.getItem(key), "signed-out capture")
  assert.equal(storage.getItem(mediaStorageKey(key, "account-a")), null)
})

test("deleting photos saved without an account only removes unsuffixed media keys", () => {
  const storage = memoryStorage()
  storage.setItem(CLOSET_STATE_STORAGE_KEY, "local wardrobe")
  for (const key of mediaKeys) {
    storage.setItem(key, mediaValue(key))
    storage.setItem(mediaStorageKey(key, "account-a"), mediaValue(key))
  }

  assert.equal(deleteSignedOutMedia(storage), true)
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), "local wardrobe")
  for (const key of mediaKeys) {
    assert.equal(storage.getItem(key), null)
    assert.equal(storage.getItem(mediaStorageKey(key, "account-a")), mediaValue(key))
  }
})

test("an empty stored live-capture list does not prompt or move", () => {
  const storage = memoryStorage()
  const empty = JSON.stringify({ liveCaptures: [], updatedAt: "2026-01-01T00:00:00.000Z" })
  storage.setItem(LIVE_CAPTURE_STORAGE_KEY, empty)

  assert.equal(shouldPromptForSignedOutMedia("account-a", storage), false)
  assert.deepEqual(moveSignedOutMedia("account-a", storage), { moved: [], failed: false, occupied: false })
  assert.equal(storage.getItem(LIVE_CAPTURE_STORAGE_KEY), empty)
})

test("clearing captured media removes the current account and signed-out keys only", () => {
  const storage = memoryStorage()
  for (const uid of ["account-a", "account-b", null]) {
    for (const key of mediaKeys) storage.setItem(mediaStorageKey(key, uid), "media")
  }
  clearCapturedMediaLocalStorage("account-a", storage)
  for (const key of mediaKeys) {
    assert.equal(storage.getItem(mediaStorageKey(key, "account-a")), null)
    assert.equal(storage.getItem(key), null)
    assert.equal(storage.getItem(mediaStorageKey(key, "account-b")), "media")
  }
})

test("a face bake prepared before an account switch sends no request after it", async () => {
  const identity = { uid: "account-a" }
  let current = identity
  let fetched = false
  const bake = requestFaceBakedBodyModel(
    { taskId: "task-a", faceImageDataUrl: "synthetic-image" },
    {
      isCurrent: () => isCurrentIdentity(current, identity),
      prepareFace: async (dataUrl) => ({ dataUrl, prewarped: false }),
      fetchImpl: async () => {
        fetched = true
        return new Response()
      },
    }
  )

  current = { uid: "account-b" }
  await assert.rejects(bake, { name: "AbortError" })
  assert.equal(fetched, false)
})

type TestCloudCloset = { state: string; updatedAt?: string }
type ImportOptions = Parameters<typeof reconcileClosetImport<string>>[0]

function closetFixture() {
  const storage = memoryStorage()
  const cloud = new Map<string, TestCloudCloset>()
  const writes: string[] = []
  const local = "signed-out garment"
  const withLock = async <T>(task: () => T | Promise<T>) => task()
  let importTail = Promise.resolve()
  const withImportLock = <T>(task: () => T | Promise<T>) => {
    const result = importTail.then(task)
    importTail = result.then(() => {}, () => {})
    return result
  }
  storage.setItem(CLOSET_STATE_STORAGE_KEY, local)

  function load(
    uid: string,
    overrides: Partial<ImportOptions> = {},
  ) {
    return reconcileClosetImport({
      uid,
      cloud: cloud.get(uid) ?? null,
      readCloud: async () => cloud.get(uid) ?? null,
      storage,
      withImportLock,
      withStorageLock: withLock,
      isCurrent: () => true,
      parseLocal: (raw) => raw,
      classifyFailure: (error) => {
        const message = error instanceof Error ? error.message : ""
        return message === "rejected" || message === "conflict" ? message : "unknown"
      },
      writeImport: async (state, receipt) => {
        assert.ok(storage.getItem(CLOSET_IMPORT_STORAGE_KEY), "claim precedes every write")
        writes.push(uid)
        const saved = { state, updatedAt: closetUpdatedAt(receipt) }
        cloud.set(uid, saved)
        return saved
      },
      ...overrides,
    })
  }

  return { storage, cloud, local, writes, load }
}

test("an acknowledged import clears the matching local wardrobe and its claim", async () => {
  const { storage, local, writes, load } = closetFixture()
  let acknowledge!: (value: TestCloudCloset) => void
  let began!: () => void
  const started = new Promise<void>((resolve) => { began = resolve })
  const acknowledgement = new Promise<TestCloudCloset>((resolve) => { acknowledge = resolve })
  const loading = load("account-a", {
    writeImport: async (state, receipt) => {
      writes.push("account-a")
      began()
      return { ...await acknowledgement, state, updatedAt: closetUpdatedAt(receipt) }
    },
  })

  await started
  assert.ok(storage.getItem(CLOSET_IMPORT_STORAGE_KEY))
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), local)
  acknowledge({ state: local })
  assert.equal((await loading).cloud?.state, local)
  assert.deepEqual(writes, ["account-a"])
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), null)
  assert.equal(storage.getItem(CLOSET_IMPORT_STORAGE_KEY), null)
})

test("a definite rejection keeps the local wardrobe and lets a different account retry", async () => {
  const { storage, local, load } = closetFixture()
  await assert.rejects(load("account-a", {
    writeImport: async () => { throw new Error("rejected") },
  }), /rejected/)
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), local)
  assert.equal(storage.getItem(CLOSET_IMPORT_STORAGE_KEY), null)
  assert.equal((await load("account-b")).cloud?.state, local)
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), null)
})

test("a conflict caused by the import's own repeated commit completes the import", async () => {
  const { storage, cloud, local, load } = closetFixture()
  const result = await load("account-a", {
    writeImport: async (state, receipt) => {
      cloud.set("account-a", { state, updatedAt: closetUpdatedAt(receipt) })
      throw new Error("conflict")
    },
  })
  assert.equal(result.cloud?.state, local)
  assert.equal(result.pending, false)
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), null)
  assert.equal(storage.getItem(CLOSET_IMPORT_STORAGE_KEY), null)
})

test("a conflict with another device's closet loads it and keeps the local wardrobe", async () => {
  const { storage, cloud, local, load } = closetFixture()
  const result = await load("account-a", {
    writeImport: async () => {
      cloud.set("account-a", { state: "other device" })
      throw new Error("conflict")
    },
  })
  assert.equal(result.cloud?.state, "other device")
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), local)
  assert.equal(storage.getItem(CLOSET_IMPORT_STORAGE_KEY), null)
})

test("a conflict that cannot be checked keeps the claim", async () => {
  const { storage, local, load } = closetFixture()
  await assert.rejects(load("account-a", {
    writeImport: async () => { throw new Error("conflict") },
  }), /conflict/)
  assert.deepEqual(await load("account-b"), { cloud: null, pending: true })
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), local)
})

test("a claim storage failure prevents the import write and leaves the wardrobe intact", async () => {
  const { storage, local, writes, load } = closetFixture()
  await assert.rejects(load("account-a", {
    storage: { ...storage, setItem: () => { throw new Error("quota") } },
  }), /quota/)
  assert.deepEqual(writes, [])
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), local)
})

test("a local cleanup failure after a commit leaves the claim for its owner to finish", async () => {
  const { storage, cloud, local, load } = closetFixture()
  await assert.rejects(load("account-a", {
    storage: {
      ...storage,
      removeItem: () => { throw new Error("storage restricted") },
    },
  }), /storage restricted/)
  assert.equal(cloud.get("account-a")?.state, local)
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), local)
  assert.ok(storage.getItem(CLOSET_IMPORT_STORAGE_KEY))
  await load("account-a")
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), null)
  assert.equal(storage.getItem(CLOSET_IMPORT_STORAGE_KEY), null)
})

test("an unrelated closet found by the transaction is loaded and the local wardrobe is kept", async () => {
  const { storage, local, load } = closetFixture()
  const result = await load("account-a", {
    writeImport: async () => ({ state: "existing account wardrobe" }),
  })
  assert.equal(result.cloud?.state, "existing account wardrobe")
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), local)
  assert.equal(storage.getItem(CLOSET_IMPORT_STORAGE_KEY), null)
})

test("acknowledging the import keeps a newer local value and its claim", async () => {
  const { storage, local, load } = closetFixture()
  const result = await load("account-a", {
    writeImport: async (state, receipt) => {
      storage.setItem(CLOSET_STATE_STORAGE_KEY, "newer wardrobe")
      return { state, updatedAt: closetUpdatedAt(receipt) }
    },
  })
  assert.equal(result.cloud?.state, local)
  assert.equal(result.pending, true)
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), "newer wardrobe")
  // The newer value still holds the imported items, so no other account may take it.
  assert.deepEqual(await load("account-b"), { cloud: null, pending: true })
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), "newer wardrobe")
})

test("a second tab with an outdated missing read loads the closet the first tab imported", async () => {
  const { local, writes, load } = closetFixture()
  const [first, second] = await Promise.all([load("account-a"), load("account-a", { cloud: null })])
  assert.equal(first.cloud?.state, local)
  assert.equal(second.cloud?.state, local, "queued behind the import")
  const late = await load("account-a", { cloud: null })
  assert.equal(late.cloud?.state, local, "continued after the import had finished")
  assert.deepEqual(writes, ["account-a"])
})

test("an edit after an unconfirmed attempt is imported by the same account only", async () => {
  const { storage, cloud, writes, load } = closetFixture()
  await assert.rejects(load("account-a", {
    writeImport: async () => { throw new Error("interrupted") },
  }), /interrupted/)
  storage.setItem(CLOSET_STATE_STORAGE_KEY, "edited wardrobe")
  assert.deepEqual(await load("account-b"), { cloud: null, pending: true })
  assert.equal((await load("account-a")).cloud?.state, "edited wardrobe")
  assert.equal(cloud.get("account-a")?.state, "edited wardrobe")
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), null)
  assert.deepEqual(writes, ["account-a"])
})

test("an unreadable claim blocks importing but not loading an existing closet", async () => {
  const { storage, cloud, local, writes, load } = closetFixture()
  storage.setItem(CLOSET_IMPORT_STORAGE_KEY, "not a claim")
  cloud.set("account-a", { state: "existing account wardrobe" })
  const result = await load("account-a")
  assert.equal(result.cloud?.state, "existing account wardrobe")
  assert.equal(result.pending, true)
  assert.deepEqual(await load("account-b"), { cloud: null, pending: true })
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), local)
  assert.deepEqual(writes, [])
})

test("the same account recovers a committed import after losing the acknowledgement", async () => {
  const { storage, cloud, local, writes, load } = closetFixture()
  await assert.rejects(load("account-a", {
    writeImport: async (state, receipt) => {
      cloud.set("account-a", { state, updatedAt: closetUpdatedAt(receipt) })
      throw new Error("lost acknowledgement")
    },
  }), /lost acknowledgement/)
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), local)
  const saved = cloud.get("account-a")!
  const receipt = closetImportReceipt(saved.updatedAt)
  assert.ok(receipt)
  cloud.set("account-a", { state: "cloud updated", updatedAt: closetUpdatedAt(receipt) })
  assert.equal((await load("account-a")).cloud?.state, "cloud updated")
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), null)
  assert.equal(storage.getItem(CLOSET_IMPORT_STORAGE_KEY), null)
  assert.deepEqual(writes, [])
})

test("a different account cannot take an interrupted claim and its owner can resume it", async () => {
  const { storage, local, writes, load } = closetFixture()
  await assert.rejects(load("account-a", {
    writeImport: async () => { throw new Error("interrupted") },
  }), /interrupted/)
  const claim = storage.getItem(CLOSET_IMPORT_STORAGE_KEY)
  assert.ok(claim)
  assert.deepEqual(await load("account-b"), { cloud: null, pending: true })
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), local)
  assert.equal(storage.getItem(CLOSET_IMPORT_STORAGE_KEY), claim)
  assert.deepEqual(writes, [])
  assert.equal((await load("account-a")).cloud?.state, local)
  assert.deepEqual(writes, ["account-a"])
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), null)
})

test("two accounts checking for an import at once only write one cloud closet", async () => {
  const { cloud, local, writes, load } = closetFixture()
  await Promise.all([load("account-a"), load("account-b")])
  assert.deepEqual(writes, ["account-a"])
  assert.equal(cloud.get("account-a")?.state, local)
  assert.equal(cloud.has("account-b"), false)
})

test("explicitly discarding the local wardrobe releases its unresolved claim", async () => {
  const { storage, load } = closetFixture()
  await assert.rejects(load("account-a", {
    writeImport: async () => { throw new Error("interrupted") },
  }), /interrupted/)
  assert.ok(storage.getItem(CLOSET_IMPORT_STORAGE_KEY))
  discardLocalCloset(storage)
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), null)
  assert.equal(storage.getItem(CLOSET_IMPORT_STORAGE_KEY), null)
})

test("an acknowledgement after an account switch leaves the local copy for the claim owner to clear", async () => {
  const { storage, cloud, local, writes, load } = closetFixture()
  let current = "account-a"
  const result = await load("account-a", {
    isCurrent: () => current === "account-a",
    writeImport: async (state, receipt) => {
      const saved = { state, updatedAt: closetUpdatedAt(receipt) }
      cloud.set("account-a", saved)
      current = "account-b"
      assert.deepEqual(await load(current), { cloud: null, pending: true })
      return saved
    },
  })
  assert.equal(result.cloud, null)
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), local)
  assert.deepEqual(writes, [])
  assert.equal((await load("account-a")).cloud?.state, local)
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), null)
})

test("repeated sign-in preserves the account closet and later signed-out wardrobe", async () => {
  const { storage, local, writes, load } = closetFixture()
  assert.equal((await load("account-a")).cloud?.state, local)
  assert.equal((await load("account-a")).cloud?.state, local)
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), null)
  storage.setItem(CLOSET_STATE_STORAGE_KEY, "new signed-out garment")
  assert.equal((await load("account-a")).cloud?.state, local)
  assert.equal(storage.getItem(CLOSET_STATE_STORAGE_KEY), "new signed-out garment")
  assert.deepEqual(writes, ["account-a"])
})
