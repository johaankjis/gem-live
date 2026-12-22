"use client"

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react"
import {
  AlertCircle,
  Camera,
  Check,
  ImagePlus,
  Loader2,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Sparkles,
  Upload,
} from "lucide-react"
import { NativeModelViewer } from "@/components/closet/native-model-viewer"
import { FaceCameraCaptureDialog, type FaceCameraCaptureValue } from "@/components/body-scan/face-camera-capture-dialog"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"
import { authenticatedFetch, parseProviderApiError, readJsonSafe } from "@/lib/client/api-auth"
import { requestFaceBakedBodyModel } from "@/lib/client/body-model-face-bake"
import {
  BODY_SCAN_CAPTURE_STORAGE_KEY,
  BODY_SCAN_TASK_STORAGE_KEY,
  safeGetStorageItem,
  safeRemoveStorageItem,
  safeSetStorageItem,
  validateImageFileForUpload,
} from "@/lib/client/media-storage"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { cn } from "@/lib/utils"
import { toast } from "@/hooks/use-toast"

type CaptureView = "front" | "side"
type UploadSlot = CaptureView | "render" | "face"

type CaptureAsset = {
  dataUrl: string
  fileName: string
  source: "upload" | "camera"
}

type BodyScanCaptures = {
  front?: CaptureAsset
  side?: CaptureAsset
  render?: CaptureAsset
  face?: CaptureAsset
}

type BodyScanTaskPayload = {
  error?: string
  provider?: "fal"
  taskId?: string
  status?: string
  modelUrl?: string
  thumbnailUrl?: string
  previewUrl?: string
  metadata?: unknown
  extraAssetUrls?: string[]
}

type BodyScanTaskStatus = "idle" | "queued" | "processing" | "ready" | "failed"

type BodyScanTask = {
  provider?: "fal"
  taskId: string
  status: BodyScanTaskStatus
  modelUrl?: string
  thumbnailUrl?: string
  previewUrl?: string
  metadata?: unknown
  extraAssetUrls?: string[]
  error?: string
}

type FaceBakeState = {
  status: "idle" | "processing" | "ready" | "failed"
  requestKey?: string
  modelUrl?: string
  error?: string
}

const POLL_INTERVAL_MS = 4000
const MAX_AUTO_POLL_DURATION_MINUTES = 12
const POLL_LIMIT = Math.ceil((MAX_AUTO_POLL_DURATION_MINUTES * 60_000) / POLL_INTERVAL_MS)
const CAPTURE_STORAGE_KEY = BODY_SCAN_CAPTURE_STORAGE_KEY
const TASK_STORAGE_KEY = BODY_SCAN_TASK_STORAGE_KEY
const FACE_BAKE_VERSION = "v3"

function revokeObjectUrl(url?: string) {
  if (url?.startsWith("blob:")) {
    URL.revokeObjectURL(url)
  }
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error("Failed to read selected image"))
    reader.readAsDataURL(file)
  })
}

function normalizeStoredCaptureAsset(asset: Partial<CaptureAsset> | undefined): CaptureAsset | undefined {
  if (!asset?.dataUrl || !asset?.fileName) return undefined

  return {
    dataUrl: asset.dataUrl,
    fileName: asset.fileName,
    source: asset.source === "camera" ? "camera" : "upload",
  }
}

function normalizeTaskStatus(status?: string): BodyScanTaskStatus {
  const normalized = status?.trim().toLowerCase()
  if (!normalized) return "processing"
  if (["queued", "pending", "submitted", "in_queue"].includes(normalized)) return "queued"
  if (["running", "processing", "in_progress", "executing"].includes(normalized)) return "processing"
  if (["success", "succeeded", "done", "completed", "ready"].includes(normalized)) return "ready"
  if (["failed", "error", "cancelled", "canceled"].includes(normalized)) return "failed"
  return "processing"
}

function shouldResetGeneratedModel(slot: UploadSlot) {
  return slot !== "face"
}

function statusLabel(status: BodyScanTaskStatus) {
  if (status === "idle") return "Not Started"
  if (status === "queued") return "Queued"
  if (status === "processing") return "Processing"
  if (status === "ready") return "Ready"
  return "Failed"
}

function statusBadgeVariant(status: BodyScanTaskStatus) {
  if (status === "ready") return "default" as const
  if (status === "failed") return "destructive" as const
  return "secondary" as const
}

function getMetadataEntries(metadata: unknown) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return []
  }

  return Object.entries(metadata)
    .filter(([, value]) => ["string", "number", "boolean"].includes(typeof value))
    .slice(0, 6)
    .map(([key, value]) => ({
      key,
      value: String(value),
    }))
}

