"use client"

import { useRef, useState, type ChangeEvent } from "react"
import { getDownloadURL, ref, uploadString } from "firebase/storage"
import { Camera, Check, Loader2, Sparkles, Upload, X } from "lucide-react"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Switch } from "@/components/ui/switch"
import { firebaseStorage } from "@/lib/firebase/client"
import type { ClothingItem, ClothingModel3d } from "@/lib/data"
import { cn } from "@/lib/utils"
import { toast } from "@/hooks/use-toast"

type DetectedItem = {
  id: string
  name: string
  category: ClothingItem["category"]
  color: string
  material: string
  warmth: number
  formality: number
  tags: string[]
  confidence: number
  approved: boolean
}

type ScanPayload = {
  error?: string
  imageAccepted?: boolean
  rejectionReason?: string
  items?: DetectedItem[]
}

type ModelTaskPayload = {
  error?: string
  taskId?: string
  status?: string
  modelUrl?: string
  thumbnailUrl?: string
  previewUrl?: string
}

type ProcessingStep = "idle" | "detecting" | "tagging" | "categorizing" | "done"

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

async function uploadSourceImage(itemId: string, imageDataUrl: string) {
  if (!firebaseStorage) {
    throw new Error("Configure Firebase Storage before generating 3D wardrobe assets.")
  }

  const imageRef = ref(firebaseStorage, `wardrobe-source-images/${itemId}.jpg`)
  await uploadString(imageRef, imageDataUrl, "data_url")
  return getDownloadURL(imageRef)
}

