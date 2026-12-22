import assert from "node:assert/strict"
import { test } from "node:test"
import { deleteApp, initializeApp } from "firebase-admin/app"
import { getAuth } from "firebase-admin/auth"
import { requireUser } from "@/lib/server/security/firebase"
import { request, setEnv } from "./fixtures"

test("Admin verifies the bearer with revocation checks and only the verified UID is trusted", async (t) => {
  const projectId = "demo-wardrobe"
  setEnv(t, "FIREBASE_ADMIN_PROJECT_ID", projectId)
  const app = initializeApp({
    projectId,
    credential: { async getAccessToken() { throw new Error("unexpected credential lookup") } },
  }, "gem-live-server")
  t.after(() => deleteApp(app))
  const verify = t.mock.method(getAuth(app), "verifyIdToken", async () => ({ uid: "verified-owner" }))
  const unsigned = request({ uid: "alice" }, null, "")
  assert.equal(await requireUser(request({ uid: "alice" }), true), "verified-owner")
  assert.deepEqual(verify.mock.calls[0].arguments, ["alice", true])
  const queryOnly = new Request("http://localhost/?token=alice")
  for (const req of [unsigned, queryOnly, request(undefined, "two values")]) {
    await assert.rejects(requireUser(req, true), { status: 401 })
  }
  assert.equal(verify.mock.callCount(), 1)
  for (const code of ["auth/id-token-expired", "auth/id-token-revoked", "auth/user-disabled"]) {
    verify.mock.mockImplementationOnce(async () => { throw Object.assign(new Error(), { code }) })
    await assert.rejects(requireUser(request(), true), { status: 401 })
  }
  verify.mock.mockImplementationOnce(async () => { throw new Error("service offline") })
  await assert.rejects(requireUser(request(), true), { status: 503 })
})
