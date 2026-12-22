import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app"
import {
  getAuth,
  GoogleAuthProvider,
  type Auth,
} from "firebase/auth"
import { getFirestore, type Firestore } from "firebase/firestore"
import { getStorage, type FirebaseStorage } from "firebase/storage"

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
}

function hasRequiredConfig() {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.projectId &&
      firebaseConfig.storageBucket &&
      firebaseConfig.messagingSenderId &&
      firebaseConfig.appId
  )
}

export const isFirebaseConfigured = hasRequiredConfig()

export const firebaseApp: FirebaseApp | null = isFirebaseConfigured
  ? getApps().length > 0
    ? getApp()
    : initializeApp(firebaseConfig)
  : null

export const firebaseAuth: Auth | null = firebaseApp ? getAuth(firebaseApp) : null
export const firestoreDb: Firestore | null = firebaseApp ? getFirestore(firebaseApp) : null
export const firebaseStorage: FirebaseStorage | null = firebaseApp ? getStorage(firebaseApp) : null

export const googleAuthProvider = new GoogleAuthProvider()
googleAuthProvider.setCustomParameters({
  prompt: "select_account",
})

const SAFE_STORAGE_SEGMENT_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

export function getCurrentFirebaseUser() {
  return firebaseAuth?.currentUser ?? null
}

export async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  const currentUser = getCurrentFirebaseUser()
  if (!currentUser) return null

  return currentUser.getIdToken(forceRefresh)
}

export function buildWardrobeSourceImagePath(uid: string, itemId: string): string {
  const cleanUid = uid.trim()
  const cleanItemId = itemId.trim()

  if (!SAFE_STORAGE_SEGMENT_PATTERN.test(cleanUid)) {
    throw new Error("A valid signed-in user ID is required to upload wardrobe images.")
  }

  if (!SAFE_STORAGE_SEGMENT_PATTERN.test(cleanItemId)) {
    throw new Error("A valid item ID is required to upload wardrobe images.")
  }

  return `wardrobe-source-images/${cleanUid}/${cleanItemId}.jpg`
}

