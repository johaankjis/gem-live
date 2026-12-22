import assert from "node:assert/strict"
import { test } from "node:test"
import {
  canWriteCloudCloset,
  isCurrentIdentity,
  shouldImportLocalCloset,
  type ClosetRead,
} from "@/lib/client/closet-sync"
import { requestFaceBakedBodyModel } from "@/lib/client/body-model-face-bake"
import {
  BODY_SCAN_CAPTURE_STORAGE_KEY,
  BODY_SCAN_TASK_STORAGE_KEY,
  LIVE_BODY_SCAN_CAPTURE_STORAGE_KEY,
  LIVE_BODY_SCAN_TASK_STORAGE_KEY,
  LIVE_CAPTURE_STORAGE_KEY,
  clearCapturedMediaLocalStorage,
  mediaStorageKey,
  moveSignedOutMedia,
  moveSignedOutMediaValue,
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

test("closet edits are blocked after a failed read and allowed after a successful retry", () => {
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

test("late reads for A cannot apply after a switch to B, sign-out, or a new session for A", async () => {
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

test("media remains isolated when A signs out and B signs in", () => {
  const storage = memoryStorage()
  for (const key of mediaKeys) {
    assert.equal(mediaStorageKey(key, null), key)
    storage.setItem(mediaStorageKey(key, "account-a"), "A's media")
    assert.equal(storage.getItem(mediaStorageKey(key, null)), null)
    assert.equal(storage.getItem(mediaStorageKey(key, "account-b")), null)
  }

  assert.equal(moveSignedOutMedia("account-b", storage), false)
  for (const key of mediaKeys) {
    assert.equal(storage.getItem(mediaStorageKey(key, "account-b")), null)
    assert.equal(storage.getItem(mediaStorageKey(key, "account-a")), "A's media")
  }
})

test("sign-in moves signed-out media and tasks only for keys absent from the account", () => {
  const storage = memoryStorage()
  const uid = "account-a"
  for (const key of mediaKeys) storage.setItem(key, "signed-out media")
  const existingKey = mediaStorageKey(BODY_SCAN_TASK_STORAGE_KEY, uid)
  storage.setItem(existingKey, "saved account task")

  assert.equal(moveSignedOutMedia(uid, storage), false)
  for (const key of mediaKeys.filter((key) => key !== BODY_SCAN_TASK_STORAGE_KEY)) {
    assert.equal(storage.getItem(mediaStorageKey(key, uid)), "signed-out media")
    assert.equal(storage.getItem(key), null)
  }
  assert.equal(storage.getItem(existingKey), "saved account task")
  assert.equal(storage.getItem(BODY_SCAN_TASK_STORAGE_KEY), "signed-out media")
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
