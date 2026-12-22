"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react"
import { useSearchParams } from "next/navigation"
import { getDownloadURL, ref, uploadString } from "firebase/storage"
import { Camera, Check, ChevronsUpDown, Images, Loader2, Plus, Trash2, Upload } from "lucide-react"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Switch } from "@/components/ui/switch"
import {
  authenticatedFetch,
  isProviderApiError,
  parseProviderApiError,
  readJsonSafe,
} from "@/lib/client/api-auth"
import {
  formatUtcDateLabel,
  prepareWardrobeSourceImageForUpload,
  validateImageFileForUpload,
} from "@/lib/client/media-storage"
import {
  buildWardrobeSourceImagePath,
  firebaseAuth,
  firebaseStorage,
} from "@/lib/firebase/client"
import { cn } from "@/lib/utils"
import {
  DEFAULT_CLOTHING_CATEGORIES,
  type ClothingItem,
  type ClothingModel3d,
  type LiveCapture,
} from "@/lib/data"
import { toast } from "@/hooks/use-toast"

type ModelTaskPayload = {
  error?: string
  provider?: ClothingModel3d["provider"]
  taskId?: string
  status?: string
  modelUrl?: string
  thumbnailUrl?: string
  previewUrl?: string
}

type PendingItemDraft = {
  imageDataUrl: string
  name: string
  category: string
  generate3d: boolean
  source: "upload" | "live-capture"
  liveCaptureId?: string
}

const MAX_RAW_INPUT_BYTES = 25 * 1024 * 1024

function normalizeCategoryInput(value: string) {
  return value.trim().replace(/\s+/g, " ")
}

function formatCategoryLabel(value: string) {
  const normalized = normalizeCategoryInput(value)
  if (!normalized) return ""

  return normalized
    .split(" ")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ")
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error("Failed to read selected image"))
    reader.readAsDataURL(file)
  })
}

function normalizeModelStatus(status?: string): ClothingModel3d["status"] {
  const normalized = status?.trim().toLowerCase()
  if (!normalized) return "processing"
  if (["queued", "pending", "submitted"].includes(normalized)) return "queued"
  if (["running", "processing", "in_progress", "executing"].includes(normalized)) return "processing"
  if (["success", "succeeded", "done", "completed", "ready"].includes(normalized)) return "ready"
  if (["failed", "error", "cancelled", "canceled", "blocked"].includes(normalized)) return "failed"
  return "processing"
}

async function uploadSourceImage(uid: string, itemId: string, imageDataUrl: string) {
  if (!firebaseStorage) {
    throw new Error("Configure Firebase Storage before generating 3D wardrobe assets.")
  }

  const storagePath = buildWardrobeSourceImagePath(uid, itemId)
  const prepared = await prepareWardrobeSourceImageForUpload(imageDataUrl)
  const imageRef = ref(firebaseStorage, storagePath)
  await uploadString(imageRef, prepared.dataUrl, "data_url", {
    contentType: prepared.contentType,
  })
  return getDownloadURL(imageRef)
}

function createDraftFromUpload(imageDataUrl: string, canGenerate3d: boolean): PendingItemDraft {
  return {
    imageDataUrl,
    name: "",
    category: "",
    generate3d: canGenerate3d,
    source: "upload",
  }
}

function createDraftFromLiveCapture(capture: LiveCapture, canGenerate3d: boolean): PendingItemDraft {
  return {
    imageDataUrl: capture.imageDataUrl,
    name: "",
    category: "",
    generate3d: canGenerate3d,
    source: "live-capture",
    liveCaptureId: capture.id,
  }
}

