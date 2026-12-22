import { applicationDefault, getApps, initializeApp } from "firebase-admin/app"
import { getAuth } from "firebase-admin/auth"
import { getFirestore } from "firebase-admin/firestore"
import { ApiError } from "./http"

function adminApp() {
  const projectId = process.env.FIREBASE_ADMIN_PROJECT_ID?.trim()
  if (!projectId) throw new ApiError(503)
  const name = "gem-live-server"
  const app = getApps().find((candidate) => candidate.name === name)
  if (app && app.options.projectId !== projectId) throw new ApiError(503)
  return app ?? initializeApp({ projectId, credential: applicationDefault() }, name)
}

export const firebase = {
  async verify(token: string) {
    const claims = await getAuth(adminApp()).verifyIdToken(token, true)
    return claims.uid
  },
  database() {
    return getFirestore(adminApp())
  },
}

const invalidIdentityCodes = new Set([
  "auth/argument-error", "auth/invalid-id-token", "auth/id-token-expired",
  "auth/id-token-revoked", "auth/user-disabled", "auth/user-not-found",
])

export async function requireUser(request: Request, configured: boolean) {
  const header = request.headers.get("authorization") ?? ""
  const match = header.length <= 8192 && /^Bearer ([\w.~-]+)$/i.exec(header)
  if (!match) throw new ApiError(401)
  if (!configured || !process.env.FIREBASE_ADMIN_PROJECT_ID?.trim()) throw new ApiError(503)

  try {
    const uid = await firebase.verify(match[1])
    if (!uid || uid.length > 128) throw new ApiError(401)
    return uid
  } catch (error) {
    if (error instanceof ApiError) throw error
    const code = (error as { code?: string } | null)?.code
    throw new ApiError(code && invalidIdentityCodes.has(code) ? 401 : 503)
  }
}

export function geminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY?.trim())
}

// Only the two routes with a local implementation allow anonymous requests.
export async function optionalGeminiUser(request: Request) {
  if (!request.headers.has("authorization") || !geminiConfigured() ||
      !process.env.FIREBASE_ADMIN_PROJECT_ID?.trim()) return null
  return requireUser(request, true)
}
