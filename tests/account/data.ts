import { randomUUID } from "node:crypto"
import { EMULATOR_ORIGIN, PROJECT_ID } from "./environment"

// Written out rather than imported from lib/, so that renaming a key, which would
// orphan what people already have in their browsers, fails this suite.
export const CLOSET = "closet-copilot-state-v1"
export const LIVE = "closet-copilot-live-captures-v1"
export const BODY_PHOTOS = "body-scan:capture-assets"
export const BODY_TASK = "body-scan:task"
export const LIVE_BODY_PHOTOS = "live-body-scan:capture-assets"
export const LIVE_BODY_TASK = "live-body-scan:task"
export const MEDIA_KEYS = [LIVE, BODY_PHOTOS, BODY_TASK, LIVE_BODY_PHOTOS, LIVE_BODY_TASK]

export const scoped = (key: string, uid: string) => `${key}:uid:${uid}`

/** A new account per test, so tests share neither cloud documents nor storage keys. */
export const newAccount = (label: string) => `${label}-${randomUUID().slice(0, 8)}`
export const emailOf = (uid: string) => `${uid}@example.test`

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lR0AAAAASUVORK5CYII=",
  "base64"
)
const dataUrl = `data:image/png;base64,${png.toString("base64")}`

export const photoFile = (name = "synthetic-photo.png") => ({ name, mimeType: "image/png", buffer: png })

export const garment = (name: string) => ({
  id: name.toLowerCase().replaceAll(" ", "-"),
  name,
  category: "Tops",
  colors: [],
  material: "Cotton",
  warmth: 5,
  formality: 5,
  tags: [],
  wearCount: 0,
  lastWorn: "2026-01-01",
  image: dataUrl,
  sourceImage: { kind: "data-url", url: dataUrl },
  season: "All",
  createdAt: "2026-01-01T00:00:00.000Z",
})

export const wardrobe = (...names: string[]) => ({
  items: names.map(garment),
  outfits: [],
  updatedAt: "2026-01-01T00:00:00.000Z",
})

export const photo = (fileName: string) => ({ dataUrl, fileName, source: "upload" })
export const task = (taskId: string, extra: Record<string, string> = {}) => ({
  provider: "fal",
  taskId,
  status: "failed",
  ...extra,
})
export const liveCaptures = (...ids: string[]) => ({
  liveCaptures: ids.map((id) => ({
    id,
    imageDataUrl: dataUrl,
    source: "live-vision",
    createdAt: "2026-01-01T00:00:00.000Z",
  })),
})

/** One recognisable value for each of the five captured media keys. */
export const mediaSet = (label: string): Record<string, unknown> => ({
  [LIVE]: liveCaptures(`${label}-live`),
  [BODY_PHOTOS]: { front: photo(`${label}-front.png`) },
  [BODY_TASK]: task(`${label}-body-task`),
  [LIVE_BODY_PHOTOS]: { front: photo(`${label}-live-body.png`) },
  [LIVE_BODY_TASK]: task(`${label}-live-task`),
})

export const scopedMediaSet = (label: string, uid: string) =>
  Object.fromEntries(Object.entries(mediaSet(label)).map(([key, value]) => [scoped(key, uid), value]))

type FirestoreValue = {
  stringValue?: string
  integerValue?: string
  arrayValue?: { values?: FirestoreValue[] }
  mapValue?: { fields: Record<string, FirestoreValue> }
}

function toValue(value: unknown): FirestoreValue {
  if (Array.isArray(value)) return { arrayValue: { values: value.map(toValue) } }
  if (value && typeof value === "object") return { mapValue: { fields: toFields(value) } }
  return typeof value === "number" ? { integerValue: String(value) } : { stringValue: String(value) }
}

const toFields = (data: object) =>
  Object.fromEntries(Object.entries(data).map(([key, value]) => [key, toValue(value)]))

// The emulator's "owner" token bypasses rules, as the Admin SDK does. Only seeding
// and checking use it; everything the app sends is judged by firestore.rules.
async function closetRequest(uid: string, init: RequestInit = {}) {
  const url = `${EMULATOR_ORIGIN}/v1/projects/${PROJECT_ID}/databases/(default)/documents/users/${uid}/private/closetState`
  const response = await fetch(url, {
    ...init,
    headers: { authorization: "Bearer owner", "content-type": "application/json" },
  })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Firestore emulator ${response.status}: ${await response.text()}`)
  return (await response.json()) as { fields: Record<string, FirestoreValue> }
}

export async function seedCloudCloset(uid: string, ...names: string[]) {
  await closetRequest(uid, { method: "PATCH", body: JSON.stringify({ fields: toFields(wardrobe(...names)) }) })
}

/** Garment names in the account's cloud closet, or null when it has no document. */
export async function cloudCloset(uid: string): Promise<string[] | null> {
  const doc = await closetRequest(uid)
  if (!doc) return null
  return (doc.fields.items?.arrayValue?.values ?? []).map((item) => item.mapValue?.fields.name.stringValue ?? "")
}
