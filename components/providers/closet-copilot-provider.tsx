"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth"
import { doc, getDoc, setDoc } from "firebase/firestore"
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
  storageHydrated: boolean
  isSyncing: boolean
  syncError: string | null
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

function readLiveCaptureState(): PersistedLiveCaptureState | null {
  try {
    const raw = safeGetStorageItem(LIVE_CAPTURE_STORAGE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as PersistedLiveCaptureState
  } catch {
    return null
  }
}

function writeLiveCaptureState(state: PersistedLiveCaptureState) {
  return safeSetStorageItem(LIVE_CAPTURE_STORAGE_KEY, JSON.stringify(state))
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

export function ClosetCopilotProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ClothingItem[]>([])
  const [outfits, setOutfits] = useState<Outfit[]>([])
  const [liveCaptures, setLiveCaptures] = useState<LiveCapture[]>([])
  const [weather] = useState<WeatherSnapshot>(DEFAULT_WEATHER)
  const [hydrated, setHydrated] = useState(false)
  const [authReady, setAuthReady] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [user, setUser] = useState<AuthUser | null>(null)

  useEffect(() => {
    let active = true

    const applyState = (state: PersistedState | null) => {
      const normalized = normalizeState(state)
      setItems(normalized.items)
      setOutfits(normalized.outfits)
      setLiveCaptures(normalizeLiveCaptureState(readLiveCaptureState()))
    }

    if (!isFirebaseConfigured || !firebaseAuth) {
      applyState(readLocalState())
      if (active) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Read browser storage after hydration before marking persisted state safe to write.
        setAuthReady(true)
        setHydrated(true)
      }
      return () => {
        active = false
      }
    }

    const unsubscribe = onAuthStateChanged(firebaseAuth, (firebaseUser) => {
      void (async () => {
        if (!active) return

        setIsSyncing(true)
        setSyncError(null)
        setHydrated(false)
        setUser(toAuthUser(firebaseUser))

        try {
          if (firebaseUser && firestoreDb) {
            const snapshot = await getDoc(userStateDoc(firebaseUser.uid))

            if (snapshot.exists()) {
              applyState(snapshot.data() as PersistedState)
            } else {
              const local = readLocalState()
              const normalized = normalizeState(local)
              setItems(normalized.items)
              setOutfits(normalized.outfits)
              setLiveCaptures(normalizeLiveCaptureState(readLiveCaptureState()))

              await setDoc(
                userStateDoc(firebaseUser.uid),
                removeUndefinedDeep({
                  items: normalized.items,
                  outfits: normalized.outfits,
                  updatedAt: new Date().toISOString(),
                }),
                { merge: true }
              )
            }
          } else {
            applyState(readLocalState())
          }
        } catch {
          if (active) {
            setSyncError("Could not sync with Firestore. Using local browser state for now.")
          }
          applyState(readLocalState())
        } finally {
          if (active) {
            setAuthReady(true)
            setHydrated(true)
            setIsSyncing(false)
          }
        }
      })()
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!hydrated) return

    const payload: PersistedState = {
      items,
      outfits,
      updatedAt: new Date().toISOString(),
    }

    if (user && firestoreDb) {
      void setDoc(userStateDoc(user.uid), removeUndefinedDeep(payload), { merge: true })
        .then(() => {
          setSyncError(null)
        })
        .catch(() => {
          setSyncError("Could not save latest changes to Firestore.")
        })
      return
    }

    const result = writeLocalState(payload)
    if (!result.ok && result.quotaExceeded) {
      toast({
        title: "Browser storage full",
        description: "Clear unused photos or captured media in Settings to keep saving locally.",
      })
    }
  }, [items, outfits, hydrated, user])

  useEffect(() => {
    if (!hydrated) return

    const result = writeLiveCaptureState({
      liveCaptures,
      updatedAt: new Date().toISOString(),
    })
    if (!result.ok && result.quotaExceeded) {
      toast({
        title: "Browser storage full",
        description: "Clear older live captures before saving additional frames.",
      })
    }
  }, [liveCaptures, hydrated])

  const addItems = useCallback((incomingItems: ClothingItem[]) => {
    setItems((prevItems) => {
      const existingIds = new Set(prevItems.map((item) => item.id))
      const uniqueIncoming = incomingItems
        .map(normalizeClothingItem)
        .filter((item) => !existingIds.has(item.id))
      return [...uniqueIncoming, ...prevItems]
    })
  }, [])

  const updateItem = useCallback((itemId: string, update: ItemUpdate) => {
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
  }, [])

  const removeItem = useCallback((itemId: string) => {
    setItems((prevItems) => prevItems.filter((item) => item.id !== itemId))
    setOutfits((prevOutfits) => prevOutfits.filter((outfit) => !outfit.items.includes(itemId)))
  }, [])

  const addLiveCapture = useCallback((capture: LiveCapture) => {
    setLiveCaptures((prevCaptures) => {
      if (prevCaptures.some((entry) => entry.id === capture.id)) {
        return prevCaptures
      }

      const normalized = normalizeLiveCapture(capture)
      if (!normalized) return prevCaptures
      return [normalized, ...prevCaptures]
    })
  }, [])

  const removeLiveCapture = useCallback((captureId: string) => {
    setLiveCaptures((prevCaptures) => prevCaptures.filter((capture) => capture.id !== captureId))
  }, [])

  const clearLiveCaptures = useCallback((captureIds?: string[]) => {
    if (!captureIds || captureIds.length === 0) {
      setLiveCaptures([])
      return
    }

    const blockedIds = new Set(captureIds)
    setLiveCaptures((prevCaptures) => prevCaptures.filter((capture) => !blockedIds.has(capture.id)))
  }, [])

  const clearAllCapturedMedia = useCallback(() => {
    setLiveCaptures([])
    clearCapturedMediaLocalStorage()
  }, [])

  const clearLocalClosetState = useCallback(() => {
    setItems([])
    setOutfits([])
    safeRemoveStorageItem(CLOSET_STATE_STORAGE_KEY)
  }, [])

  const saveRecommendation = useCallback(
    (recommendation: OutfitRecommendation, occasion: string) => {
      const candidate = recommendationToOutfit(recommendation, occasion)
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
    []
  )

  const markOutfitWorn = useCallback(
    (outfitId: string, itemIds?: string[]) => {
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
    [outfits]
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
      syncError,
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
      syncError,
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
