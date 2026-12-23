"use client"

import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { usePathname } from "next/navigation"
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth"
import { doc, getDocFromServer, runTransaction, setDoc } from "firebase/firestore"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { SignedOutMediaPrompt } from "@/components/providers/signed-out-media-prompt"
import {
  canWriteCloudCloset,
  closetImportReceipt,
  closetUpdatedAt,
  discardLocalCloset,
  isCurrentIdentity,
  reconcileClosetImport,
  shouldImportLocalCloset,
  type BrowserIdentity,
  type ClosetRead,
  type ImportFailure,
} from "@/lib/client/closet-sync"
import {
  firebaseAuth,
  firestoreDb,
  googleAuthProvider,
  isFirebaseConfigured,
} from "@/lib/firebase/client"
import {
  BODY_SCAN_CAPTURE_STORAGE_KEY,
  BODY_SCAN_TASK_STORAGE_KEY,
  clearCapturedMediaLocalStorage,
  CLOSET_STATE_STORAGE_KEY,
  deleteSignedOutMedia,
  hasSignedOutMedia,
  LIVE_BODY_SCAN_CAPTURE_STORAGE_KEY,
  LIVE_BODY_SCAN_TASK_STORAGE_KEY,
  LIVE_CAPTURE_STORAGE_KEY,
  mediaStorageKey,
  moveSignedOutMedia,
  safeGetStorageItem,
  safeRemoveStorageItem,
  safeSetStorageItem,
  shouldPromptForSignedOutMedia,
  signedOutMediaDismissalKey,
} from "@/lib/client/media-storage"
import {
  normalizeClothingItem,
  type ClothingItem,
  type LiveCapture,
  type Outfit,
} from "@/lib/data"
import {
  calculateStyleScore,
  generateWardrobeGaps,
  recommendationToOutfit,
  type OutfitRecommendation,
  type WeatherSnapshot,
} from "@/lib/wardrobe-intelligence"
import { toast } from "@/hooks/use-toast"

const DEMO_ITEM_IDS = new Set(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"])
const DEMO_OUTFIT_IDS = new Set(["o1", "o2", "o3", "o4"])

const DEFAULT_WEATHER: WeatherSnapshot = {
  city: "Local",
  temperatureF: 0,
  condition: "Unavailable",
  windMph: 0,
}

type PersistedState = {
  items?: ClothingItem[]
  outfits?: Outfit[]
  updatedAt?: string
}

type PersistedLiveCaptureState = {
  liveCaptures?: LiveCapture[]
  updatedAt?: string
}

function removeUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((entry) => removeUndefinedDeep(entry)) as T
  }

  if (value && typeof value === "object") {
    const entries = Object.entries(value).flatMap(([key, entry]) =>
      entry === undefined ? [] : [[key, removeUndefinedDeep(entry)]]
    )
    return Object.fromEntries(entries) as T
  }

  return value
}

export type AuthUser = {
  uid: string
  displayName: string | null
  email: string | null
  photoURL: string | null
}

type ItemUpdate = Partial<ClothingItem> | ((item: ClothingItem) => Partial<ClothingItem> | null)

type ClosetCopilotContextValue = {
  items: ClothingItem[]
  outfits: Outfit[]
  liveCaptures: LiveCapture[]
  weather: WeatherSnapshot
  wardrobeGaps: ReturnType<typeof generateWardrobeGaps>
  styleScore: number
  user: AuthUser | null
  authReady: boolean
  isIdentityCurrent: () => boolean
  canEditCloset: () => boolean
  storageHydrated: boolean
  isSyncing: boolean
  isFirebaseConfigured: boolean
  addItems: (incomingItems: ClothingItem[]) => void
  updateItem: (itemId: string, update: ItemUpdate) => void
  removeItem: (itemId: string) => void
  addLiveCapture: (capture: LiveCapture) => void
  removeLiveCapture: (captureId: string) => void
  clearLiveCaptures: (captureIds?: string[]) => void
  clearAllCapturedMedia: () => void
  clearLocalClosetState: () => Promise<boolean>
  saveRecommendation: (recommendation: OutfitRecommendation, occasion: string) => Outfit
  markOutfitWorn: (outfitId: string, itemIds?: string[]) => void
  signInWithGoogle: () => Promise<void>
  signOut: () => Promise<void>
}

const ClosetCopilotContext = createContext<ClosetCopilotContextValue | null>(null)
const ClosetNoticesContext = createContext<ReactNode>(null)

