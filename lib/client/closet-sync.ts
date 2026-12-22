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
