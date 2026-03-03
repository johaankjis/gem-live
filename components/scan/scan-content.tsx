"use client"

import { useRef, useState, type ChangeEvent } from "react"
import {
  Upload,
  Camera,
  Check,
  X,
  Loader2,
  ImagePlus,
  Film,
  Sparkles,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Progress } from "@/components/ui/progress"
import { cn } from "@/lib/utils"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"
import { toast } from "@/hooks/use-toast"
import type { ClothingItem } from "@/lib/data"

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

export function ScanContent() {
  const { addItems } = useClosetCopilot()
  const [step, setStep] = useState<ProcessingStep>("idle")
  const [items, setItems] = useState<DetectedItem[]>([])
  const [saved, setSaved] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const startProcessing = async (file: File) => {
    try {
      setSaved(false)
      setItems([])
      setStep("detecting")
      await sleep(400)

      const imageDataUrl = await fileToDataUrl(file)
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

      const payload = (await response.json()) as { error?: string; items?: DetectedItem[] }
      if (!response.ok) {
        throw new Error(payload.error ?? "Failed to analyze image")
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
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, approved: !item.approved } : item
      )
    )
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

    const today = new Date().toISOString().slice(0, 10)
    const generatedItems: ClothingItem[] = approved.map((item, index) => ({
      id: `scan-${Date.now()}-${index}`,
      name: item.name,
      category: item.category,
      colors: [item.color],
      material: item.material,
      warmth: item.warmth,
      formality: item.formality,
      tags: item.tags.length > 0 ? item.tags : ["scanned", "ai-detected"],
      wearCount: 0,
      lastWorn: today,
      image: "/placeholder.jpg",
      season: "All",
    }))

    addItems(generatedItems)
    setSaved(true)
    toast({
      title: "Closet updated",
      description: `Saved ${generatedItems.length} items to your wardrobe.`,
    })
  }

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Scan & Add</h1>
        <p className="text-sm text-muted-foreground">
          Add clothing items to your closet by uploading photos
        </p>
      </div>

      <Tabs defaultValue="upload" className="space-y-4">
        <TabsList>
          <TabsTrigger value="upload" className="gap-1.5">
            <ImagePlus className="size-3.5" />
            Upload Photos
          </TabsTrigger>
          <TabsTrigger value="batch" className="gap-1.5">
            <Film className="size-3.5" />
            Closet Scan (Batch)
          </TabsTrigger>
        </TabsList>

        <TabsContent value="upload" className="space-y-4">
          {/* Upload area */}
          {step === "idle" && (
            <Card className="border-dashed border-2">
              <CardContent className="flex flex-col items-center justify-center py-16 text-center">
                <div className="size-14 rounded-2xl bg-secondary flex items-center justify-center mb-4">
                  <Upload className="size-6 text-muted-foreground" />
                </div>
                <p className="font-medium mb-1">Drop photos here or click to upload</p>
                <p className="text-sm text-muted-foreground mb-4 max-w-sm">
                  For best results: good lighting, one item per photo, flat lay or hanger shots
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

          {/* Processing stepper */}
          {step !== "idle" && step !== "done" && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Processing your photos...</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <ProcessingStepRow
                  label="Detecting items"
                  status={step === "detecting" ? "active" : step === "tagging" || step === "categorizing" ? "done" : "pending"}
                />
                <ProcessingStepRow
                  label="Tagging colors"
                  status={step === "tagging" ? "active" : step === "categorizing" ? "done" : step === "detecting" ? "pending" : "pending"}
                />
                <ProcessingStepRow
                  label="Categorizing"
                  status={step === "categorizing" ? "active" : "pending"}
                />
                <Progress
                  value={
                    step === "detecting" ? 33 : step === "tagging" ? 66 : 90
                  }
                  className="h-1.5"
                />
              </CardContent>
            </Card>
          )}

          {/* Review list */}
          {step === "done" && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-accent" />
                <h3 className="font-medium">
                  Found {items.length} items - Review & confirm
                </h3>
              </div>

              <div className="space-y-2">
                {items.map((item) => (
                  <Card key={item.id} className={cn("py-3", !item.approved && "opacity-50")}>
                    <CardContent className="flex items-center gap-3">
                      <div className="size-12 rounded-lg bg-secondary/60 shrink-0 flex items-center justify-center">
                        <div className="size-6 rounded bg-muted" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{item.name}</p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <Badge variant="secondary" className="text-[10px] py-0">
                            {item.category}
                          </Badge>
                          <Badge variant="secondary" className="text-[10px] py-0">
                            {item.color}
                          </Badge>
                          <span className="text-[10px] text-muted-foreground ml-auto">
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
                {saved
                  ? "Saved to Closet"
                  : `Save ${items.filter((i) => i.approved).length} items to Closet`}
              </Button>
            </div>
          )}
        </TabsContent>

        <TabsContent value="batch" className="space-y-4">
          <Card className="border-dashed border-2">
            <CardContent className="flex flex-col items-center justify-center py-16 text-center">
              <div className="size-14 rounded-2xl bg-secondary flex items-center justify-center mb-4">
                <Film className="size-6 text-muted-foreground" />
              </div>
              <p className="font-medium mb-1">Upload a closet video or multiple photos</p>
              <p className="text-sm text-muted-foreground mb-4 max-w-sm">
                Record a short video panning across your closet, or upload multiple photos at once
              </p>
              <div className="flex gap-2">
                <Button className="gap-1.5">
                  <Film className="size-3.5" />
                  Upload Video
                </Button>
                <Button variant="outline" className="gap-1.5">
                  <ImagePlus className="size-3.5" />
                  Upload Photos
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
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
          "size-6 rounded-full flex items-center justify-center shrink-0",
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