function areSameOutfit(a: Outfit, b: Outfit) {
  if (a.occasion !== b.occasion || a.items.length !== b.items.length) return false
  return a.items.every((id, idx) => id === b.items[idx])
}

function toAuthUser(user: User | null): AuthUser | null {
  if (!user) return null
  return {
    uid: user.uid,
    displayName: user.displayName,
    email: user.email,
    photoURL: user.photoURL,
  }
}

function parseLocalState(raw: string | null): PersistedState | null {
  try {
    if (!raw) return null
    return JSON.parse(raw) as PersistedState
  } catch {
    return null
  }
}

function writeLocalState(state: PersistedState) {
  return safeSetStorageItem(CLOSET_STATE_STORAGE_KEY, JSON.stringify(state))
}

function readLiveCaptureState(key: string): PersistedLiveCaptureState | null {
  try {
    const raw = safeGetStorageItem(key)
    if (!raw) return null
    return JSON.parse(raw) as PersistedLiveCaptureState
  } catch {
    return null
  }
}

function writeLiveCaptureState(key: string, state: PersistedLiveCaptureState) {
  return safeSetStorageItem(key, JSON.stringify(state))
}

function isDemoItem(item: ClothingItem) {
  return DEMO_ITEM_IDS.has(item.id) || item.image.startsWith("/placeholder-")
}

function isDemoOutfit(outfit: Outfit) {
  return DEMO_OUTFIT_IDS.has(outfit.id)
}

function normalizeLiveCapture(entry: LiveCapture): LiveCapture | null {
  if (!entry?.id || !entry?.imageDataUrl || !entry?.createdAt) return null

  return {
    id: entry.id,
    createdAt: entry.createdAt,
    imageDataUrl: entry.imageDataUrl,
    source: "live-vision",
    sessionId: entry.sessionId,
  }
}

function normalizeState(source: PersistedState | null): { items: ClothingItem[]; outfits: Outfit[] } {
  const items = (Array.isArray(source?.items) ? source.items : [])
    .filter((item) => !isDemoItem(item))
    .map(normalizeClothingItem)
  const itemIds = new Set(items.map((item) => item.id))
  const outfits = (Array.isArray(source?.outfits) ? source.outfits : [])
    .filter((outfit) => !isDemoOutfit(outfit))
    .map((outfit) => ({
      ...outfit,
      items: outfit.items.filter((itemId) => itemIds.has(itemId)),
    }))
    .filter((outfit) => outfit.items.length > 0)

  return { items, outfits }
}

function normalizeLiveCaptureState(source: PersistedLiveCaptureState | null): LiveCapture[] {
  return (Array.isArray(source?.liveCaptures) ? source.liveCaptures : [])
    .map(normalizeLiveCapture)
    .filter((entry): entry is LiveCapture => Boolean(entry))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
}

function userStateDoc(uid: string) {
  if (!firestoreDb) throw new Error("Firestore is not initialized")
  return doc(firestoreDb, "users", uid, "private", "closetState")
}

function withLocalClosetLock<T>(task: () => T | Promise<T>): Promise<T> {
  return navigator.locks
    ? navigator.locks.request(CLOSET_STATE_STORAGE_KEY, task)
    : Promise.resolve(task())
}

function withClosetImportLock<T>(task: () => T | Promise<T>): Promise<T> {
  if (!navigator.locks) throw new Error("This browser cannot coordinate wardrobe imports")
  return navigator.locks.request("closet-copilot-import", task)
}

function classifyImportFailure(error: unknown): ImportFailure {
  const code = error instanceof Error && "code" in error ? error.code : undefined
  if (code === "invalid-argument" || code === "permission-denied" || code === "unauthenticated") return "rejected"
  if (code === "aborted" || code === "already-exists" || code === "failed-precondition") return "conflict"
  return "unknown"
}

