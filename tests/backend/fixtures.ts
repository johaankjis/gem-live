import type { TestContext } from "node:test"
import { firebase } from "@/lib/server/security/firebase"

export function request(body?: unknown, token: string | null = "alice", query = "") {
  return new Request(`http://localhost/api/test${query}`, {
    method: query ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  })
}

export function setEnv(t: TestContext, key: string, value?: string) {
  const previous = process.env[key]
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
  t.after(() => {
    if (previous === undefined) delete process.env[key]
    else process.env[key] = previous
  })
}

type RecordData = Record<string, unknown>

// Represent Firestore create preconditions and serialize transactions, including
// staged writes. No Firebase app, network or real credentials are needed.
export function mockAdmin(t: TestContext) {
  setEnv(t, "FIREBASE_ADMIN_PROJECT_ID", "demo-wardrobe")
  const verify = t.mock.method(firebase, "verify", async (token: string) => {
    if (token === "alice" || token === "bob") return token
    throw Object.assign(new Error("private detail"), { code: "auth/invalid-id-token" })
  })
  const docs = new Map<string, RecordData>()
  const doc = (path: string) => ({
    path,
    async create(value: RecordData) {
      if (docs.has(path)) throw new Error("already exists")
      docs.set(path, value)
    },
  })
  type Ref = ReturnType<typeof doc>
  const transaction = (writes: Map<string, RecordData>) => ({
    async get(ref: Ref) {
      return { get: (key: string) => docs.get(ref.path)?.[key], data: () => docs.get(ref.path) }
    },
    set(ref: Ref, data: RecordData) {
      writes.set(ref.path, data)
    },
  })
  let queue = Promise.resolve()
  const db = {
    doc,
    runTransaction(callback: (tx: ReturnType<typeof transaction>) => Promise<void>) {
      const result = queue.then(async () => {
        const writes = new Map<string, RecordData>()
        await callback(transaction(writes))
        for (const [path, value] of writes) docs.set(path, value)
      })
      queue = result.catch(() => {})
      return result
    },
  }
  const database = t.mock.method(firebase, "database", () => db)
  return { verify, database, docs }
}

export const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
