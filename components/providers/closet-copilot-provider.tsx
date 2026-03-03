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
import { clothingItems as seedItems, outfits as seedOutfits, type ClothingItem, type Outfit } from "@/lib/data"
import {
  calculateCoverageData,
  calculateStyleScore,
  generateShoppingRecommendations,
  generateWardrobeGaps,
  recommendationToOutfit,
  type OutfitRecommendation,
  type WeatherSnapshot,
} from "@/lib/wardrobe-intelligence"

const STORAGE_KEY = "closet-copilot-state-v1"

const DEFAULT_WEATHER: WeatherSnapshot = {
  city: "Atlanta",
  temperatureF: 54,
  condition: "Light Rain",
  windMph: 8,
}

type PersistedState = {
  items?: ClothingItem[]
  outfits?: Outfit[]
  updatedAt?: string
}

export type AuthUser = {
  uid: string
  displayName: string | null
  email: string | null
  photoURL: string | null
}

type ClosetCopilotContextValue = {
  items: ClothingItem[]
  outfits: Outfit[]
  weather: WeatherSnapshot
  coverageData: ReturnType<typeof calculateCoverageData>
  wardrobeGaps: ReturnType<typeof generateWardrobeGaps>
  shoppingRecommendations: ReturnType<typeof generateShoppingRecommendations>
  styleScore: number
  user: AuthUser | null
  authReady: boolean
  isSyncing: boolean
  isFirebaseConfigured: boolean
  addItems: (incomingItems: ClothingItem[]) => void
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
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as PersistedState
  } catch {
    return null
  }
}

function writeLocalState(state: PersistedState) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}

function normalizeState(source: PersistedState | null): { items: ClothingItem[]; outfits: Outfit[] } {
  const items = Array.isArray(source?.items) && source.items.length > 0 ? source.items : seedItems
  const outfits = Array.isArray(source?.outfits) && source.outfits.length > 0 ? source.outfits : seedOutfits
  return { items, outfits }
}

function userStateDoc(uid: string) {
  if (!firestoreDb) throw new Error("Firestore is not initialized")
  return doc(firestoreDb, "users", uid, "private", "closetState")
}

export function ClosetCopilotProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ClothingItem[]>(seedItems)
  const [outfits, setOutfits] = useState<Outfit[]>(seedOutfits)
  const [weather] = useState<WeatherSnapshot>(DEFAULT_WEATHER)
  const [hydrated, setHydrated] = useState(false)
  const [authReady, setAuthReady] = useState(false)
  const [isSyncing, setIsSyncing] = useState(false)
  const [user, setUser] = useState<AuthUser | null>(null)

  useEffect(() => {
    let active = true

    const applyState = (state: PersistedState | null) => {
      const normalized = normalizeState(state)
      setItems(normalized.items)
      setOutfits(normalized.outfits)
    }

    if (!isFirebaseConfigured || !firebaseAuth) {
      applyState(readLocalState())
      if (active) {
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

              await setDoc(
                userStateDoc(firebaseUser.uid),
                {
                  items: normalized.items,
                  outfits: normalized.outfits,
                  updatedAt: new Date().toISOString(),
                },
                { merge: true }
              )
            }
          } else {
            applyState(readLocalState())
          }
        } catch {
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
      void setDoc(userStateDoc(user.uid), payload, { merge: true })
      return
    }

    writeLocalState(payload)
  }, [items, outfits, hydrated, user])

  const addItems = useCallback((incomingItems: ClothingItem[]) => {
    setItems((prevItems) => {
      const existingIds = new Set(prevItems.map((item) => item.id))
      const uniqueIncoming = incomingItems.filter((item) => !existingIds.has(item.id))
      return [...uniqueIncoming, ...prevItems]
    })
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

  const coverageData = useMemo(() => calculateCoverageData(items), [items])
  const wardrobeGaps = useMemo(() => generateWardrobeGaps(items), [items])
  const shoppingRecommendations = useMemo(
    () => generateShoppingRecommendations(items, wardrobeGaps),
    [items, wardrobeGaps]
  )
  const styleScore = useMemo(() => calculateStyleScore(items), [items])

  const value = useMemo(
    () => ({
      items,
      outfits,
      weather,
      coverageData,
      wardrobeGaps,
      shoppingRecommendations,
      styleScore,
      user,
      authReady,
      isSyncing,
      isFirebaseConfigured,
      addItems,
      saveRecommendation,
      markOutfitWorn,
      signInWithGoogle,
      signOut,
    }),
    [
      items,
      outfits,
      weather,
      coverageData,
      wardrobeGaps,
      shoppingRecommendations,
      styleScore,
      user,
      authReady,
      isSyncing,
      addItems,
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