function mediaSessionStorage() {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

type AuthIdentity = BrowserIdentity & {
  generation: number
  user: AuthUser | null
}

export function ClosetCopilotProvider({ children }: { children: ReactNode }) {
  const [identity, setIdentity] = useState<AuthIdentity>()
  const [dismissedMedia] = useState(() => new Set<string>())
  const currentIdentity = useRef<AuthIdentity | undefined>(undefined)

  useEffect(() => {
    let active = true

    const applyIdentity = (firebaseUser: User | null) => {
      const uid = firebaseUser?.uid ?? null
      if (!active || uid !== (firebaseAuth?.currentUser?.uid ?? null)) return

      const previous = currentIdentity.current
      if (previous?.uid === uid) return

      const next = { uid, user: toAuthUser(firebaseUser), generation: (previous?.generation ?? -1) + 1 }
      currentIdentity.current = next

      setIdentity(next)
    }

    const unsubscribe = firebaseAuth
      ? onAuthStateChanged(firebaseAuth, applyIdentity)
      : undefined
    if (!firebaseAuth) applyIdentity(null)

    return () => {
      active = false
      currentIdentity.current = undefined
      unsubscribe?.()
    }
  }, [])

  const getCurrentIdentity = useCallback(() => {
    const current = currentIdentity.current
    return current?.uid === (firebaseAuth?.currentUser?.uid ?? null) ? current : undefined
  }, [])

  // Reset mounted pages and their temporary state on every account transition.
  return (
    <ClosetIdentityProvider
      key={identity?.generation ?? (firebaseAuth ? -1 : 0)}
      identity={identity}
      getCurrentIdentity={getCurrentIdentity}
      dismissedMedia={dismissedMedia}
    >
      {children}
    </ClosetIdentityProvider>
  )
}

function ClosetIdentityProvider({
  identity,
  getCurrentIdentity,
  dismissedMedia,
  children,
}: {
  identity: AuthIdentity | undefined
  getCurrentIdentity: () => AuthIdentity | undefined
  dismissedMedia: Set<string>
  children: ReactNode
}) {
  const [items, setItems] = useState<ClothingItem[]>([])
  const [outfits, setOutfits] = useState<Outfit[]>([])
  const [liveCaptures, setLiveCaptures] = useState<LiveCapture[]>([])
  const [weather] = useState<WeatherSnapshot>(DEFAULT_WEATHER)
  const [localLoaded, setLocalLoaded] = useState(false)
  const [liveCapturesLoaded, setLiveCapturesLoaded] = useState(false)
  const [cloudRead, setCloudRead] = useState<ClosetRead | null>(null)
  const [readAttempt, setReadAttempt] = useState(0)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [importPending, setImportPending] = useState(false)
  const [showMediaPrompt, setShowMediaPrompt] = useState(false)
  const [mediaStatus, setMediaStatus] = useState("")
  const [pageGeneration, setPageGeneration] = useState(0)
  const currentPageGeneration = useRef(0)
  const loadedCloudState = useRef<{ items: ClothingItem[]; outfits: Outfit[] } | null>(null)
  const importReceipt = useRef<string | undefined>(undefined)
  const localState = useRef<{ raw: string | null; items: ClothingItem[]; outfits: Outfit[] } | null>(null)
  const localRevision = useRef(0)
  const pathname = usePathname()
  const user = identity?.user ?? null
  const uid = user?.uid ?? null
  const authReady = identity !== undefined
  const liveCaptureKey = mediaStorageKey(LIVE_CAPTURE_STORAGE_KEY, uid)
  const hydrated = user ? cloudRead !== null : localLoaded
  const isSyncing = Boolean(user && !cloudRead)
  const isIdentityCurrent = useCallback(
    () => Boolean(identity && isCurrentIdentity(getCurrentIdentity(), identity)),
    [getCurrentIdentity, identity]
  )
  const isPageIdentityCurrent = useCallback(
    () => currentPageGeneration.current === pageGeneration && isIdentityCurrent(),
    [isIdentityCurrent, pageGeneration]
  )
  const canEditCloset = useCallback(
    () => user ? canWriteCloudCloset(getCurrentIdentity(), cloudRead) : localLoaded && isIdentityCurrent(),
    [cloudRead, getCurrentIdentity, isIdentityCurrent, localLoaded, user]
  )

  useEffect(() => {
    if (!identity || !isIdentityCurrent()) return
    const captures = normalizeLiveCaptureState(readLiveCaptureState(liveCaptureKey))
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Read browser storage after auth is known.
    setLiveCaptures(captures)
    setLiveCapturesLoaded(true)
  }, [identity, isIdentityCurrent, liveCaptureKey])

  useEffect(() => {
    if (!uid || !isIdentityCurrent() || dismissedMedia.has(uid)) return
    const refreshPrompt = () => {
      if (isIdentityCurrent()) setShowMediaPrompt(shouldPromptForSignedOutMedia(uid, undefined, mediaSessionStorage()))
    }
    refreshPrompt()
    window.addEventListener("storage", refreshPrompt)
    return () => window.removeEventListener("storage", refreshPrompt)
  }, [dismissedMedia, isIdentityCurrent, uid])

  useEffect(() => {
    if (!identity || !isIdentityCurrent()) return

    if (!uid) {
      const loadLocal = () => {
        const raw = safeGetStorageItem(CLOSET_STATE_STORAGE_KEY)
        const local = normalizeState(parseLocalState(raw))
        localRevision.current += 1
        localState.current = { raw, ...local }
        setItems(local.items)
        setOutfits(local.outfits)
        setLocalLoaded(true)
      }
      loadLocal()
      if (!isFirebaseConfigured) return
      const refreshLocal = (event: StorageEvent) => {
        if (isIdentityCurrent() && (event.key === CLOSET_STATE_STORAGE_KEY || event.key === null)) loadLocal()
      }
      window.addEventListener("storage", refreshLocal)
      return () => window.removeEventListener("storage", refreshLocal)
    }

    let active = true
    const isCurrentRead = () => active && isIdentityCurrent()

    void (async () => {
      try {
        const ref = userStateDoc(uid)
        const readCloud = async () => {
          const data = (await getDocFromServer(ref)).data() as PersistedState | undefined
          return data ? { state: normalizeState(data), updatedAt: data.updatedAt } : null
        }
        const cloud = await readCloud()
        if (!isCurrentRead()) return

        const read: ClosetRead = { identity, outcome: cloud ? "exists" : "missing" }
        const database = firestoreDb
        const result = await reconcileClosetImport({
          uid,
          cloud,
          readCloud,
          isCurrent: isCurrentRead,
          storage: window.localStorage,
          withImportLock: withClosetImportLock,
          withStorageLock: withLocalClosetLock,
          parseLocal: (raw) => {
            const local = normalizeState(parseLocalState(raw))
            return local.items.length || local.outfits.length ? local : null
          },
          classifyFailure: classifyImportFailure,
          writeImport: (local, receipt) => {
            if (!database || !isCurrentRead() || !shouldImportLocalCloset(getCurrentIdentity(), read)) {
              throw new Error("Closet session changed")
            }
            // With one attempt, a rejection cannot conceal an earlier ambiguous
            // commit. The existing sync retry takes a fresh read.
            return runTransaction(database, async (transaction) => {
              if (!isCurrentRead()) throw new Error("Closet session changed")
              const latest = await transaction.get(ref)
              if (!isCurrentRead()) throw new Error("Closet session changed")
              if (latest.exists()) {
                const saved = latest.data() as PersistedState
                return { state: normalizeState(saved), updatedAt: saved.updatedAt }
              }

              const updatedAt = closetUpdatedAt(receipt)
              transaction.set(ref, removeUndefinedDeep({ ...local, updatedAt }))
              return { state: local, updatedAt }
            }, { maxAttempts: 1 })
          },
        })

        if (!isCurrentRead()) return
        const loaded = result.cloud?.state ?? normalizeState(null)
        importReceipt.current = closetImportReceipt(result.cloud?.updatedAt)
        loadedCloudState.current = loaded
        setImportPending(result.pending)
        setItems(loaded.items)
        setOutfits(loaded.outfits)
        setCloudRead(read)
      } catch {
        if (isCurrentRead()) setCloudRead({ identity, outcome: "failed" })
      }
    })()

    return () => {
      active = false
    }
  }, [getCurrentIdentity, identity, isIdentityCurrent, readAttempt, uid])

  const retryClosetRead = () => {
    if (!isIdentityCurrent() || cloudRead?.outcome !== "failed") return
    setCloudRead(null)
    setReadAttempt((attempt) => attempt + 1)
  }

  useEffect(() => {
    if (!isIdentityCurrent()) return
    if (uid && !canWriteCloudCloset(getCurrentIdentity(), cloudRead)) return
    if (!uid && !localLoaded) return

    if (uid) {
      if (loadedCloudState.current?.items === items && loadedCloudState.current.outfits === outfits) return

      const payload: PersistedState = { items, outfits, updatedAt: closetUpdatedAt(importReceipt.current) }
      let active = true
      void setDoc(userStateDoc(uid), removeUndefinedDeep(payload), { merge: true })
        .then(() => {
          if (active && isIdentityCurrent()) setSaveError(null)
        })
        .catch(() => {
          if (active && isIdentityCurrent()) setSaveError("Could not save your latest closet edits to Firestore.")
        })
      return () => {
        active = false
      }
    }

    const revision = localRevision.current
    const saveLocal = () => {
      if (!isIdentityCurrent() || localRevision.current !== revision) return
      const previous = localState.current
      if (isFirebaseConfigured && previous) {
        // Hydrating the signed-out view must leave the claimed value intact.
        if (items === previous.items && outfits === previous.outfits) return
        const raw = safeGetStorageItem(CLOSET_STATE_STORAGE_KEY)
        if (raw !== previous.raw) {
          const latest = normalizeState(parseLocalState(raw))
          localRevision.current += 1
          localState.current = { raw, ...latest }
          setItems(latest.items)
          setOutfits(latest.outfits)
          toast({ title: "The local wardrobe changed", description: "The latest saved wardrobe is shown." })
          return
        }
      }
      const payload: PersistedState = { items, outfits, updatedAt: closetUpdatedAt() }
      const result = writeLocalState(payload)
      if (result.ok) localState.current = { raw: JSON.stringify(payload), items, outfits }
      if (!result.ok && result.quotaExceeded) {
        toast({
          title: "Browser storage full",
          description: "Clear unused photos or captured media in Settings to keep saving locally.",
        })
      }
    }
    if (isFirebaseConfigured) void withLocalClosetLock(saveLocal)
    else saveLocal()
  }, [cloudRead, getCurrentIdentity, isIdentityCurrent, items, localLoaded, outfits, uid])

  useEffect(() => {
    if (!liveCapturesLoaded || !isIdentityCurrent()) return

    if (uid && liveCaptures.length === 0) {
      safeRemoveStorageItem(liveCaptureKey)
      return
    }

    const result = writeLiveCaptureState(liveCaptureKey, {
      liveCaptures,
      updatedAt: new Date().toISOString(),
    })
    if (!result.ok && result.quotaExceeded) {
      toast({
        title: "Browser storage full",
        description: "Clear older live captures before saving additional frames.",
      })
    }
  }, [isIdentityCurrent, liveCaptureKey, liveCaptures, liveCapturesLoaded, uid])

  const addItems = useCallback((incomingItems: ClothingItem[]) => {
    if (!canEditCloset()) return
    setItems((prevItems) => {
      const existingIds = new Set(prevItems.map((item) => item.id))
      const uniqueIncoming = incomingItems
        .map(normalizeClothingItem)
        .filter((item) => !existingIds.has(item.id))
      return [...uniqueIncoming, ...prevItems]
    })
  }, [canEditCloset])

  const updateItem = useCallback((itemId: string, update: ItemUpdate) => {
    if (!canEditCloset()) return
    setItems((prevItems) => {
      const index = prevItems.findIndex((item) => item.id === itemId)
      if (index === -1) return prevItems

      const item = prevItems[index]
      const updates = typeof update === "function" ? update(item) : update
      if (!updates) return prevItems

      const nextItems = [...prevItems]
      nextItems[index] = normalizeClothingItem({
        ...item,
        ...updates,
        sourceImage: updates.sourceImage ?? item.sourceImage,
        model3d: updates.model3d ?? item.model3d,
      })
      return nextItems
    })
  }, [canEditCloset])

  const removeItem = useCallback((itemId: string) => {
    if (!canEditCloset()) return
    setItems((prevItems) => prevItems.filter((item) => item.id !== itemId))
    setOutfits((prevOutfits) => prevOutfits.filter((outfit) => !outfit.items.includes(itemId)))
  }, [canEditCloset])

  const addLiveCapture = useCallback((capture: LiveCapture) => {
    if (!liveCapturesLoaded || !isIdentityCurrent()) return
    setLiveCaptures((prevCaptures) => {
      if (prevCaptures.some((entry) => entry.id === capture.id)) {
        return prevCaptures
      }

      const normalized = normalizeLiveCapture(capture)
      if (!normalized) return prevCaptures
      return [normalized, ...prevCaptures]
    })
  }, [isIdentityCurrent, liveCapturesLoaded])

  const removeLiveCapture = useCallback((captureId: string) => {
    if (!liveCapturesLoaded || !isIdentityCurrent()) return
    setLiveCaptures((prevCaptures) => prevCaptures.filter((capture) => capture.id !== captureId))
  }, [isIdentityCurrent, liveCapturesLoaded])

  const clearLiveCaptures = useCallback((captureIds?: string[]) => {
    if (!liveCapturesLoaded || !isIdentityCurrent()) return
    if (!captureIds || captureIds.length === 0) {
      setLiveCaptures([])
      return
    }

    const blockedIds = new Set(captureIds)
    setLiveCaptures((prevCaptures) => prevCaptures.filter((capture) => !blockedIds.has(capture.id)))
  }, [isIdentityCurrent, liveCapturesLoaded])

  const clearAllCapturedMedia = useCallback(() => {
    if (!liveCapturesLoaded || !isIdentityCurrent()) return
    setLiveCaptures([])
    clearCapturedMediaLocalStorage(uid)
    if (uid && !dismissedMedia.has(uid)) setShowMediaPrompt(hasSignedOutMedia())
  }, [dismissedMedia, isIdentityCurrent, liveCapturesLoaded, uid])

  const clearLocalClosetState = useCallback(async () => {
    if (user || !canEditCloset()) return false
    const clear = () => {
      if (!isIdentityCurrent()) return false
      if (isFirebaseConfigured) discardLocalCloset(window.localStorage)
      else safeRemoveStorageItem(CLOSET_STATE_STORAGE_KEY)
      const empty = normalizeState(null)
      localRevision.current += 1
      localState.current = { raw: null, ...empty }
      setItems(empty.items)
      setOutfits(empty.outfits)
      return true
    }
    try {
      return isFirebaseConfigured ? await withLocalClosetLock(clear) : clear()
    } catch {
      return false
    }
  }, [canEditCloset, isIdentityCurrent, user])

  const addSignedOutMedia = () => {
    if (!uid || !isIdentityCurrent()) return
    const result = moveSignedOutMedia(uid)
    if (result.moved.includes(LIVE_CAPTURE_STORAGE_KEY)) {
      setLiveCaptures(normalizeLiveCaptureState(readLiveCaptureState(liveCaptureKey)))
    }
    const refreshBodyScan = pathname === "/body-scan" && result.moved.some(
      (key) => key === BODY_SCAN_CAPTURE_STORAGE_KEY || key === BODY_SCAN_TASK_STORAGE_KEY
    )
    const refreshLiveBodyScan = pathname === "/live-vision" && result.moved.some(
      (key) => key === LIVE_BODY_SCAN_CAPTURE_STORAGE_KEY || key === LIVE_BODY_SCAN_TASK_STORAGE_KEY
    )
    if (refreshBodyScan || refreshLiveBodyScan) {
      // Rehydrate the mounted scan UI and invalidate its outstanding work.
      currentPageGeneration.current += 1
      setPageGeneration(currentPageGeneration.current)
    }
    const status = [
      result.failed ? "Some photos or scans could not be moved and were kept on this browser." : "",
      result.occupied ? "Some photos or scans were kept on this browser because your account already has that entry." : "",
    ].filter(Boolean).join(" ")
    setMediaStatus(status)
    setShowMediaPrompt(Boolean(status) || hasSignedOutMedia())
  }

  const dismissSignedOutMedia = () => {
    if (!uid || !isIdentityCurrent()) return
    dismissedMedia.add(uid)
    safeSetStorageItem(signedOutMediaDismissalKey(uid), "1", mediaSessionStorage())
    setShowMediaPrompt(false)
  }

  const removeSignedOutMedia = () => {
    if (!uid || !isIdentityCurrent()) return
    const deleted = deleteSignedOutMedia()
    setMediaStatus(deleted ? "" : "Some photos or scans could not be deleted from this browser.")
    setShowMediaPrompt(!deleted || hasSignedOutMedia())
  }

  const saveRecommendation = useCallback(
    (recommendation: OutfitRecommendation, occasion: string) => {
      const candidate = recommendationToOutfit(recommendation, occasion)
      if (!canEditCloset()) return candidate
      let resolved = candidate

      setOutfits((prevOutfits) => {
        const existing = prevOutfits.find((outfit) => areSameOutfit(outfit, candidate))
        if (existing) {
          resolved = existing
          return prevOutfits
        }

        resolved = candidate
        return [candidate, ...prevOutfits]
      })

      return resolved
    },
    [canEditCloset]
  )

  const markOutfitWorn = useCallback(
    (outfitId: string, itemIds?: string[]) => {
      if (!canEditCloset()) return
      const today = new Date().toISOString().slice(0, 10)
      const resolvedItemIds = itemIds ?? outfits.find((entry) => entry.id === outfitId)?.items ?? []
      const wornItemIds = new Set(resolvedItemIds)

      setOutfits((prevOutfits) => {
        const outfit = prevOutfits.find((entry) => entry.id === outfitId)
        if (!outfit) return prevOutfits

        return prevOutfits.map((entry) =>
          entry.id === outfitId
            ? {
                ...entry,
                lastWorn: today,
              }
            : entry
        )
      })

      setItems((prevItems) =>
        prevItems.map((item) =>
          wornItemIds.has(item.id)
            ? {
                ...item,
                wearCount: item.wearCount + 1,
                lastWorn: today,
              }
            : item
        )
      )
    },
    [canEditCloset, outfits]
  )

  const signInWithGoogle = useCallback(async () => {
    if (!isFirebaseConfigured || !firebaseAuth) {
      throw new Error("Firebase Auth is not configured")
    }

    await signInWithPopup(firebaseAuth, googleAuthProvider)
  }, [])

  const signOut = useCallback(async () => {
    if (!firebaseAuth) return
    await firebaseSignOut(firebaseAuth)
  }, [])

  const wardrobeGaps = useMemo(() => generateWardrobeGaps(items), [items])
  const styleScore = useMemo(() => calculateStyleScore(items), [items])

  const value = useMemo(
    () => ({
      items,
      outfits,
      liveCaptures,
      weather,
      wardrobeGaps,
      styleScore,
      user,
      authReady,
      storageHydrated: hydrated,
      isSyncing,
      isIdentityCurrent: isPageIdentityCurrent,
      canEditCloset,
      isFirebaseConfigured,
      addItems,
      updateItem,
      removeItem,
      addLiveCapture,
      removeLiveCapture,
      clearLiveCaptures,
      clearAllCapturedMedia,
      clearLocalClosetState,
      saveRecommendation,
      markOutfitWorn,
      signInWithGoogle,
      signOut,
    }),
    [
      items,
      outfits,
      liveCaptures,
      weather,
      wardrobeGaps,
      styleScore,
      user,
      authReady,
      hydrated,
      isSyncing,
      isPageIdentityCurrent,
      canEditCloset,
      addItems,
      updateItem,
      removeItem,
      addLiveCapture,
      removeLiveCapture,
      clearLiveCaptures,
      clearAllCapturedMedia,
      clearLocalClosetState,
      saveRecommendation,
      markOutfitWorn,
      signInWithGoogle,
      signOut,
    ]
  )

  const notices = (
    <>
      {cloudRead?.outcome === "failed" || saveError ? (
        <Alert variant="destructive" className="flex flex-wrap items-center justify-between gap-2 rounded-none">
          <AlertDescription>
            {cloudRead?.outcome === "failed"
              ? "Could not load your cloud closet. Closet edits are not saved while sync is paused."
              : saveError}
          </AlertDescription>
          {cloudRead?.outcome === "failed" ? (
            <Button size="sm" variant="outline" onClick={retryClosetRead}>Retry closet sync</Button>
          ) : null}
        </Alert>
      ) : null}
      {importPending ? (
        <Alert className="rounded-none">
          <AlertDescription>
            This browser holds a local wardrobe whose import into an account is not finished, so it was not
            added here. Sign out to use or export it, or to clear it in Settings.
          </AlertDescription>
        </Alert>
      ) : null}
    </>
  )

  return (
    <ClosetCopilotContext.Provider value={value}>
      {showMediaPrompt && uid ? (
        <SignedOutMediaPrompt
          onAdd={addSignedOutMedia}
          onDismiss={dismissSignedOutMedia}
          onDelete={removeSignedOutMedia}
          status={mediaStatus}
        />
      ) : null}
      <ClosetNoticesContext.Provider value={notices}>
        <Fragment key={pageGeneration}>{children}</Fragment>
      </ClosetNoticesContext.Provider>
    </ClosetCopilotContext.Provider>
  )
}

export function useClosetCopilot() {
  const context = useContext(ClosetCopilotContext)
  if (!context) {
    throw new Error("useClosetCopilot must be used inside ClosetCopilotProvider")
  }

  return context
}

/** Sync warnings, placed by the layout where the sidebar cannot cover them. */
export function ClosetNotices() {
  return useContext(ClosetNoticesContext)
}
