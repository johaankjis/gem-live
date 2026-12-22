"use client"

import { useState } from "react"
import { AlertCircle, Download, Shield, Trash2, User, Palette, Thermometer } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Slider } from "@/components/ui/slider"
import { cn } from "@/lib/utils"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"
import { toast } from "@/hooks/use-toast"

const colorPreferences = [
  { name: "Black", hex: "#1a1a1a" },
  { name: "Navy", hex: "#1e3a5f" },
  { name: "White", hex: "#f5f5f5" },
  { name: "Grey", hex: "#9ca3af" },
  { name: "Olive", hex: "#6b8e23" },
  { name: "Brown", hex: "#8b4513" },
  { name: "Burgundy", hex: "#800020" },
  { name: "Cream", hex: "#fffdd0" },
]

export function SettingsContent() {
  const {
    user,
    authReady,
    isSyncing,
    syncError,
    items,
    outfits,
    liveCaptures,
    signInWithGoogle,
    signOut,
    isFirebaseConfigured,
    clearAllCapturedMedia,
    clearLocalClosetState,
  } = useClosetCopilot()
  const [selectedColors, setSelectedColors] = useState(["Black", "Navy", "White"])
  const [tempUnit, setTempUnit] = useState("fahrenheit")
  const [fitPreference, setFitPreference] = useState([5])
  const [formalityDefault, setFormalityDefault] = useState([4])

  const handleSignIn = async () => {
    try {
      await signInWithGoogle()
      toast({
        title: "Signed in",
        description: "Your wardrobe now syncs with Firestore.",
      })
    } catch (error) {
      toast({
        title: "Sign in failed",
        description: error instanceof Error ? error.message : "Could not sign in with Google.",
      })
    }
  }

  const handleSignOut = async () => {
    try {
      await signOut()
      toast({
        title: "Signed out",
        description: "Switched back to local mode on this device.",
      })
    } catch (error) {
      toast({
        title: "Sign out failed",
        description: error instanceof Error ? error.message : "Could not sign out.",
      })
    }
  }

  const handleExportData = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      mode: user ? "firebase-synced" : "local",
      preferences: {
        selectedColors,
        tempUnit,
        fitPreference: fitPreference[0],
        formalityDefault: formalityDefault[0],
      },
      items,
      outfits,
      queuedLiveCaptureCount: liveCaptures.length,
    }

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = "closet-copilot-export.json"
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)

    toast({
      title: "Export ready",
      description: `Downloaded ${items.length} wardrobe items and ${outfits.length} outfits.`,
    })
  }

  const handleClearCapturedMedia = () => {
    clearAllCapturedMedia()
    toast({
      title: "Captured media cleared",
      description: "Removed queued live captures and saved body-scan photos from this browser.",
    })
  }

  const handleClearLocalWardrobe = () => {
    clearLocalClosetState()
    toast({
      title: "Local wardrobe cleared",
      description: "Removed locally saved closet items and outfits from this browser.",
    })
  }

  const toggleColor = (color: string) => {
    setSelectedColors((prev) =>
      prev.includes(color) ? prev.filter((c) => c !== color) : [...prev, color]
    )
  }

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Customize your Closet Copilot experience
        </p>
      </div>

      {/* Profile */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <User className="size-4" />
            Profile
          </CardTitle>
          <CardDescription>Your account information</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-4">
            <div className="size-16 rounded-full bg-accent text-accent-foreground flex items-center justify-center text-xl font-semibold">
              {(user?.displayName?.[0] ?? user?.email?.[0] ?? "G").toUpperCase()}
            </div>
            <div>
              <p className="font-medium">{user?.displayName ?? "Guest User"}</p>
              <p className="text-sm text-muted-foreground">{user?.email ?? "Not signed in"}</p>
              <Badge variant="secondary" className="mt-1 text-[10px]">
                {user ? "Firebase Synced" : "Local Mode"}
              </Badge>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!isFirebaseConfigured && (
              <Badge variant="destructive" className="text-[10px]">
                Firebase config missing
              </Badge>
            )}
            {isSyncing && (
              <Badge variant="secondary" className="text-[10px]">
                Syncing...
              </Badge>
            )}
          </div>
          {syncError ? (
            <Alert variant="destructive">
              <AlertCircle className="size-4" />
              <AlertTitle>Sync warning</AlertTitle>
              <AlertDescription>{syncError}</AlertDescription>
            </Alert>
          ) : null}
          {user ? (
            <Button variant="outline" className="w-full sm:w-auto" onClick={handleSignOut} disabled={isSyncing}>
              Sign Out
            </Button>
          ) : (
            <Button
              className="w-full sm:w-auto"
              onClick={handleSignIn}
              disabled={!authReady || isSyncing || !isFirebaseConfigured}
            >
              Sign In with Google
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Style Preferences */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Palette className="size-4" />
            Style Preferences
          </CardTitle>
          <CardDescription>Help the AI understand your taste</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Favorite colors */}
          <div className="space-y-2">
            <Label>Favorite Colors</Label>
            <div className="flex flex-wrap gap-2">
              {colorPreferences.map((color) => (
                <button
                  key={color.name}
                  onClick={() => toggleColor(color.name)}
                  className={cn(
                    "flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-xs font-medium transition-colors",
                    selectedColors.includes(color.name)
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background text-muted-foreground hover:border-foreground/20"
                  )}
                >
                  <span
                    className="size-3 rounded-full border"
                    style={{ backgroundColor: color.hex }}
                  />
                  {color.name}
                </button>
              ))}
            </div>
          </div>

          <Separator />

          {/* Fit preference */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Fit Preference</Label>
              <span className="text-xs text-muted-foreground">
                {fitPreference[0] <= 3 ? "Slim" : fitPreference[0] <= 6 ? "Regular" : "Relaxed"}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-muted-foreground">Slim</span>
              <Slider value={fitPreference} onValueChange={setFitPreference} max={10} step={1} className="flex-1" />
              <span className="text-xs text-muted-foreground">Relaxed</span>
            </div>
          </div>

          {/* Default formality */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Default Formality</Label>
              <span className="text-xs text-muted-foreground">
                {formalityDefault[0] <= 3 ? "Casual" : formalityDefault[0] <= 6 ? "Smart Casual" : "Formal"}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-muted-foreground">Casual</span>
              <Slider value={formalityDefault} onValueChange={setFormalityDefault} max={10} step={1} className="flex-1" />
              <span className="text-xs text-muted-foreground">Formal</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Default Occasion */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Default Occasion</CardTitle>
          <CardDescription>Used for outfit recommendations when no occasion is selected</CardDescription>
        </CardHeader>
        <CardContent>
          <Select defaultValue="casual">
            <SelectTrigger className="w-full max-w-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="casual">Casual</SelectItem>
              <SelectItem value="business-casual">Business Casual</SelectItem>
              <SelectItem value="formal">Formal</SelectItem>
              <SelectItem value="date-night">Date Night</SelectItem>
              <SelectItem value="gym">Gym</SelectItem>
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {/* Units */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Thermometer className="size-4" />
            Units & Preferences
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <Label>Temperature Unit</Label>
              <p className="text-xs text-muted-foreground">Used for weather display</p>
            </div>
            <Select value={tempUnit} onValueChange={setTempUnit}>
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="fahrenheit">Fahrenheit</SelectItem>
                <SelectItem value="celsius">Celsius</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <Separator />

          <div className="flex items-center justify-between">
            <div>
              <Label>Dark Mode</Label>
              <p className="text-xs text-muted-foreground">Toggle dark theme</p>
            </div>
            <Switch />
          </div>

          <Separator />

          <div className="flex items-center justify-between">
            <div>
              <Label>Push Notifications</Label>
              <p className="text-xs text-muted-foreground">Daily outfit reminders</p>
            </div>
            <Switch defaultChecked />
          </div>
        </CardContent>
      </Card>

      {/* Data */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Shield className="size-4" />
            Data & Privacy
          </CardTitle>
          <CardDescription>
            How your wardrobe, photos, and camera captures are stored and cleared
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg bg-secondary/40 p-3 text-xs leading-5 text-muted-foreground space-y-1.5">
            <p>
              <span className="font-medium text-foreground">Local storage:</span> Wardrobe drafts, queued live camera
              frames ({liveCaptures.length} queued), and body-scan reference photos are stored in this browser until you
              remove them.
            </p>
            <p>
              <span className="font-medium text-foreground">Cloud sync &amp; AI features:</span> When signed in, closet
              state syncs privately to your account, garment source photos upload as JPEG under your user ID, and
              authenticated AI requests (recommendations, style check, 3D generation, face bake, and Gemini Live) send
              only the active request media.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="gap-1.5" onClick={handleExportData}>
              <Download className="size-3.5" />
              Export My Data
            </Button>
            <Button type="button" variant="outline" className="gap-1.5" onClick={handleClearCapturedMedia}>
              <Trash2 className="size-3.5" />
              Clear Captured Media
            </Button>
            {!user ? (
              <Button
                type="button"
                variant="outline"
                className="gap-1.5 text-destructive hover:text-destructive"
                onClick={handleClearLocalWardrobe}
              >
                <Trash2 className="size-3.5" />
                Clear Local Wardrobe
              </Button>
            ) : null}
          </div>

          <p className="text-xs text-muted-foreground">
            Export downloads your closet items, outfits, and preferences as JSON. Clear Captured Media removes queued
            live captures and body-scan photos from this browser without deleting saved closet items.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
