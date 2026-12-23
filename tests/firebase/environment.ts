import { setLogLevel } from "firebase/firestore"
import {
  initializeTestEnvironment,
  type RulesTestContext,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing"

// Expected denials would otherwise be logged as gRPC warnings.
setLogLevel("error")

export const PROJECT_ID = "demo-gem-live"
export const OWNER = "owner-user"
export const OTHER = "other-user"

export type Firestore = ReturnType<RulesTestContext["firestore"]>
export type Storage = ReturnType<RulesTestContext["storage"]>

/**
 * Connects to emulators started by `firebase emulators:exec`. Rules are not passed
 * here, so the tests exercise the files that firebase.json actually points at.
 */
export async function connectToEmulators(): Promise<RulesTestEnvironment> {
  if (!process.env.FIREBASE_EMULATOR_HUB) {
    throw new Error("Run these tests through `firebase emulators:exec`. See docs/firebase-security.md.")
  }
  if (process.env.GCLOUD_PROJECT !== PROJECT_ID) {
    throw new Error(`Run these tests with --project ${PROJECT_ID}.`)
  }
  return initializeTestEnvironment({ projectId: PROJECT_ID })
}
