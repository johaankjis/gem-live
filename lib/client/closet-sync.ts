import { CLOSET_STATE_STORAGE_KEY, type StorageLike } from "./media-storage"

export type BrowserIdentity = { uid: string | null }

export type ClosetRead = {
  identity: BrowserIdentity
  outcome: "exists" | "missing" | "failed"
}

// A new session gets a new object even when the same account signs back in.
export function isCurrentIdentity(current: BrowserIdentity | undefined, identity: BrowserIdentity): boolean {
  return current === identity
}

export function canWriteCloudCloset(current: BrowserIdentity | undefined, read: ClosetRead | null): boolean {
  return Boolean(read && read.identity.uid && read.outcome !== "failed" && isCurrentIdentity(current, read.identity))
}

export function shouldImportLocalCloset(current: BrowserIdentity | undefined, read: ClosetRead): boolean {
  return read.outcome === "missing" && canWriteCloudCloset(current, read)
}

export const CLOSET_IMPORT_STORAGE_KEY = "closet-copilot-import-v1"

export function discardLocalCloset(storage: StorageLike) {
  // Discarding the wardrobe is a user choice. Only drop its claim once the
  // browser has removed the wardrobe itself.
  storage.removeItem(CLOSET_STATE_STORAGE_KEY)
  storage.removeItem(CLOSET_IMPORT_STORAGE_KEY)
}

type ClosetImportClaim = { uid: string; fingerprint: string; receipt: string }
type CloudCloset<T> = { state: T; updatedAt?: string }
/**
 * What a failed import says about the cloud closet. A conflict may answer a repeat
 * of a commit that already succeeded, so it does not show that nothing was saved.
 */
export type ImportFailure = "rejected" | "conflict" | "unknown"
type RunWithLock = <T>(task: () => Promise<T> | T) => Promise<T>

const receiptPattern = /^[a-f0-9]{32}$/

// The rules allow only items, outfits and updatedAt. Carry the receipt alongside
// the timestamp and preserve it on subsequent edits, within the 64-character limit.
export function closetImportReceipt(updatedAt?: string): string | undefined {
  const receipt = typeof updatedAt === "string" ? updatedAt.split("|")[1] : undefined
  return receipt && receiptPattern.test(receipt) ? receipt : undefined
}

export function closetUpdatedAt(receipt?: string): string {
  const timestamp = new Date().toISOString()
  return receipt ? `${timestamp}|${receipt}` : timestamp
}

/** An unreadable claim has no known owner, so nobody may import past it. */
function readClaim(storage: StorageLike): ClosetImportClaim | "unreadable" | null {
  const raw = storage.getItem(CLOSET_IMPORT_STORAGE_KEY)
  if (raw === null) return null
  try {
    const claim = JSON.parse(raw) as ClosetImportClaim | null
    if (
      typeof claim?.uid === "string" &&
      typeof claim.fingerprint === "string" && /^[a-f0-9]{64}$/.test(claim.fingerprint) &&
      typeof claim.receipt === "string" && receiptPattern.test(claim.receipt)
    ) {
      return claim
    }
  } catch {
    // Reported as unreadable below.
  }
  return "unreadable"
}