export function ScanContent() {
  const searchParams = useSearchParams()
  const {
    items,
    liveCaptures,
    addItems,
    updateItem,
    removeLiveCapture,
    clearLiveCaptures,
    user,
    signInWithGoogle,
    authReady,
    isSyncing,
    isFirebaseConfigured,
  } = useClosetCopilot()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const autoOpenedLiveCaptureRef = useRef(false)
  const isMountedRef = useRef(true)
  const [isPreparing, setIsPreparing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [draft, setDraft] = useState<PendingItemDraft | null>(null)
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false)
  const [categoryQuery, setCategoryQuery] = useState("")
  const canGenerate3d = Boolean(user && firebaseStorage)

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  const categoryOptions = useMemo(() => {
    const unique = new Map<string, string>()

    for (const category of DEFAULT_CLOTHING_CATEGORIES) {
      unique.set(category.toLowerCase(), category)
    }

    for (const item of items) {
      const normalized = normalizeCategoryInput(item.category)
      if (!normalized) continue
      unique.set(normalized.toLowerCase(), normalized)
    }

    return Array.from(unique.values()).sort((a, b) => a.localeCompare(b))
  }, [items])

  const normalizedCategoryQuery = normalizeCategoryInput(categoryQuery)
  const filteredCategoryOptions = normalizedCategoryQuery
    ? categoryOptions.filter((category) => category.toLowerCase().includes(normalizedCategoryQuery.toLowerCase()))
    : categoryOptions
  const exactCategoryMatch = categoryOptions.find(
    (category) => category.toLowerCase() === normalizedCategoryQuery.toLowerCase()
  )

  const openLiveCaptureDraft = useCallback(
    (capture: LiveCapture) => {
      setDraft(createDraftFromLiveCapture(capture, canGenerate3d))
      setCategoryPickerOpen(false)
      setCategoryQuery("")
    },
    [canGenerate3d]
  )

  useEffect(() => {
    const source = searchParams.get("source")
    if (source !== "live") return
    if (autoOpenedLiveCaptureRef.current) return
    if (draft || isPreparing) return
    if (liveCaptures.length === 0) return

    autoOpenedLiveCaptureRef.current = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- A draft requested by the URL can open once the persisted capture has loaded.
    openLiveCaptureDraft(liveCaptures[0])
  }, [draft, isPreparing, liveCaptures, searchParams, openLiveCaptureDraft])

  const syncModelTask = async (itemId: string, taskId: string) => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await sleep(4000)
      if (!isMountedRef.current) return

      try {
        const response = await authenticatedFetch(
          `/api/wardrobe/model?taskId=${encodeURIComponent(taskId)}`,
          {
            cache: "no-store",
          }
        )

        if (!response.ok) {
          const apiError = await parseProviderApiError(
            response,
            "Failed to refresh 3D model status.",
            {
              feature: "3D garment generation",
              resource: "task",
            }
          )
          updateItem(itemId, {
            model3d: {
              provider: "tripo",
              status: apiError.requiresSignIn ? "blocked" : "failed",
              taskId,
              error: apiError.message,
            },
          })
          return
        }

        const payload = (await readJsonSafe<ModelTaskPayload>(response)) ?? {}
        const status = normalizeModelStatus(payload.status)
        updateItem(itemId, {
          model3d: {
            provider: payload.provider ?? "tripo",
            status,
            taskId,
            modelUrl: payload.modelUrl,
            thumbnailUrl: payload.thumbnailUrl,
            previewUrl: payload.previewUrl,
            completedAt: status === "ready" ? new Date().toISOString() : undefined,
          },
        })

        if (status === "ready") {
          toast({
            title: "3D model ready",
            description: "Your garment model is now attached to the wardrobe item.",
          })
          return
        }

        if (status === "failed") {
          return
        }
      } catch (error) {
        updateItem(itemId, {
          model3d: {
            provider: "tripo",
            status: "failed",
            taskId,
            error: error instanceof Error ? error.message : "Failed to refresh 3D model status.",
          },
        })
        return
      }
    }
  }

  const request3dModel = async (item: ClothingItem, imageDataUrl: string) => {
    try {
      const signedInUid = firebaseAuth?.currentUser?.uid ?? user?.uid
      if (!signedInUid) {
        throw new Error("Sign in before uploading source images for 3D generation.")
      }

      const remoteUrl = await uploadSourceImage(signedInUid, item.id, imageDataUrl)
      updateItem(item.id, {
        sourceImage: {
          kind: "remote-url",
          url: remoteUrl,
        },
        model3d: {
          provider: "tripo",
          status: "queued",
          requestedAt: item.model3d?.requestedAt ?? new Date().toISOString(),
        },
      })

      const response = await authenticatedFetch("/api/wardrobe/model", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ imageUrl: remoteUrl }),
      })

      if (!response.ok) {
        throw await parseProviderApiError(
          response,
          "Could not start the 3D model job.",
          {
            feature: "3D garment generation",
            resource: "model",
          }
        )
      }

      const payload = (await readJsonSafe<ModelTaskPayload>(response)) ?? {}
      if (!payload.taskId) {
        throw new Error(payload.error ?? "Could not start the 3D model job.")
      }

      updateItem(item.id, {
        sourceImage: {
          kind: "remote-url",
          url: remoteUrl,
        },
        model3d: {
          provider: payload.provider ?? item.model3d?.provider ?? "tripo",
          status: normalizeModelStatus(payload.status),
          taskId: payload.taskId,
          requestedAt: item.model3d?.requestedAt ?? new Date().toISOString(),
        },
      })

      await syncModelTask(item.id, payload.taskId)
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to create a 3D model."
      const blocked =
        (isProviderApiError(error) && error.requiresSignIn) ||
        message.toLowerCase().includes("storage/unauthorized") ||
        message.toLowerCase().includes("sign in")
      updateItem(item.id, {
        model3d: {
          provider: "tripo",
          status: blocked ? "blocked" : "failed",
          error: blocked
            ? isProviderApiError(error)
              ? error.message
              : "Sign in and allow Firebase Storage uploads before generating 3D models."
            : message,
          requestedAt: item.model3d?.requestedAt ?? new Date().toISOString(),
        },
      })

      toast({
        title: blocked ? "3D model blocked" : "3D generation unavailable",
        description: blocked
          ? "The item was saved, but 3D generation needs a signed-in user with Firebase Storage access."
          : message,
      })
    }
  }

  const triggerFilePicker = () => {
    fileInputRef.current?.click()
  }

  const onFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return

    const validation = validateImageFileForUpload(file, MAX_RAW_INPUT_BYTES)
    if (!validation.ok) {
      toast({
        title: "Invalid image",
        description: validation.error,
      })
      return
    }

    try {
      setIsPreparing(true)
      const imageDataUrl = await fileToDataUrl(file)
      setDraft(createDraftFromUpload(imageDataUrl, canGenerate3d))
      setCategoryPickerOpen(false)
      setCategoryQuery("")
    } catch (error) {
      toast({
        title: "Upload failed",
        description: error instanceof Error ? error.message : "Could not read the selected image.",
      })
    } finally {
      setIsPreparing(false)
    }
  }

  const closeDraft = () => {
    if (isSaving) return
    setDraft(null)
    setCategoryPickerOpen(false)
    setCategoryQuery("")
  }

  const handleSignIn = async () => {
    try {
      await signInWithGoogle()
      toast({
        title: "Signed in",
        description: "3D generation is now available for your uploads.",
      })
    } catch (error) {
      toast({
        title: "Sign in failed",
        description: error instanceof Error ? error.message : "Could not sign in with Google.",
      })
    }
  }

  const dismissLiveCapture = (captureId: string) => {
    if (draft?.liveCaptureId === captureId && isSaving) return

    removeLiveCapture(captureId)
    if (draft?.liveCaptureId === captureId) {
      closeDraft()
    }
  }

  const saveDraftToCloset = async () => {
    if (!draft) return

    const trimmedName = draft.name.trim()
    const normalizedCategory = normalizeCategoryInput(draft.category)
    if (!trimmedName || !normalizedCategory) {
      toast({
        title: "Missing details",
        description: "Enter an item name and category before saving.",
      })
      return
    }

    try {
      setIsSaving(true)

      const timestamp = new Date().toISOString()
      const itemId = `scan-${Date.now()}`
      const shouldGenerate3d = draft.generate3d && canGenerate3d

      const item: ClothingItem = {
        id: itemId,
        name: trimmedName,
        category: normalizedCategory,
        colors: [],
        material: "Unknown",
        warmth: 5,
        formality: 5,
        tags: [draft.source === "live-capture" ? "live-capture" : "uploaded"],
        wearCount: 0,
        lastWorn: timestamp.slice(0, 10),
        image: draft.imageDataUrl,
        sourceImage: {
          kind: "data-url",
          url: draft.imageDataUrl,
        },
        model3d: shouldGenerate3d
          ? {
              provider: "tripo",
              status: "queued",
              requestedAt: timestamp,
            }
          : {
              provider: "tripo",
              status: "not_requested",
            },
        createdAt: timestamp,
        season: "All",
      }

      addItems([item])
      if (draft.liveCaptureId) {
        removeLiveCapture(draft.liveCaptureId)
      }
      setDraft(null)

      toast({
        title: "Added to closet",
        description: `${trimmedName} has been saved to your wardrobe.`,
      })

      if (draft.generate3d && !canGenerate3d) {
        toast({
          title: "Saved without 3D model",
          description: "Sign in to enable Firebase Storage uploads for Tripo generation.",
        })
      } else if (shouldGenerate3d) {
        void request3dModel(item, draft.imageDataUrl)
      }
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <>
      <div className="space-y-6 p-4 md:p-6 lg:p-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Scan & Add</h1>
          <p className="text-sm text-muted-foreground">
            Upload a clothing photo, then enter the item name and category yourself.
          </p>
        </div>

        {liveCaptures.length > 0 ? (
          <Card>
            <CardContent className="space-y-5 py-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Images className="size-4 text-accent" />
                    <p className="font-medium">Live captures waiting for review</p>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    These frames were saved during Gemini Live. Add names and categories when you are ready.
                  </p>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  className="gap-1.5"
                  onClick={() => clearLiveCaptures()}
                  disabled={isSaving}
                >
                  <Trash2 className="size-4" />
                  Clear queue
                </Button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {liveCaptures.map((capture) => (
                  <div key={capture.id} className="overflow-hidden rounded-xl border bg-card">
                    <img
                      src={capture.imageDataUrl}
                      alt="Live capture awaiting metadata"
                      className="aspect-[4/5] w-full object-cover"
                    />
                    <div className="flex items-center justify-between gap-2 p-3">
                      <p className="text-xs text-muted-foreground">
                        {formatUtcDateLabel(capture.createdAt, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </p>
                      <div className="flex items-center gap-2">
                        <Button type="button" size="sm" variant="outline" onClick={() => dismissLiveCapture(capture.id)}>
                          Dismiss
                        </Button>
                        <Button type="button" size="sm" onClick={() => openLiveCaptureDraft(capture)}>
                          Review
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        ) : null}

        {!user && (
          <Card>
            <CardContent className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="font-medium">
                  {isFirebaseConfigured
                    ? "Sign in to enable 3D wardrobe models"
                    : "Manual local-mode scanning active"}
                </p>
                <p className="text-sm text-muted-foreground">
                  {isFirebaseConfigured
                    ? "Manual closet entries work locally while signed out. Sign in with Google to upload a JPEG source image to your private Firebase Storage folder for 3D generation."
                    : "Firebase is not configured in this environment. You can still upload photos, save items, and review live captures in local browser storage."}
                </p>
              </div>
              {isFirebaseConfigured ? (
                <Button
                  type="button"
                  onClick={handleSignIn}
                  disabled={!authReady || isSyncing}
                >
                  Sign In with Google
                </Button>
              ) : null}
            </CardContent>
          </Card>
        )}

        <Card className="border-2 border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-secondary">
              {isPreparing ? (
                <Loader2 className="size-6 animate-spin text-muted-foreground" />
              ) : (
                <Upload className="size-6 text-muted-foreground" />
              )}
            </div>
            <p className="mb-1 font-medium">Drop photos here or click to upload</p>
            <p className="mb-4 max-w-sm text-sm text-muted-foreground">
              Best results come from a clear photo of one clothing item by itself. Photos stay in local browser storage unless you sign in and enable 3D generation.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={onFileSelected}
            />
            <div className="flex gap-2">
              <Button onClick={triggerFilePicker} className="gap-1.5" disabled={isPreparing}>
                <Upload className="size-3.5" />
                Upload Photo
              </Button>
              <Button variant="outline" onClick={triggerFilePicker} className="gap-1.5" disabled={isPreparing}>
                <Camera className="size-3.5" />
                Take Photo
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <Dialog open={Boolean(draft)} onOpenChange={(open) => (!open ? closeDraft() : undefined)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Add item to closet</DialogTitle>
            <DialogDescription>
              {draft?.source === "live-capture"
                ? "This frame came from Gemini Live. Add the item details when you are ready to save it."
                : "Review the photo, type the item name, and choose the category you want to save."}
            </DialogDescription>
          </DialogHeader>

          {draft ? (
            <div className="space-y-5">
              <div className="overflow-hidden rounded-xl border bg-secondary/40">
                <img src={draft.imageDataUrl} alt="Uploaded clothing item" className="h-72 w-full object-cover" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="item-name">Item name</Label>
                <Input
                  id="item-name"
                  value={draft.name}
                  onChange={(event) =>
                    setDraft((current) => (current ? { ...current, name: event.target.value } : current))
                  }
                  placeholder="Black linen shirt"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="item-category">Category</Label>
                <Popover open={categoryPickerOpen} onOpenChange={setCategoryPickerOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      id="item-category"
                      type="button"
                      variant="outline"
                      role="combobox"
                      aria-expanded={categoryPickerOpen}
                      className="w-full justify-between font-normal"
                    >
                      <span className={cn("truncate", !draft.category && "text-muted-foreground")}>
                        {draft.category || "Select a category"}
                      </span>
                      <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
                    <Command shouldFilter={false}>
                      <CommandInput
                        placeholder="Select an option or create one"
                        value={categoryQuery}
                        onValueChange={setCategoryQuery}
                      />
                      <CommandList>
                        <CommandEmpty>No matching categories.</CommandEmpty>
                        <CommandGroup>
                          {filteredCategoryOptions.map((category) => (
                            <CommandItem
                              key={category}
                              value={category}
                              onSelect={() => {
                                setDraft((current) => (current ? { ...current, category } : current))
                                setCategoryPickerOpen(false)
                                setCategoryQuery("")
                              }}
                            >
                              <Check
                                className={cn(
                                  "size-4",
                                  draft.category.toLowerCase() === category.toLowerCase()
                                    ? "opacity-100"
                                    : "opacity-0"
                                )}
                              />
                              {category}
                            </CommandItem>
                          ))}
                          {normalizedCategoryQuery && !exactCategoryMatch ? (
                            <CommandItem
                              value={`create-${normalizedCategoryQuery}`}
                              onSelect={() => {
                                const createdCategory = formatCategoryLabel(normalizedCategoryQuery)
                                setDraft((current) =>
                                  current ? { ...current, category: createdCategory } : current
                                )
                                setCategoryPickerOpen(false)
                                setCategoryQuery("")
                              }}
                            >
                              <Plus className="size-4" />
                              Create <span className="font-medium">{formatCategoryLabel(normalizedCategoryQuery)}</span>
                            </CommandItem>
                          ) : null}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </div>

              <div className="flex items-center justify-between rounded-lg border p-3">
                <div className="space-y-1">
                  <p className="text-sm font-medium">Generate 3D model</p>
                  <p className="text-sm text-muted-foreground">
                    {canGenerate3d
                      ? "Converts the photo to JPEG (max 10 MiB), uploads it to your private Storage folder, and starts a Tripo job."
                      : isFirebaseConfigured
                        ? "Sign in first to enable private Firebase Storage uploads for 3D generation."
                        : "Unavailable in local mode while Firebase Storage is not configured."}
                  </p>
                </div>
                <Switch
                  checked={draft.generate3d && canGenerate3d}
                  onCheckedChange={(checked) =>
                    setDraft((current) => (current ? { ...current, generate3d: checked } : current))
                  }
                  aria-label="Generate 3D model"
                  disabled={!canGenerate3d}
                />
              </div>
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeDraft} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="button" className="gap-1.5" onClick={saveDraftToCloset} disabled={isSaving}>
              {isSaving ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
              Save to Closet
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