export function ScanContent() {
  const { addItems, updateItem } = useClosetCopilot()
  const [step, setStep] = useState<ProcessingStep>("idle")
  const [items, setItems] = useState<DetectedItem[]>([])
  const [saved, setSaved] = useState(false)
  const [generate3d, setGenerate3d] = useState(true)
  const [sourceImageDataUrl, setSourceImageDataUrl] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const syncModelTask = async (itemId: string, taskId: string) => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await sleep(4000)

      const response = await fetch(`/api/wardrobe/model?taskId=${encodeURIComponent(taskId)}`, {
        cache: "no-store",
      })
      const payload = (await response.json()) as ModelTaskPayload

      if (!response.ok) {
        updateItem(itemId, {
          model3d: {
            provider: "tripo",
            status: "failed",
            taskId,
            error: payload.error ?? "Failed to refresh 3D model status.",
          },
        })
        return
      }

      const status = normalizeModelStatus(payload.status)
      updateItem(itemId, {
        model3d: {
          provider: "tripo",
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
    }
  }

  const request3dModel = async (item: ClothingItem, imageDataUrl: string) => {
    try {
      const remoteUrl = await uploadSourceImage(item.id, imageDataUrl)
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

      const response = await fetch("/api/wardrobe/model", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ imageUrl: remoteUrl }),
      })
      const payload = (await response.json()) as ModelTaskPayload

      if (!response.ok || !payload.taskId) {
        throw new Error(payload.error ?? "Could not start the 3D model job.")
      }

      updateItem(item.id, {
        sourceImage: {
          kind: "remote-url",
          url: remoteUrl,
        },
        model3d: {
          provider: "tripo",
          status: normalizeModelStatus(payload.status),
          taskId: payload.taskId,
          requestedAt: item.model3d?.requestedAt ?? new Date().toISOString(),
        },
      })

      await syncModelTask(item.id, payload.taskId)
    } catch (error) {
      updateItem(item.id, {
        model3d: {
          provider: "tripo",
          status: "failed",
          error: error instanceof Error ? error.message : "Failed to create a 3D model.",
          requestedAt: item.model3d?.requestedAt ?? new Date().toISOString(),
        },
      })

      toast({
        title: "3D generation unavailable",
        description:
          error instanceof Error ? error.message : "The item was saved, but its 3D model could not be created.",
      })
    }
  }

  const startProcessing = async (file: File) => {
    try {
      setSaved(false)
      setItems([])
      setStep("detecting")
      await sleep(400)

      const imageDataUrl = await fileToDataUrl(file)
      setSourceImageDataUrl(imageDataUrl)
      setStep("tagging")
      await sleep(400)

      setStep("categorizing")
      const response = await fetch("/api/scan", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ imageDataUrl }),
      })

      const payload = (await response.json()) as ScanPayload
      if (!response.ok) {
        throw new Error(payload.error ?? "Failed to analyze image")
      }

      if (payload.imageAccepted === false) {
        throw new Error(
          payload.rejectionReason ?? "Use a flat lay or hanger photo with the item by itself."
        )
      }

      const detectedItems = Array.isArray(payload.items) ? payload.items : []
      if (detectedItems.length === 0) {
        throw new Error("No items detected. Try another photo with better lighting.")
      }

      setItems(
        detectedItems.map((item, index) => ({
          ...item,
          id: item.id || `detected-${Date.now()}-${index}`,
          approved: item.approved ?? true,
        }))
      )

      setStep("done")
      toast({
        title: "Scan complete",
        description: `Detected ${detectedItems.length} item${detectedItems.length === 1 ? "" : "s"}.`,
      })
    } catch (error) {
      setStep("idle")
      toast({
        title: "Scan failed",
        description: error instanceof Error ? error.message : "Could not analyze the photo.",
      })
    }
  }

  const triggerFilePicker = () => {
    fileInputRef.current?.click()
  }

  const onFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    await startProcessing(file)
    event.target.value = ""
  }

  const toggleApproval = (id: string) => {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, approved: !item.approved } : item)))
  }

  const saveApprovedItems = () => {
    const approved = items.filter((item) => item.approved)
    if (approved.length === 0) {
      toast({
        title: "No items selected",
        description: "Approve at least one item before saving.",
      })
      return
    }

    const timestamp = new Date().toISOString()
    const today = timestamp.slice(0, 10)
    const shouldAttempt3d = generate3d && approved.length === 1 && Boolean(sourceImageDataUrl)

    const generatedItems: ClothingItem[] = approved.map((item, index) => {
      const id = `scan-${Date.now()}-${index}`
      return {
        id,
        name: item.name,
        category: item.category,
        colors: [item.color],
        material: item.material,
        warmth: item.warmth,
        formality: item.formality,
        tags: item.tags.length > 0 ? item.tags : ["scanned", "ai-detected"],
        wearCount: 0,
        lastWorn: today,
        image: sourceImageDataUrl ?? "",
        sourceImage: sourceImageDataUrl
          ? {
              kind: "data-url",
              url: sourceImageDataUrl,
            }
          : undefined,
        model3d: generate3d
          ? shouldAttempt3d
            ? {
                provider: "tripo",
                status: "queued",
                requestedAt: timestamp,
              }
            : {
                provider: "tripo",
                status: "blocked",
                requestedAt: timestamp,
                error:
                  approved.length !== 1
                    ? "3D generation currently requires exactly one approved clothing item per photo."
                    : "The source image is missing.",
              }
          : {
              provider: "tripo",
              status: "not_requested",
            },
        createdAt: timestamp,
        season: "All",
      }
    })

    addItems(generatedItems)
    setSaved(true)

    if (generate3d && approved.length !== 1) {
      toast({
        title: "Saved without 3D generation",
        description: "For 3D wardrobe models, upload one clothing item per image.",
      })
    } else {
      toast({
        title: "Closet updated",
        description: `Saved ${generatedItems.length} items to your wardrobe.`,
      })
    }

    if (shouldAttempt3d && sourceImageDataUrl) {
      void request3dModel(generatedItems[0], sourceImageDataUrl)
    }
  }

  const approvedCount = items.filter((item) => item.approved).length

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Scan & Add</h1>
        <p className="text-sm text-muted-foreground">
          Add clothing items to your closet by uploading flat lays or hanger shots
        </p>
      </div>

      {step === "idle" && (
        <Card className="border-dashed border-2">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-secondary">
              <Upload className="size-6 text-muted-foreground" />
            </div>
            <p className="mb-1 font-medium">Drop photos here or click to upload</p>
            <p className="mb-4 max-w-sm text-sm text-muted-foreground">
              Best results come from one clothing item per image, good lighting, and no person wearing it.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={onFileSelected}
            />
            <div className="flex gap-2">
              <Button onClick={triggerFilePicker} className="gap-1.5">
                <Upload className="size-3.5" />
                Upload Photos
              </Button>
              <Button variant="outline" onClick={triggerFilePicker} className="gap-1.5">
                <Camera className="size-3.5" />
                Take Photo
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step !== "idle" && step !== "done" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Processing your photos...</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ProcessingStepRow
              label="Detecting items"
              status={
                step === "detecting"
                  ? "active"
                  : step === "tagging" || step === "categorizing"
                    ? "done"
                    : "pending"
              }
            />
            <ProcessingStepRow
              label="Tagging colors"
              status={step === "tagging" ? "active" : step === "categorizing" ? "done" : "pending"}
            />
            <ProcessingStepRow
              label="Categorizing"
              status={step === "categorizing" ? "active" : "pending"}
            />
            <Progress value={step === "detecting" ? 33 : step === "tagging" ? 66 : 90} className="h-1.5" />
          </CardContent>
        </Card>
      )}

      {step === "done" && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-accent" />
            <h3 className="font-medium">Found {items.length} items - Review & confirm</h3>
          </div>

          <Card>
            <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="text-sm font-medium">Generate a 3D wardrobe model</p>
                <p className="text-sm text-muted-foreground">
                  Works best when the photo contains exactly one standalone clothing item.
                </p>
              </div>
              <Switch checked={generate3d} onCheckedChange={setGenerate3d} aria-label="Generate 3D wardrobe model" />
            </CardContent>
          </Card>

          <div className="space-y-2">
            {items.map((item) => (
              <Card key={item.id} className={cn("py-3", !item.approved && "opacity-50")}>
                <CardContent className="flex items-center gap-3">
                  <div className="size-12 shrink-0 overflow-hidden rounded-lg bg-secondary/60">
                    {sourceImageDataUrl ? (
                      <img src={sourceImageDataUrl} alt={item.name} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full items-center justify-center">
                        <div className="size-6 rounded bg-muted" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{item.name}</p>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <Badge variant="secondary" className="py-0 text-[10px]">
                        {item.category}
                      </Badge>
                      <Badge variant="secondary" className="py-0 text-[10px]">
                        {item.color}
                      </Badge>
                      <span className="ml-auto text-[10px] text-muted-foreground">
                        {item.confidence}% confidence
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      size="icon-sm"
                      variant={item.approved ? "default" : "outline"}
                      className="size-7 rounded-full"
                      onClick={() => toggleApproval(item.id)}
                      aria-label={item.approved ? "Approved" : "Approve"}
                    >
                      <Check className="size-3.5" />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant={!item.approved ? "destructive" : "outline"}
                      className="size-7 rounded-full"
                      onClick={() => toggleApproval(item.id)}
                      aria-label="Reject"
                    >
                      <X className="size-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Button className="w-full gap-1.5" onClick={saveApprovedItems} disabled={saved}>
            <Check className="size-3.5" />
            {saved ? "Saved to Closet" : `Save ${approvedCount} items to Closet`}
          </Button>
        </div>
      )}
    </div>
  )
}

function ProcessingStepRow({
  label,
  status,
}: {
  label: string
  status: "pending" | "active" | "done"
}) {
  return (
    <div className="flex items-center gap-3">
      <div
        className={cn(
          "flex size-6 shrink-0 items-center justify-center rounded-full",
          status === "done" && "bg-accent text-accent-foreground",
          status === "active" && "bg-accent/20 text-accent",
          status === "pending" && "bg-secondary text-muted-foreground"
        )}
      >
        {status === "done" ? (
          <Check className="size-3.5" />
        ) : status === "active" ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <div className="size-2 rounded-full bg-muted-foreground/40" />
        )}
      </div>
      <span
        className={cn(
          "text-sm",
          status === "active" && "font-medium",
          status === "pending" && "text-muted-foreground"
        )}
      >
        {label}
      </span>
    </div>
  )
}
