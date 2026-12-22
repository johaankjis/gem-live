"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth"
import { doc, getDocFromServer, runTransaction, setDoc } from "firebase/firestore"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  canWriteCloudCloset,
  isCurrentIdentity,
  shouldImportLocalCloset,
  type BrowserIdentity,
  type ClosetRead,
} from "@/lib/client/closet-sync"
import {
  firebaseAuth,
  firestoreDb,
  googleAuthProvider,
  isFirebaseConfigured,
} from "@/lib/firebase/client"
import {
  clearCapturedMediaLocalStorage,
  CLOSET_STATE_STORAGE_KEY,
  LIVE_CAPTURE_STORAGE_KEY,
  mediaStorageKey,
  moveSignedOutMedia,
  safeGetStorageItem,
  safeRemoveStorageItem,
  safeSetStorageItem,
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
  clearLocalClosetState: () => void
  saveRecommendation: (recommendation: OutfitRecommendation, occasion: string) => Outfit
  markOutfitWorn: (outfitId: string, itemIds?: string[]) => void
  signInWithGoogle: () => Promise<void>
  signOut: () => Promise<void>
}

const ClosetCopilotContext = createContext<ClosetCopilotContextValue | null>(null)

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

function readLocalState(): PersistedState | null {
  try {
    const raw = safeGetStorageItem(CLOSET_STATE_STORAGE_KEY)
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

type AuthIdentity = BrowserIdentity & {
  generation: number
  user: AuthUser | null
}

export function ClosetCopilotProvider({ children }: { children: ReactNode }) {
  const [identity, setIdentity] = useState<AuthIdentity>()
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

      // Only a known signed-out session can hand its media to the next account.
      if (previous?.uid === null && uid !== null && moveSignedOutMedia(uid)) {
        toast({
          title: "Could not move all signed-out media",
          description: "Media that could not be saved for your account was kept in signed-out storage.",
        })
      }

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
    >
      {children}
    </ClosetIdentityProvider>
  )
}

function ClosetIdentityProvider({
  identity,
  getCurrentIdentity,
  children,
}: {
  identity: AuthIdentity | undefined
  getCurrentIdentity: () => AuthIdentity | undefined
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
  const loadedCloudState = useRef<{ items: ClothingItem[]; outfits: Outfit[] } | null>(null)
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
    if (!identity || !isIdentityCurrent()) return

    if (!uid) {
      const local = normalizeState(readLocalState())
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Read browser storage after auth is known.
      setItems(local.items)
      setOutfits(local.outfits)
      setLocalLoaded(true)
      return
    }

    let active = true
    const isCurrentRead = () => active && isIdentityCurrent()

    void (async () => {
      try {
        const ref = userStateDoc(uid)
        const snapshot = await getDocFromServer(ref)
        if (!isCurrentRead()) return

        const read: ClosetRead = { identity, outcome: snapshot.exists() ? "exists" : "missing" }
        let loaded = normalizeState((snapshot.data() as PersistedState | undefined) ?? null)
        if (firestoreDb && shouldImportLocalCloset(getCurrentIdentity(), read)) {
          // Recheck absence atomically in case another tab or device created the closet.
          loaded = await runTransaction(firestoreDb, async (transaction) => {
            if (!isCurrentRead()) throw new Error("Closet session changed")
            const latest = await transaction.get(ref)
            if (!isCurrentRead()) throw new Error("Closet session changed")
            if (latest.exists()) return normalizeState(latest.data() as PersistedState)

            const local = normalizeState(readLocalState())
            transaction.set(ref, removeUndefinedDeep({ ...local, updatedAt: new Date().toISOString() }))
            return local
          })
        }

        if (!isCurrentRead()) return
        loadedCloudState.current = loaded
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

    const payload: PersistedState = { items, outfits, updatedAt: new Date().toISOString() }
    if (uid) {
      if (loadedCloudState.current?.items === items && loadedCloudState.current.outfits === outfits) return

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

    const result = writeLocalState(payload)
    if (!result.ok && result.quotaExceeded) {
      toast({
        title: "Browser storage full",
        description: "Clear unused photos or captured media in Settings to keep saving locally.",
      })
    }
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
    // Scan & Add consumes the source capture after handing the item to the closet.
    if (!liveCapturesLoaded || !canEditCloset()) return
    setLiveCaptures((prevCaptures) => prevCaptures.filter((capture) => capture.id !== captureId))
  }, [canEditCloset, liveCapturesLoaded])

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
  }, [isIdentityCurrent, liveCapturesLoaded, uid])

  const clearLocalClosetState = useCallback(() => {
    if (user || !canEditCloset()) return
    setItems([])
    setOutfits([])
    safeRemoveStorageItem(CLOSET_STATE_STORAGE_KEY)
  }, [canEditCloset, user])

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
      isIdentityCurrent,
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
      isIdentityCurrent,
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

  return (
    <ClosetCopilotContext.Provider value={value}>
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
      {children}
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
