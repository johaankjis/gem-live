"use client"

import { useState } from "react"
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

const detectedItems = [
  {
    id: "d1",
    name: "Black Hoodie",
    category: "Tops",
    color: "Black",
    confidence: 94,
    approved: true,
  },
  {
    id: "d2",
    name: "Blue Denim Jacket",
    category: "Outerwear",
    color: "Blue",
    confidence: 88,
    approved: true,
  },
  {
    id: "d3",
    name: "White T-Shirt",
    category: "Tops",
    color: "White",
    confidence: 91,
    approved: false,
  },
]

type ProcessingStep = "idle" | "detecting" | "tagging" | "categorizing" | "done"

function toCategory(value: string): ClothingItem["category"] {
  if (value === "Top") return "Tops"
  if (value === "Bottom") return "Bottoms"
  if (value === "Shoe") return "Shoes"
  if (value === "Jacket") return "Outerwear"
  if (value === "Accessory") return "Accessories"
  if (value === "Tops" || value === "Bottoms" || value === "Shoes" || value === "Outerwear" || value === "Accessories") {
    return value
  }

  return "Tops"
}

export function ScanContent() {
  const { addItems } = useClosetCopilot()
  const [step, setStep] = useState<ProcessingStep>("idle")
  const [items, setItems] = useState(detectedItems)
  const [saved, setSaved] = useState(false)

  const startProcessing = () => {
    setSaved(false)
    setStep("detecting")
    setTimeout(() => setStep("tagging"), 1200)
    setTimeout(() => setStep("categorizing"), 2400)
    setTimeout(() => setStep("done"), 3600)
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
      category: toCategory(item.category),
      colors: [item.color],
      material: "Unknown",
      warmth: item.category === "Outerwear" ? 7 : item.category === "Shoes" ? 3 : 5,
      formality: item.category === "Shoes" ? 5 : item.category === "Outerwear" ? 6 : 4,
      tags: ["scanned", "ai-detected"],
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
                <div className="flex gap-2">
                  <Button onClick={startProcessing} className="gap-1.5">
                    <Upload className="size-3.5" />
                    Upload Photos
                  </Button>
                  <Button variant="outline" onClick={startProcessing} className="gap-1.5">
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
