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

function readClaim(storage: StorageLike): ClosetImportClaim | null {
  const raw = storage.getItem(CLOSET_IMPORT_STORAGE_KEY)
  if (raw === null) return null
  const claim = JSON.parse(raw) as ClosetImportClaim | null
  if (
    typeof claim?.uid !== "string" ||
    typeof claim.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(claim.fingerprint) ||
    typeof claim.receipt !== "string" || !receiptPattern.test(claim.receipt)
  ) {
    throw new Error("Could not read the local wardrobe import claim")
  }
  return claim
}

async function fingerprintCloset(raw: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
}

export async function reconcileClosetImport<T>({
  uid, cloud, isCurrent, storage, withImportLock, withStorageLock, parseLocal, writeImport, isDefiniteFailure,
}: {
  uid: string
  cloud: CloudCloset<T> | null
  isCurrent: () => boolean
  storage: StorageLike
  withImportLock: RunWithLock
  withStorageLock: RunWithLock
  parseLocal: (raw: string) => T | null
  writeImport: (local: T, receipt: string) => Promise<CloudCloset<T>>
  isDefiniteFailure: (error: unknown) => boolean
}): Promise<{ cloud: CloudCloset<T> | null; pending: boolean }> {
  const current = { cloud, pending: false }
  if (!isCurrent()) return current
  const existingClaim = readClaim(storage)
  if (!existingClaim && (cloud || storage.getItem(CLOSET_STATE_STORAGE_KEY) === null)) return current
  if (existingClaim && existingClaim.uid !== uid) return { cloud, pending: true }

  return withImportLock(async () => {
    if (!isCurrent()) return current
    const claim = readClaim(storage)
    if (claim && claim.uid !== uid) return { cloud, pending: true }

    const clearAcknowledgedImport = (acknowledged: ClosetImportClaim) => withStorageLock(async () => {
      if (!isCurrent()) return
      const raw = storage.getItem(CLOSET_STATE_STORAGE_KEY)
      const matches = raw !== null && await fingerprintCloset(raw) === acknowledged.fingerprint
      if (!isCurrent()) return
      if (matches && storage.getItem(CLOSET_STATE_STORAGE_KEY) === raw) {
        storage.removeItem(CLOSET_STATE_STORAGE_KEY)
      }
      storage.removeItem(CLOSET_IMPORT_STORAGE_KEY)
    })

    if (cloud) {
      if (!claim) return current
      if (closetImportReceipt(cloud.updatedAt) !== claim.receipt) return { cloud, pending: true }
      await clearAcknowledgedImport(claim)
      return current
    }

    const prepared = await withStorageLock(async () => {
      const raw = storage.getItem(CLOSET_STATE_STORAGE_KEY)
      const local = raw === null ? null : parseLocal(raw)
      if (raw === null || local === null) return null

      const fingerprint = await fingerprintCloset(raw)
      if (!isCurrent() || storage.getItem(CLOSET_STATE_STORAGE_KEY) !== raw) return null
      if (claim) return claim.fingerprint === fingerprint ? { claim, local } : null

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
      // Release a new claim only for a definite rejection. A retry of an old
      // claim cannot rule out a commit from the earlier attempt.
      if (!claim && isDefiniteFailure(error)) storage.removeItem(CLOSET_IMPORT_STORAGE_KEY)
      throw error
    }

    if (!isCurrent()) return current
    if (closetImportReceipt(result.updatedAt) === prepared.claim.receipt) {
      await clearAcknowledgedImport(prepared.claim)
    } else if (!claim) {
      // This transaction observed a different closet before attempting its write.
      storage.removeItem(CLOSET_IMPORT_STORAGE_KEY)
    } else {
      return { cloud: result, pending: true }
    }
    return { cloud: result, pending: false }
  })
}