async function fingerprintCloset(raw: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

export async function reconcileClosetImport<T>({
  uid, cloud: initialCloud, readCloud, isCurrent, storage, withImportLock, withStorageLock, parseLocal, writeImport,
  classifyFailure,
}: {
  uid: string
  cloud: CloudCloset<T> | null
  /** Reads the closet from the server again. */
  readCloud: () => Promise<CloudCloset<T> | null>
  isCurrent: () => boolean
  storage: StorageLike
  withImportLock: RunWithLock
  withStorageLock: RunWithLock
  parseLocal: (raw: string) => T | null
  writeImport: (local: T, receipt: string) => Promise<CloudCloset<T>>
  classifyFailure: (error: unknown) => ImportFailure
}): Promise<{ cloud: CloudCloset<T> | null; pending: boolean }> {
  if (!isCurrent()) return { cloud: initialCloud, pending: false }
  const existingClaim = readClaim(storage)
  if (existingClaim && (existingClaim === "unreadable" || existingClaim.uid !== uid)) {
    return { cloud: initialCloud, pending: true }
  }
  if (!existingClaim && initialCloud) return { cloud: initialCloud, pending: false }
  if (!existingClaim && storage.getItem(CLOSET_STATE_STORAGE_KEY) === null) {
    // Another tab may have imported and cleared the wardrobe since the closet was
    // read as missing. It clears only after its commit, so a read made now sees it.
    return { cloud: await readCloud(), pending: false }
  }

  return withImportLock(async () => {
    if (!isCurrent()) return { cloud: initialCloud, pending: false }
    // The tab that held the lock may have created the closet in the meantime.
    const cloud = initialCloud ?? await readCloud()
    const current = { cloud, pending: false }
    if (!isCurrent()) return current
    const claim = readClaim(storage)
    if (claim && (claim === "unreadable" || claim.uid !== uid)) return { cloud, pending: true }

    // Returns false when the wardrobe changed after it was imported. The claim then
    // stays, because the wardrobe still holds items that this account already has.
    const clearAcknowledgedImport = (acknowledged: ClosetImportClaim) => withStorageLock(async () => {
      if (!isCurrent()) return true
      const raw = storage.getItem(CLOSET_STATE_STORAGE_KEY)
      const matches = raw !== null && await fingerprintCloset(raw) === acknowledged.fingerprint
      if (!isCurrent()) return true
      if (raw !== null && (!matches || storage.getItem(CLOSET_STATE_STORAGE_KEY) !== raw)) return false
      storage.removeItem(CLOSET_STATE_STORAGE_KEY)
      storage.removeItem(CLOSET_IMPORT_STORAGE_KEY)
      return true
    })

    if (cloud) {
      if (!claim) return current
      if (closetImportReceipt(cloud.updatedAt) !== claim.receipt) return { cloud, pending: true }
      return { cloud, pending: !await clearAcknowledgedImport(claim) }
    }

    const prepared = await withStorageLock(async () => {
      const raw = storage.getItem(CLOSET_STATE_STORAGE_KEY)
      const local = raw === null ? null : parseLocal(raw)
      if (raw === null || local === null) return null

      const fingerprint = await fingerprintCloset(raw)
      if (!isCurrent() || storage.getItem(CLOSET_STATE_STORAGE_KEY) !== raw) return null
      if (claim?.fingerprint === fingerprint) return { claim, local }

      // Also replaces this account's own claim when the wardrobe was edited after an
      // unconfirmed attempt. The transaction still refuses to write over that attempt.
      const nextClaim = { uid, fingerprint, receipt: crypto.randomUUID().replaceAll("-", "") }
      // A failed storage write must prevent the cloud transaction from starting.
      storage.setItem(CLOSET_IMPORT_STORAGE_KEY, JSON.stringify(nextClaim))
      return { claim: nextClaim, local }
    })
    if (!prepared || !isCurrent()) return { cloud, pending: Boolean(claim || prepared) }

    let result: CloudCloset<T>
    try {
      result = await writeImport(prepared.local, prepared.claim.receipt)
    } catch (error) {
      const failure = classifyFailure(error)
      // Release a new claim only for a definite rejection. A retry of an old
      // claim cannot rule out a commit from the earlier attempt.
      if (!claim && failure === "rejected") storage.removeItem(CLOSET_IMPORT_STORAGE_KEY)
      // After a conflict, the receipt in the saved closet tells whose commit it was.
      const saved = failure === "conflict" && isCurrent() ? await readCloud() : null
      if (!saved) throw error
      result = saved
    }

    if (!isCurrent()) return current
    if (closetImportReceipt(result.updatedAt) === prepared.claim.receipt) {
      return { cloud: result, pending: !await clearAcknowledgedImport(prepared.claim) }
    }
    if (claim) return { cloud: result, pending: true }
    // Another device created this closet, and this import can no longer be saved.
    storage.removeItem(CLOSET_IMPORT_STORAGE_KEY)
    return { cloud: result, pending: false }
  })
}
