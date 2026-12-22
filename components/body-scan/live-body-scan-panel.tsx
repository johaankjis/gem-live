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
  Sparkles,
  Upload,
} from "lucide-react"
import { FaceCameraCaptureDialog, type FaceCameraCaptureValue } from "@/components/body-scan/face-camera-capture-dialog"
import { NativeModelViewer } from "@/components/closet/native-model-viewer"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"
import { authenticatedFetch, parseProviderApiError, readJsonSafe } from "@/lib/client/api-auth"
import { requestFaceBakedBodyModel } from "@/lib/client/body-model-face-bake"
import {
  LIVE_BODY_SCAN_CAPTURE_STORAGE_KEY,
  LIVE_BODY_SCAN_TASK_STORAGE_KEY,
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
  source: "live" | "upload" | "camera"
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
const CAPTURE_STORAGE_KEY = LIVE_BODY_SCAN_CAPTURE_STORAGE_KEY
const TASK_STORAGE_KEY = LIVE_BODY_SCAN_TASK_STORAGE_KEY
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

function normalizeStoredCaptureAsset(asset: Partial<CaptureAsset> | undefined, allowedSources: CaptureAsset["source"][]) {
  if (!asset?.dataUrl || !asset?.fileName) return undefined
  if (!allowedSources.includes(asset.source as CaptureAsset["source"])) return undefined

  return {
    dataUrl: asset.dataUrl,
    fileName: asset.fileName,
    source: asset.source as CaptureAsset["source"],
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

function getCaptureCopy(view: UploadSlot) {
  if (view === "front") {
    return {
      title: "Front View",
      description: "Required. Full body in frame, neutral pose, arms slightly away from the torso.",
      requirementLabel: "Required",
      supportsLiveCapture: true,
    }
  }

  if (view === "side") {
    return {
      title: "Side View",
      description: "Optional but recommended. Turn 90 degrees and keep both feet visible.",
      requirementLabel: "Recommended",
      supportsLiveCapture: true,
    }
  }

  if (view === "render") {
    return {
      title: "Render Photo",
      description:
        "Optional. Upload a stronger full-body photo to use as the actual 3D avatar render source.",
      requirementLabel: "Optional",
      supportsLiveCapture: false,
    }
  }

  return {
    title: "Face Capture",
    description:
      "Optional. Use your front camera for a centered face check, or upload a straight-on headshot as fallback.",
    requirementLabel: "Optional",
    supportsLiveCapture: false,
  }
}

function CaptureCard({
  view,
  asset,
  busy,
  isLive,
  onCapture,
  onCameraCapture,
  onUpload,
  onClear,
}: {
  view: UploadSlot
  asset?: CaptureAsset
  busy: boolean
  isLive: boolean
  onCapture: (view: CaptureView) => void
  onCameraCapture: () => void
  onUpload: (view: UploadSlot) => void
  onClear: (view: UploadSlot) => void
}) {
  const { title, description, requirementLabel, supportsLiveCapture } = getCaptureCopy(view)
  const liveCaptureView = view === "render" || view === "face" ? null : view
  const supportsCameraCapture = view === "face"

  return (
    <div className="space-y-3 rounded-2xl border p-3">
      <div className="relative aspect-[4/5] overflow-hidden rounded-xl bg-secondary/40">
        {asset ? (
          <img src={asset.dataUrl} alt={`${title} preview`} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center">
            <div className="flex size-12 items-center justify-center rounded-2xl border border-dashed bg-background/80">
              <ImagePlus className="size-5 text-muted-foreground" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium">{title}</p>
              <p className="text-xs text-muted-foreground">{description}</p>
            </div>
          </div>
        )}

        <div className="absolute left-2 top-2 flex gap-2">
          <Badge variant={asset ? "default" : "secondary"}>{asset ? "Ready" : "Waiting"}</Badge>
          <Badge variant="outline">{requirementLabel}</Badge>
        </div>
      </div>

      <div className="space-y-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
        {asset ? (
          <p className="text-[11px] text-muted-foreground">
            {asset.source === "live"
              ? "Captured from Gemini Live"
              : asset.source === "camera"
                ? "Captured with the front camera"
                : asset.fileName}
          </p>
        ) : null}
      </div>

      <div
        className={cn(
          "grid gap-2",
          supportsLiveCapture || supportsCameraCapture ? "sm:grid-cols-2" : "sm:grid-cols-1"
        )}
      >
        {supportsLiveCapture ? (
          <Button
            type="button"
            variant="outline"
            className="gap-1.5"
            onClick={() => {
              if (liveCaptureView) {
                onCapture(liveCaptureView)
              }
            }}
            disabled={busy || !isLive}
          >
            <Camera className="size-3.5" />
            Capture Live
          </Button>
        ) : null}
        {supportsCameraCapture ? (
          <Button type="button" variant="outline" className="gap-1.5" onClick={onCameraCapture} disabled={busy}>
            <Camera className="size-3.5" />
            {asset?.source === "camera" ? "Retake" : "Use Camera"}
          </Button>
        ) : null}
        <Button type="button" className="gap-1.5" onClick={() => onUpload(view)} disabled={busy}>
          <Upload className="size-3.5" />
          Upload
        </Button>
      </div>

      {asset ? (
        <Button type="button" variant="ghost" className="w-full text-xs" onClick={() => onClear(view)} disabled={busy}>
          Clear {title}
        </Button>
      ) : null}
    </div>
  )
}

export function LiveBodyScanPanel({
  isLive,
  captureLiveImage,
}: {
  isLive: boolean
  captureLiveImage: (view: CaptureView) => Promise<string>
}) {
  const { user, authReady, isSyncing, isFirebaseConfigured, signInWithGoogle } = useClosetCopilot()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const lastFaceBakeKeyRef = useRef<string | null>(null)
  const [pendingUploadSlot, setPendingUploadSlot] = useState<UploadSlot>("front")
  const [captures, setCaptures] = useState<BodyScanCaptures>({})
  const [isCaptureHydrated, setIsCaptureHydrated] = useState(false)
  const [isTaskHydrated, setIsTaskHydrated] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [isCapturingLive, setIsCapturingLive] = useState(false)
  const [isFaceCameraOpen, setIsFaceCameraOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [pollAttempt, setPollAttempt] = useState(0)
  const [task, setTask] = useState<BodyScanTask | null>(null)
  const [faceBake, setFaceBake] = useState<FaceBakeState>({ status: "idle" })

  const metadataEntries = useMemo(() => getMetadataEntries(task?.metadata), [task?.metadata])
  const captureCount = Number(Boolean(captures.front)) + Number(Boolean(captures.side))
  const captureProgress = (captureCount / 2) * 100
  const isTaskActive = task?.status === "queued" || task?.status === "processing"
  const isBusy = isUploading || isCapturingLive || isSubmitting || (isTaskActive && Boolean(user))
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

      const front = normalizeStoredCaptureAsset(parsed.front, ["live", "upload"])
      const side = normalizeStoredCaptureAsset(parsed.side, ["live", "upload"])
      const render = normalizeStoredCaptureAsset(parsed.render, ["upload"])
      const face = normalizeStoredCaptureAsset(parsed.face, ["upload", "camera"])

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
        description: "Live body scan photos could not be persisted locally. Clear older media in Settings to free space.",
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

  const openUploadPicker = (view: UploadSlot) => {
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
      setIsUploading(true)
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
      setIsUploading(false)
    }
  }

  const handleLiveCapture = async (view: CaptureView) => {
    try {
      setIsCapturingLive(true)
      const dataUrl = await captureLiveImage(view)
      setCaptures((current) => ({
        ...current,
        [view]: {
          dataUrl,
          fileName: `${view}-live-capture.jpg`,
          source: "live",
        },
      }))
      setTask(null)
      setPollAttempt(0)
      toast({
        title: `${view === "front" ? "Front" : "Side"} frame captured`,
        description: "Gemini can keep guiding the next pose while this reference is saved.",
      })
    } catch (error) {
      toast({
        title: "Live capture failed",
        description: error instanceof Error ? error.message : "Could not capture the current frame.",
      })
    } finally {
      setIsCapturingLive(false)
    }
  }

  const clearCapture = (view: UploadSlot) => {
    if (isBusy) return
    setCaptures((current) => ({ ...current, [view]: undefined }))
    if (shouldResetGeneratedModel(view)) {
      setTask(null)
      setPollAttempt(0)
    }
  }

  const clearAllScanData = () => {
    if (isBusy) return
    setCaptures({})
    setTask(null)
    setPollAttempt(0)
    lastFaceBakeKeyRef.current = null
    setFaceBake((current) => {
      revokeObjectUrl(current.modelUrl)
      return { status: "idle" }
    })
    safeRemoveStorageItem(CAPTURE_STORAGE_KEY)
    safeRemoveStorageItem(TASK_STORAGE_KEY)
    toast({
      title: "Live scan media cleared",
      description: "Removed saved live body scan photos and task state from this browser.",
    })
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

  const refreshTask = async () => {
    if (!task?.taskId || task.status === "ready" || task.taskId.startsWith("failed-")) return
    if (!user) {
      toast({
        title: "Sign in required",
        description: "Sign in to check the status of your 3D body scan task.",
      })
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

  const submitBodyScan = async () => {
    if (!captures.front) {
      toast({
        title: "Front view required",
        description: "Capture or upload the front view before starting the body scan.",
      })
      return
    }

    if (!user) {
      toast({
        title: "Sign in required",
        description: isFirebaseConfigured
          ? "Sign in with Google before starting 3D avatar generation."
          : "3D avatar generation requires Firebase sign-in and provider configuration.",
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
        throw await parseProviderApiError(response, "Could not start the body scan job.", {
          feature: "3D body scan",
        })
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
        title: captures.render ? "Avatar render started" : captures.side ? "Body scan started" : "Front-view body scan started",
        description: captures.render
          ? "Your uploaded render photo will drive the 3D avatar while the front and side references stay attached."
          : captures.side
            ? "Front and side references are saved for this scan session."
            : "The current FAL model uses the front view. The side capture is kept for later review and future upgrades.",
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

  return (
    <div className="space-y-4">
      <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileSelected} />
      <FaceCameraCaptureDialog
        open={isFaceCameraOpen}
        onOpenChange={setIsFaceCameraOpen}
        onCapture={handleFaceCameraSaved}
      />

      <Card className="border-border/70">
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <CardTitle>Body Scan</CardTitle>
              <CardDescription>
                Use Gemini Live for the scan references, then optionally upload a dedicated photo for the final 3D render.
              </CardDescription>
            </div>
            <Badge variant="outline">{isLive ? "Live capture ready" : "Upload only"}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-2xl border bg-secondary/20 p-4">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">Capture Set</p>
                <p className="mt-1 text-2xl font-semibold">{captureCount}/2</p>
              </div>
              <div className="flex size-10 items-center justify-center rounded-2xl bg-background">
                {isBusy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
              </div>
            </div>
            <Progress value={captureProgress} className="h-2.5" />
            <div className="mt-3 space-y-2 text-sm text-muted-foreground">
              <div className="flex items-center justify-between">
                <span>Front view</span>
                {captures.front ? <Check className="size-4 text-primary" /> : <span>Required</span>}
              </div>
              <div className="flex items-center justify-between">
                <span>Side view</span>
                {captures.side ? <Check className="size-4 text-primary" /> : <span>Recommended</span>}
              </div>
              <div className="flex items-center justify-between">
                <span>Render photo</span>
                {captures.render ? <Check className="size-4 text-primary" /> : <span>Optional</span>}
              </div>
              <div className="flex items-center justify-between">
                <span>Face source</span>
                {captures.face ? <Check className="size-4 text-primary" /> : <span>Optional</span>}
              </div>
            </div>
          </div>

          <div className="grid gap-4">
            <CaptureCard
              view="front"
              asset={captures.front}
              busy={isBusy}
              isLive={isLive}
              onCapture={handleLiveCapture}
              onCameraCapture={() => setIsFaceCameraOpen(true)}
              onUpload={openUploadPicker}
              onClear={clearCapture}
            />
            <CaptureCard
              view="side"
              asset={captures.side}
              busy={isBusy}
              isLive={isLive}
              onCapture={handleLiveCapture}
              onCameraCapture={() => setIsFaceCameraOpen(true)}
              onUpload={openUploadPicker}
              onClear={clearCapture}
            />
            <CaptureCard
              view="render"
              asset={captures.render}
              busy={isBusy}
              isLive={isLive}
              onCapture={handleLiveCapture}
              onCameraCapture={() => setIsFaceCameraOpen(true)}
              onUpload={openUploadPicker}
              onClear={clearCapture}
            />
            <CaptureCard
              view="face"
              asset={captures.face}
              busy={isBusy}
              isLive={isLive}
              onCapture={handleLiveCapture}
              onCameraCapture={() => setIsFaceCameraOpen(true)}
              onUpload={openUploadPicker}
              onClear={clearCapture}
            />
          </div>

          {authReady && !user ? (
            <Alert>
              <AlertCircle />
              <AlertTitle>{isFirebaseConfigured ? "Sign in required for 3D generation" : "Local mode active"}</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {isFirebaseConfigured
                    ? "Stage or upload photos locally, then sign in with Google to generate a 3D avatar or bake a face texture."
                    : "Firebase auth is not configured locally. You can stage photos locally; 3D avatar generation requires sign-in and provider credentials."}
                </span>
                {isFirebaseConfigured ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isSyncing}
                    onClick={() => void signInWithGoogle()}
                  >
                    Sign in with Google
                  </Button>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}

          {!isLive ? (
            <Alert>
              <AlertCircle />
              <AlertTitle>Live session not active</AlertTitle>
              <AlertDescription>
                Start Gemini Live in Body Scan mode to capture directly from the camera, or keep using uploads.
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button type="button" className="gap-1.5" onClick={submitBodyScan} disabled={!captures.front || isBusy}>
              {isSubmitting ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
              Generate 3D Avatar
            </Button>
            {task?.taskId && task.status !== "ready" && !task.taskId.startsWith("failed-") ? (
              <Button type="button" variant="outline" className="gap-1.5" onClick={refreshTask}>
                <RefreshCw className="size-3.5" />
                Refresh
              </Button>
            ) : null}
            {captures.front || captures.side || captures.render || captures.face || task ? (
              <Button
                type="button"
                variant="outline"
                className="gap-1.5"
                onClick={clearAllScanData}
                disabled={isBusy}
              >
                <RotateCcw className="size-3.5" />
                Clear scan data
              </Button>
            ) : null}
          </div>

          <p className="text-xs leading-5 text-muted-foreground">
            Privacy: live body scan photos stay in this browser until cleared here or in Settings. They are sent to
            authenticated 3D generation and face-bake endpoints only when you are signed in.
          </p>
        </CardContent>
      </Card>

      <Card className="border-border/70">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <CardTitle>Scan Result</CardTitle>
              <CardDescription>FAL task status, face bake, render source, metadata, and 3D preview.</CardDescription>
            </div>
            <Badge variant={statusBadgeVariant(task?.status ?? "idle")}>{statusLabel(task?.status ?? "idle")}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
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
                  <Sparkles className="size-6" />
                </div>
                <p className="font-medium text-foreground">No 3D avatar yet</p>
                <p className="max-w-sm text-sm">
                  Capture the references, optionally add a render photo, then start the scan to generate the preview.
                </p>
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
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

          {task?.taskId ? (
            <div className="space-y-3 rounded-2xl border p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">Request ID</p>
                  <p className="text-xs break-all text-muted-foreground">{task.taskId}</p>
                </div>
                <Badge variant="outline">{task.provider?.toUpperCase() ?? "Pending"}</Badge>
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
                  <span className="text-muted-foreground">Side image</span>
                  <span>{captures.side ? "Ready" : "Not added"}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Render photo</span>
                  <span>{captures.render ? "Ready" : "Using front image"}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Face source</span>
                  <span>{captures.face ? "Ready" : "Not added"}</span>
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
          ) : null}

          {metadataEntries.length ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {metadataEntries.map((entry) => (
                <div key={entry.key} className="rounded-xl border bg-secondary/30 px-3 py-2">
                  <p className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">{entry.key}</p>
                  <p className="mt-1 text-sm font-medium">{entry.value}</p>
                </div>
              ))}
            </div>
          ) : null}

          {task?.status === "ready" ? (
            <div className="space-y-2">
              {faceBake.status === "ready" && faceBake.modelUrl ? (
                <a
                  href={faceBake.modelUrl}
                  download="face-baked-body.glb"
                  className={cn(
                    "flex items-center justify-between rounded-xl border bg-secondary/30 px-4 py-3 text-sm font-medium",
                    "transition-colors hover:bg-secondary/45"
                  )}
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
                  className={cn(
                    "flex items-center justify-between rounded-xl border bg-secondary/30 px-4 py-3 text-sm font-medium",
                    "transition-colors hover:bg-secondary/45"
                  )}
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
                  className={cn(
                    "flex items-center justify-between rounded-xl border bg-secondary/30 px-4 py-3 text-sm font-medium",
                    "transition-colors hover:bg-secondary/45"
                  )}
                >
                  <span>Mesh asset {index + 1}</span>
                  <span className="text-muted-foreground">Download</span>
                </a>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