function captureChecklist(captures: BodyScanCaptures) {
  return Number(Boolean(captures.front)) + Number(Boolean(captures.side))
}

function getCaptureCopy(view: UploadSlot) {
  if (view === "front") {
    return {
      title: "Front View",
      description: "Stand straight, keep your full body in frame, and hold your arms slightly away from your sides.",
      requirementLabel: "Required",
    }
  }

  if (view === "side") {
    return {
      title: "Side View",
      description: "Turn 90 degrees, keep both feet visible, and keep your posture neutral.",
      requirementLabel: "Recommended",
    }
  }

  if (view === "render") {
    return {
      title: "Render Photo",
      description:
        "Optional. Upload a clean full-body photo that best represents your look. If present, this image becomes the 3D render source.",
      requirementLabel: "Optional",
    }
  }

  return {
    title: "Face Capture",
    description:
      "Optional. Use your front camera for a centered face check, or upload a straight-on headshot as fallback.",
    requirementLabel: "Optional",
  }
}

function CaptureCard({
  view,
  asset,
  busy,
  onSelect,
  onCameraCapture,
  onClear,
}: {
  view: UploadSlot
  asset?: CaptureAsset
  busy: boolean
  onSelect: (view: UploadSlot) => void
  onCameraCapture: () => void
  onClear: (view: UploadSlot) => void
}) {
  const { title, description, requirementLabel } = getCaptureCopy(view)
  const supportsCameraCapture = view === "face"

  return (
    <Card className={cn("overflow-hidden border-border/70", asset && "border-primary/40 shadow-sm")}>
      <div className="relative aspect-[4/5] overflow-hidden bg-secondary/40">
        {asset ? (
          <img src={asset.dataUrl} alt={`${title} upload preview`} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="flex size-14 items-center justify-center rounded-2xl border border-dashed bg-background/80">
              <ImagePlus className="size-6 text-muted-foreground" />
            </div>
            <div className="space-y-1">
              <p className="font-medium">{title}</p>
              <p className="text-sm text-muted-foreground">{description}</p>
            </div>
          </div>
        )}

        <div className="absolute left-3 top-3 flex items-center gap-2">
          <Badge variant={asset ? "default" : "secondary"}>{asset ? "Captured" : "Waiting"}</Badge>
          <Badge variant="outline">{requirementLabel}</Badge>
        </div>
      </div>

      <CardContent className="space-y-4 py-4">
        <div className="space-y-1">
          <p className="font-medium">{title}</p>
          <p className="text-sm text-muted-foreground">{description}</p>
          {asset ? (
            <p className="text-xs text-muted-foreground">
              {asset.source === "camera" ? "Captured with the front camera" : asset.fileName}
            </p>
          ) : null}
        </div>
        <div className={cn("grid gap-2", supportsCameraCapture ? "sm:grid-cols-2" : "sm:grid-cols-1")}>
          {supportsCameraCapture ? (
            <Button type="button" variant="outline" className="gap-1.5" onClick={onCameraCapture} disabled={busy}>
              <Camera className="size-3.5" />
              {asset?.source === "camera" ? "Retake" : "Use Camera"}
            </Button>
          ) : null}
          <Button type="button" className="gap-1.5" onClick={() => onSelect(view)} disabled={busy}>
            <Upload className="size-3.5" />
            {asset ? "Replace" : "Upload"}
          </Button>
          {asset ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => onClear(view)}
              disabled={busy}
              className={cn(supportsCameraCapture ? "sm:col-span-2" : undefined)}
            >
              Clear
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}

export function BodyScanContent() {
  const { user, authReady, isSyncing, isFirebaseConfigured, signInWithGoogle } = useClosetCopilot()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const lastFaceBakeKeyRef = useRef<string | null>(null)
  const [pendingUploadSlot, setPendingUploadSlot] = useState<UploadSlot>("front")
  const [captures, setCaptures] = useState<BodyScanCaptures>({})
  const [isCaptureHydrated, setIsCaptureHydrated] = useState(false)
  const [isTaskHydrated, setIsTaskHydrated] = useState(false)
  const [isReadingImage, setIsReadingImage] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isFaceCameraOpen, setIsFaceCameraOpen] = useState(false)
  const [pollAttempt, setPollAttempt] = useState(0)
  const [task, setTask] = useState<BodyScanTask | null>(null)
  const [faceBake, setFaceBake] = useState<FaceBakeState>({ status: "idle" })

  const completedCaptures = captureChecklist(captures)
  const captureProgress = (completedCaptures / 2) * 100
  const metadataEntries = useMemo(() => getMetadataEntries(task?.metadata), [task?.metadata])
  const isTaskActive = task?.status === "queued" || task?.status === "processing"
  const isBusy = isReadingImage || isSubmitting || (isTaskActive && Boolean(user))
  const generationPreviewAsset = captures.render ?? captures.front
  const generationSourceLabel = captures.render ? "Render photo" : "Front reference"
  const faceBakeFaceDataUrl = captures.face?.dataUrl ?? null
  const faceBakeTaskId = task?.status === "ready" ? task.taskId : null
  const faceBakeMetadata = task?.metadata
  const faceBakeMetadataKey = faceBakeMetadata ? JSON.stringify(faceBakeMetadata) : ""
  const faceBakeRequestKey =
    user && faceBakeTaskId && faceBakeFaceDataUrl
      ? `${FACE_BAKE_VERSION}:${user.uid}:${faceBakeTaskId}:${faceBakeFaceDataUrl}:${faceBakeMetadataKey}`
      : null
  const resolvedModelUrl = faceBake.status === "ready" && faceBake.modelUrl ? faceBake.modelUrl : task?.modelUrl

  useEffect(() => {
    try {
      const raw = safeGetStorageItem(CAPTURE_STORAGE_KEY)
      if (!raw) {
        setIsCaptureHydrated(true)
        return
      }

      const parsed = JSON.parse(raw) as BodyScanCaptures
      const nextCaptures: BodyScanCaptures = {}

      const front = normalizeStoredCaptureAsset(parsed.front)
      const side = normalizeStoredCaptureAsset(parsed.side)
      const render = normalizeStoredCaptureAsset(parsed.render)
      const face = normalizeStoredCaptureAsset(parsed.face)

      if (front) nextCaptures.front = front
      if (side) nextCaptures.side = side
      if (render) nextCaptures.render = render
      if (face) nextCaptures.face = face

      setCaptures(nextCaptures)
    } catch {
      safeRemoveStorageItem(CAPTURE_STORAGE_KEY)
    } finally {
      setIsCaptureHydrated(true)
    }
  }, [])

  useEffect(() => {
    if (!isCaptureHydrated) return

    const hasCaptures = Boolean(captures.front || captures.side || captures.render || captures.face)
    if (!hasCaptures) {
      safeRemoveStorageItem(CAPTURE_STORAGE_KEY)
      return
    }

    const result = safeSetStorageItem(CAPTURE_STORAGE_KEY, JSON.stringify(captures))
    if (!result.ok && result.quotaExceeded) {
      toast({
        title: "Browser storage full",
        description: "Body scan photos could not be persisted locally. Clear older media in Settings to free space.",
      })
    }
  }, [captures, isCaptureHydrated])

  useEffect(() => {
    try {
      const raw = safeGetStorageItem(TASK_STORAGE_KEY)
      if (!raw) {
        setIsTaskHydrated(true)
        return
      }

      const parsed = JSON.parse(raw) as BodyScanTask
      if (!parsed?.taskId || typeof parsed.taskId !== "string") {
        safeRemoveStorageItem(TASK_STORAGE_KEY)
        setIsTaskHydrated(true)
        return
      }

      setTask(parsed)
      setPollAttempt(0)
    } catch {
      safeRemoveStorageItem(TASK_STORAGE_KEY)
    } finally {
      setIsTaskHydrated(true)
    }
  }, [])

  useEffect(() => {
    if (!isTaskHydrated) return

    if (!task || task.taskId.startsWith("failed-")) {
      safeRemoveStorageItem(TASK_STORAGE_KEY)
      return
    }

    safeSetStorageItem(TASK_STORAGE_KEY, JSON.stringify(task))
  }, [isTaskHydrated, task])

  useEffect(() => {
    if (!task?.taskId || !isTaskActive || !user) return

    if (pollAttempt >= POLL_LIMIT) {
      setTask((current) =>
        current && (current.status === "queued" || current.status === "processing")
          ? {
              ...current,
              status: "failed",
              error: `Generation is taking longer than expected (over ${MAX_AUTO_POLL_DURATION_MINUTES} minutes). Refresh to keep checking status.`,
            }
          : current
      )
      return
    }

    const timeoutId = window.setTimeout(async () => {
      try {
        const response = await authenticatedFetch(
          `/api/body-scan/model?taskId=${encodeURIComponent(task.taskId)}`,
          {
            cache: "no-store",
          }
        )

        if (!response.ok) {
          throw await parseProviderApiError(
            response,
            "Could not refresh the body scan status.",
            {
              feature: "3D body scan",
              resource: "task",
            }
          )
        }

        const payload = (await readJsonSafe<BodyScanTaskPayload>(response)) ?? {}
        const nextStatus = normalizeTaskStatus(payload.status)
        setTask((current) =>
          current
            ? {
                ...current,
                provider: payload.provider ?? current.provider,
                status: nextStatus,
                modelUrl: payload.modelUrl,
                thumbnailUrl: payload.thumbnailUrl,
                previewUrl: payload.previewUrl,
                metadata: payload.metadata,
                extraAssetUrls: payload.extraAssetUrls,
                error: payload.error,
              }
            : current
        )

        if (nextStatus === "ready") {
          toast({
            title: "3D avatar ready",
            description: "Your generated 3D body render is available below.",
          })
          return
        }

        if (nextStatus === "failed") {
          return
        }

        setPollAttempt((current) => current + 1)
      } catch (error) {
        setTask((current) =>
          current
            ? {
                ...current,
                status: "failed",
                error: error instanceof Error ? error.message : "Could not refresh the body scan status.",
              }
            : current
        )
      }
    }, POLL_INTERVAL_MS)

    return () => window.clearTimeout(timeoutId)
  }, [isTaskActive, pollAttempt, task?.taskId, user])

  useEffect(() => {
    return () => {
      revokeObjectUrl(faceBake.modelUrl)
    }
  }, [faceBake.modelUrl])

  useEffect(() => {
    if (!faceBakeRequestKey || !faceBakeTaskId || !faceBakeFaceDataUrl) {
      lastFaceBakeKeyRef.current = null
      setFaceBake((current) => {
        if (current.status === "idle" && !current.modelUrl && !current.error) {
          return current
        }

        revokeObjectUrl(current.modelUrl)
        return { status: "idle" }
      })
      return
    }

    if (lastFaceBakeKeyRef.current === faceBakeRequestKey) {
      return
    }

    const requestKey = faceBakeRequestKey
    const taskId = faceBakeTaskId
    const faceImageDataUrl = faceBakeFaceDataUrl
    const modelMetadata = faceBakeMetadata

    lastFaceBakeKeyRef.current = faceBakeRequestKey
    let cancelled = false

    setFaceBake((current) => {
      revokeObjectUrl(current.modelUrl)
      return {
        status: "processing",
        requestKey,
      }
    })

    void (async () => {
      try {
        const bakedModelBlob = await requestFaceBakedBodyModel({
          taskId,
          faceImageDataUrl,
          modelMetadata,
        })

        if (cancelled) return

        const bakedModelUrl = URL.createObjectURL(bakedModelBlob)
        setFaceBake((current) => {
          revokeObjectUrl(current.modelUrl)
          return {
            status: "ready",
            requestKey,
            modelUrl: bakedModelUrl,
          }
        })

        toast({
          title: "Face-textured GLB ready",
          description: "Your derived body model now includes the baked face texture.",
        })
      } catch (error) {
        if (cancelled) return

        setFaceBake((current) => ({
          status: "failed",
          requestKey,
          error: error instanceof Error ? error.message : "Could not bake the face texture onto the model.",
          modelUrl: current.modelUrl,
        }))
      }
    })()

    return () => {
      cancelled = true
    }
  }, [faceBakeFaceDataUrl, faceBakeMetadata, faceBakeRequestKey, faceBakeTaskId])

  const openFilePicker = (view: UploadSlot) => {
    if (isBusy) return
    setPendingUploadSlot(view)
    fileInputRef.current?.click()
  }

  const handleFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return

    const validation = validateImageFileForUpload(file)
    if (!validation.ok) {
      toast({
        title: "Invalid image",
        description: validation.error,
      })
      return
    }

    try {
      setIsReadingImage(true)
      const dataUrl = await fileToDataUrl(file)
      const shouldResetTask = shouldResetGeneratedModel(pendingUploadSlot)
      setCaptures((current) => ({
        ...current,
        [pendingUploadSlot]: {
          dataUrl,
          fileName: file.name,
          source: "upload",
        },
      }))
      if (shouldResetTask) {
        setTask(null)
        setPollAttempt(0)
      }
    } catch (error) {
      toast({
        title: "Upload failed",
        description: error instanceof Error ? error.message : "Could not read the selected image.",
      })
    } finally {
      setIsReadingImage(false)
    }
  }

  const clearCapture = (view: UploadSlot) => {
    setCaptures((current) => ({ ...current, [view]: undefined }))
    if (shouldResetGeneratedModel(view)) {
      setTask(null)
      setPollAttempt(0)
    }
  }

  const handleFaceCameraSaved = (capture: FaceCameraCaptureValue) => {
    setCaptures((current) => ({
      ...current,
      face: {
        dataUrl: capture.dataUrl,
        fileName: capture.fileName,
        source: "camera",
      },
    }))

    toast({
      title: "Face captured",
      description: "The face source is ready for the derived GLB bake.",
    })
  }

  const resetFlow = () => {
    if (isBusy) return
    setCaptures({})
    setTask(null)
    setPollAttempt(0)
    safeRemoveStorageItem(CAPTURE_STORAGE_KEY)
    safeRemoveStorageItem(TASK_STORAGE_KEY)
    toast({
      title: "Local body scan cleared",
      description: "Captured photos and saved scan state were removed from this browser.",
    })
  }

  const handleSignIn = async () => {
    try {
      await signInWithGoogle()
      toast({
        title: "Signed in",
        description: "3D body scan generation and face baking are now enabled.",
      })
    } catch (error) {
      toast({
        title: "Sign in failed",
        description: error instanceof Error ? error.message : "Could not sign in with Google.",
      })
    }
  }

  const submitBodyScan = async () => {
    if (!captures.front) {
      toast({
        title: "Front photo required",
        description: "Upload a front-view reference before generating the body model.",
      })
      return
    }

    if (!user) {
      const message = isFirebaseConfigured
        ? "Sign in with Google before starting 3D avatar generation."
        : "3D avatar generation requires signed-in Firebase auth and a configured body-scan provider."
      setTask({
        taskId: `failed-${Date.now()}`,
        status: "failed",
        error: message,
      })
      toast({
        title: "Sign in required",
        description: message,
      })
      return
    }

    try {
      setIsSubmitting(true)
      setPollAttempt(0)

      const response = await authenticatedFetch("/api/body-scan/model", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          imageUrl: captures.front.dataUrl,
          renderImageUrl: captures.render?.dataUrl,
          include3dKeypoints: true,
          exportMeshes: true,
        }),
      })

      if (!response.ok) {
        throw await parseProviderApiError(
          response,
          "Could not start the body scan job.",
          {
            feature: "3D body scan",
            resource: "model",
          }
        )
      }

      const payload = (await readJsonSafe<BodyScanTaskPayload>(response)) ?? {}
      if (!payload.taskId) {
        throw new Error(payload.error ?? "Could not start the body scan job.")
      }

      setTask({
        provider: payload.provider ?? "fal",
        taskId: payload.taskId,
        status: normalizeTaskStatus(payload.status),
      })

      toast({
        title: captures.render ? "Avatar render started" : captures.side ? "Body scan started" : "Front-view scan started",
        description: captures.render
          ? "Your render photo will drive the 3D avatar while the front and side uploads stay attached to the scan."
          : captures.side
            ? "Front and side references are locked in for this scan session."
            : "The current provider will generate from the front photo while you can still add a side view for review.",
      })
    } catch (error) {
      setTask({
        taskId: `failed-${Date.now()}`,
        status: "failed",
        error: error instanceof Error ? error.message : "Failed to start the body scan job.",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const refreshTask = async () => {
    if (!task?.taskId || task.status === "ready" || task.taskId.startsWith("failed-")) return

    if (!user) {
      setTask((current) =>
        current
          ? {
              ...current,
              error: "Sign in with your account to check the status of this body scan task.",
            }
          : current
      )
      return
    }

    try {
      const response = await authenticatedFetch(
        `/api/body-scan/model?taskId=${encodeURIComponent(task.taskId)}`,
        {
          cache: "no-store",
        }
      )

      if (!response.ok) {
        throw await parseProviderApiError(
          response,
          "Could not refresh the body scan status.",
          {
            feature: "3D body scan",
            resource: "task",
          }
        )
      }

      const payload = (await readJsonSafe<BodyScanTaskPayload>(response)) ?? {}
      setTask((current) =>
        current
          ? {
              ...current,
              provider: payload.provider ?? current.provider,
              status: normalizeTaskStatus(payload.status),
              modelUrl: payload.modelUrl,
              thumbnailUrl: payload.thumbnailUrl,
              previewUrl: payload.previewUrl,
              metadata: payload.metadata,
              extraAssetUrls: payload.extraAssetUrls,
              error: payload.error,
            }
          : current
      )
      setPollAttempt((current) => current + 1)
    } catch (error) {
      setTask((current) =>
        current
          ? {
              ...current,
              status: "failed",
              error: error instanceof Error ? error.message : "Could not refresh the body scan status.",
            }
          : current
      )
    }
  }

  return (
    <div className="space-y-6 p-4 md:p-6 lg:p-8">
      <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileSelected} />
      <FaceCameraCaptureDialog
        open={isFaceCameraOpen}
        onOpenChange={setIsFaceCameraOpen}
        onCapture={handleFaceCameraSaved}
      />

      {authReady && !user ? (
        <Alert>
          <AlertCircle className="size-4" />
          <AlertTitle>{isFirebaseConfigured ? "Sign in required for 3D generation" : "Local mode active"}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {isFirebaseConfigured
                ? "You can capture, review, and clear reference photos locally. Sign in with Google to generate a 3D avatar or bake a face texture."
                : "Firebase auth is not configured in this local environment. You can still stage and preview reference photos locally; 3D avatar generation requires sign-in and provider credentials."}
            </span>
            {isFirebaseConfigured ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isSyncing}
                onClick={() => void handleSignIn()}
              >
                Sign in with Google
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <Card className="overflow-hidden border-none bg-[linear-gradient(135deg,rgba(228,197,142,0.24),rgba(255,248,235,0.98)_46%,rgba(184,214,196,0.22))] shadow-sm">
          <CardContent className="grid gap-8 px-6 py-7 lg:grid-cols-[1fr_260px] lg:px-8">
            <div className="space-y-5">
              <Badge variant="outline" className="border-black/10 bg-white/70 text-foreground">
                Guided body capture
              </Badge>
              <div className="space-y-3">
                <h1 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance">
                  Capture your scan references, then add a render photo when you want a more recognizable 3D avatar.
                </h1>
                <p className="max-w-xl text-sm leading-6 text-muted-foreground">
                  Use front and side photos to anchor the scan session, then optionally upload a stronger full-body
                  photo that will drive the final 3D render inside the app. The current fal backend still generates
                  from one source image at a time.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary">Neutral pose</Badge>
                <Badge variant="secondary">Feet visible</Badge>
                <Badge variant="secondary">Arms slightly out</Badge>
                <Badge variant="secondary">Plain background preferred</Badge>
              </div>
            </div>

            <div className="rounded-3xl border border-black/10 bg-white/80 p-5 backdrop-blur">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium uppercase tracking-[0.24em] text-muted-foreground">Capture Set</p>
                  <p className="mt-1 text-2xl font-semibold">{completedCaptures}/2</p>
                </div>
                <div className="flex size-12 items-center justify-center rounded-2xl bg-secondary">
                  {isBusy ? <Loader2 className="size-5 animate-spin" /> : <ScanLine className="size-5" />}
                </div>
              </div>
              <Progress value={captureProgress} className="mb-4 h-2.5" />
              <div className="space-y-3 text-sm text-muted-foreground">
                <div className="flex items-center justify-between">
                  <span>Front view uploaded</span>
                  {captures.front ? <Check className="size-4 text-primary" /> : <span>Required</span>}
                </div>
                <div className="flex items-center justify-between">
                  <span>Side view uploaded</span>
                  {captures.side ? <Check className="size-4 text-primary" /> : <span>Recommended</span>}
                </div>
                <div className="flex items-center justify-between">
                  <span>Render photo uploaded</span>
                  {captures.render ? <Check className="size-4 text-primary" /> : <span>Optional</span>}
                </div>
                <div className="flex items-center justify-between">
                  <span>Face source ready</span>
                  {captures.face ? <Check className="size-4 text-primary" /> : <span>Optional</span>}
                </div>
                <div className="flex items-center justify-between">
                  <span>Generation ready</span>
                  {captures.front ? <Check className="size-4 text-primary" /> : <span>Waiting</span>}
                </div>
              </div>
              <div className="mt-5 flex gap-2">
                <Button type="button" className="flex-1 gap-1.5" onClick={submitBodyScan} disabled={!captures.front || isBusy}>
                  {isSubmitting ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                  Generate 3D Avatar
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={resetFlow}
                  disabled={isBusy}
                  aria-label="Clear scan photos and saved task"
                  title="Clear scan photos and saved task"
                >
                  <RotateCcw className="size-3.5" />
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/70">
          <CardHeader className="pb-3">
            <CardTitle>Pose Notes</CardTitle>
            <CardDescription>Small capture mistakes matter more here than in the garment flow.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-muted-foreground">
            <div className="rounded-2xl bg-secondary/50 p-4">
              <p className="font-medium text-foreground">What works</p>
              <p className="mt-1">Fitted clothing, even lighting, camera at torso height, and a plain wall behind you.</p>
            </div>
            <div className="rounded-2xl bg-secondary/50 p-4">
              <p className="font-medium text-foreground">What breaks reconstructions</p>
              <p className="mt-1">Mirror selfies, bent elbows hiding the waistline, cropped shoes, and strong shadows.</p>
            </div>
            <Alert>
              <AlertCircle />
              <AlertTitle>Current backend limitation</AlertTitle>
              <AlertDescription>
                fal still accepts a single generation image. Front and side photos remain the scan reference set, while
                the optional render photo can override the front image as the source used for the 3D avatar.
              </AlertDescription>
            </Alert>
            <p className="text-xs leading-5 text-muted-foreground">
              Privacy: reference and face photos stay in browser storage on this device until you clear them here or in
              Settings. They are sent to authenticated 3D generation and face-bake endpoints only when you are signed in
              and start a scan.
            </p>
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
          <CaptureCard
            view="front"
            asset={captures.front}
            busy={isBusy}
            onSelect={openFilePicker}
            onCameraCapture={() => setIsFaceCameraOpen(true)}
            onClear={clearCapture}
          />
          <CaptureCard
            view="side"
            asset={captures.side}
            busy={isBusy}
            onSelect={openFilePicker}
            onCameraCapture={() => setIsFaceCameraOpen(true)}
            onClear={clearCapture}
          />
          <CaptureCard
            view="render"
            asset={captures.render}
            busy={isBusy}
            onSelect={openFilePicker}
            onCameraCapture={() => setIsFaceCameraOpen(true)}
            onClear={clearCapture}
          />
          <CaptureCard
            view="face"
            asset={captures.face}
            busy={isBusy}
            onSelect={openFilePicker}
            onCameraCapture={() => setIsFaceCameraOpen(true)}
            onClear={clearCapture}
          />
        </div>

        <Card className="border-border/70">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <CardTitle>Scan Status</CardTitle>
                <CardDescription>Job polling is automatic while the scan is running.</CardDescription>
              </div>
              <Badge variant={statusBadgeVariant(task?.status ?? "idle")}>{statusLabel(task?.status ?? "idle")}</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-2xl border bg-secondary/30 p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-sm font-medium">Reference set</p>
                  <p className="text-sm text-muted-foreground">
                    {captures.front
                      ? captures.render
                        ? "Scan references are loaded and a dedicated render photo is ready."
                        : captures.side
                          ? "Front and side references are loaded."
                          : "Front reference is ready. Add a side view or a render photo for a fuller result."
                      : "Upload the front reference to unlock generation."}
                  </p>
                  {captures.face ? (
                    <p className="text-xs text-muted-foreground">Face source is ready for the derived GLB bake.</p>
                  ) : null}
                </div>
                <div className="flex size-10 items-center justify-center rounded-2xl bg-background">
                  {isTaskActive ? (
                    <Loader2 className="size-4 animate-spin text-muted-foreground" />
                  ) : (
                    <ScanLine className="size-4 text-muted-foreground" />
                  )}
                </div>
              </div>
            </div>

            {task?.taskId ? (
              <div className="space-y-3 rounded-2xl border p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">Request ID</p>
                    <p className="text-xs text-muted-foreground break-all">{task.taskId}</p>
                  </div>
                  {task.status !== "ready" && !task.taskId.startsWith("failed-") ? (
                    <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={refreshTask}>
                      <RefreshCw className="size-3.5" />
                      Refresh
                    </Button>
                  ) : null}
                </div>

                {task.error ? (
                  <Alert variant="destructive">
                    <AlertCircle />
                    <AlertTitle>Generation issue</AlertTitle>
                    <AlertDescription>{task.error}</AlertDescription>
                  </Alert>
                ) : null}

                <div className="space-y-2 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Front image</span>
                    <span>{captures.front ? "Ready" : "Missing"}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Provider</span>
                    <span>{task.provider?.toUpperCase() ?? "Pending"}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Side image</span>
                    <span>{captures.side ? "Ready" : "Not added"}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Render photo</span>
                    <span>{captures.render ? "Ready" : "Using front image"}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Face source</span>
                    <span>{captures.face ? "Source ready" : "Not added"}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Face bake</span>
                    <span>
                      {faceBake.status === "processing"
                        ? "Baking"
                        : faceBake.status === "ready"
                          ? "Derived GLB ready"
                          : faceBake.status === "failed"
                            ? "Failed"
                            : captures.face
                              ? user
                                ? "Waiting for model"
                                : "Sign in required"
                              : "Not requested"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Render source</span>
                    <span>{generationSourceLabel}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Mesh export</span>
                    <span>{task.status === "ready" && task.extraAssetUrls?.length ? "Available" : "Pending"}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                Upload the front view first, then start the scan. Results will appear here.
              </div>
            )}

            {metadataEntries.length ? (
              <div className="rounded-2xl border p-4">
                <p className="mb-3 text-sm font-medium">Metadata</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {metadataEntries.map((entry) => (
                    <div key={entry.key} className="rounded-xl bg-secondary/40 px-3 py-2">
                      <p className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">{entry.key}</p>
                      <p className="mt-1 text-sm font-medium">{entry.value}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
        <Card className="overflow-hidden border-border/70">
          <CardHeader className="pb-3">
            <CardTitle>3D Preview</CardTitle>
            <CardDescription>Interactive preview of the generated 3D avatar.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="aspect-square overflow-hidden rounded-3xl bg-secondary/40">
              {task?.status === "ready" && resolvedModelUrl ? (
                <NativeModelViewer
                  src={resolvedModelUrl}
                  alt="Generated 3D avatar"
                  poster={task.thumbnailUrl ?? generationPreviewAsset?.dataUrl}
                  faceOverlayUrl={captures.face?.dataUrl}
                  faceOverlayAlt="Face overlay preview"
                  className="relative h-full w-full"
                />
              ) : generationPreviewAsset ? (
                <img
                  src={generationPreviewAsset.dataUrl}
                  alt={`${generationSourceLabel} preview`}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-muted-foreground">
                  <div className="flex size-16 items-center justify-center rounded-2xl border border-dashed">
                    <ScanLine className="size-7" />
                  </div>
                  <p className="font-medium text-foreground">No model yet</p>
                  <p className="max-w-sm text-sm">
                    Capture the references, optionally add a render photo, and start generation to see the avatar here.
                  </p>
                </div>
              )}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              {captures.face
                ? !user
                  ? "Face texture baking requires sign-in. Previously generated models still preview locally."
                  : faceBake.status === "processing"
                    ? "Baking a derived GLB with the captured face texture onto the head region."
                    : faceBake.status === "ready"
                      ? "The preview is using a derived GLB with the baked face texture."
                      : faceBake.status === "failed"
                        ? faceBake.error ?? "Could not derive a face-textured GLB from this model."
                        : "A face source is attached. The app will derive a face-textured GLB once the body model is ready."
                : "Capture your face with the camera, or upload a straight-on headshot, to derive a face-textured GLB."}
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/70">
          <CardHeader className="pb-3">
            <CardTitle>Outputs</CardTitle>
            <CardDescription>Reference photos, face source, render source, and any mesh files returned by the provider.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {captures.front ? (
                <div className="overflow-hidden rounded-2xl border bg-card">
                  <img src={captures.front.dataUrl} alt="Front reference" className="aspect-[4/5] w-full object-cover" />
                  <div className="p-3">
                    <p className="text-sm font-medium">Front reference</p>
                    <p className="text-xs text-muted-foreground">{captures.front.fileName}</p>
                  </div>
                </div>
              ) : null}

              {captures.side ? (
                <div className="overflow-hidden rounded-2xl border bg-card">
                  <img src={captures.side.dataUrl} alt="Side reference" className="aspect-[4/5] w-full object-cover" />
                  <div className="p-3">
                    <p className="text-sm font-medium">Side reference</p>
                    <p className="text-xs text-muted-foreground">{captures.side.fileName}</p>
                  </div>
                </div>
              ) : null}

              {captures.render ? (
                <div className="overflow-hidden rounded-2xl border bg-card">
                  <img src={captures.render.dataUrl} alt="Render source" className="aspect-[4/5] w-full object-cover" />
                  <div className="p-3">
                    <p className="text-sm font-medium">Render source</p>
                    <p className="text-xs text-muted-foreground">{captures.render.fileName}</p>
                  </div>
                </div>
              ) : null}

              {captures.face ? (
                <div className="overflow-hidden rounded-2xl border bg-card">
                  <img src={captures.face.dataUrl} alt="Face source" className="aspect-[4/5] w-full object-cover" />
                  <div className="p-3">
                    <p className="text-sm font-medium">Face source</p>
                    <p className="text-xs text-muted-foreground">
                      {captures.face.source === "camera" ? "Captured with the front camera" : captures.face.fileName}
                    </p>
                  </div>
                </div>
              ) : null}
            </div>

            {task?.status === "ready" ? (
              <div className="space-y-3 rounded-2xl border p-4">
                {faceBake.status === "ready" && faceBake.modelUrl ? (
                  <a
                    href={faceBake.modelUrl}
                    download="face-baked-body.glb"
                    className="flex items-center justify-between rounded-xl bg-secondary/40 px-4 py-3 text-sm font-medium"
                  >
                    <span>Download face-baked GLB</span>
                    <span className="text-muted-foreground">Derived</span>
                  </a>
                ) : null}
                {task.modelUrl ? (
                  <a
                    href={task.modelUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between rounded-xl bg-secondary/40 px-4 py-3 text-sm font-medium"
                  >
                    <span>Open GLB model</span>
                    <span className="text-muted-foreground">Download</span>
                  </a>
                ) : null}
                {task.extraAssetUrls?.map((assetUrl, index) => (
                  <a
                    key={assetUrl}
                    href={assetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between rounded-xl bg-secondary/40 px-4 py-3 text-sm font-medium"
                  >
                    <span>Mesh asset {index + 1}</span>
                    <span className="text-muted-foreground">Download</span>
                  </a>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed p-6 text-sm text-muted-foreground">
                Model files will appear here after the job finishes.
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  )
}
