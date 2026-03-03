"use client"

import { useState } from "react"
import {
  Video,
  VideoOff,
  Camera,
  MicOff,
  Mic,
  SwitchCamera,
  Flashlight,
  ScanLine,
  Shirt,
  CheckCircle,
  Sparkles,
  Plus,
  Pencil,
  Hand,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"
import { toast } from "@/hooks/use-toast"

type LiveMode = "scan" | "outfit-build" | "style-check"
type ConnectionState = "disconnected" | "connecting" | "live" | "paused"

const liveTranscript = [
  {
    id: "t1",
    role: "user" as const,
    content: "What pants would go best with this shirt?",
  },
  {
    id: "t2",
    role: "assistant" as const,
    content:
      "Based on the light blue chambray shirt I see, I recommend your Navy Chinos for a classic look, or your Black Slim Jeans for a more casual vibe. Both have strong color harmony with the shirt.",
  },
  {
    id: "t3",
    role: "user" as const,
    content: "What about shoes?",
  },
  {
    id: "t4",
    role: "assistant" as const,
    content:
      "For the chambray + navy chinos combo, go with your White Leather Sneakers for a clean casual look, or Brown Leather Boots for something more polished.",
  },
]

const detectedItems = [
  {
    id: "lv1",
    label: "Outerwear",
    color: "Navy",
    pattern: "Solid",
    name: "Denim Jacket",
    confidence: 92,
  },
  {
    id: "lv2",
    label: "Top",
    color: "Light Blue",
    pattern: "Solid",
    name: "Chambray Shirt",
    confidence: 88,
  },
]

const matchSuggestions = [
  { items: "Navy Chinos, White Sneakers", score: "High" },
  { items: "Black Slim Jeans, Brown Boots", score: "Medium" },
] as Array<{ items: string; score: "High" | "Medium" | "Low" }>

export function LiveVisionContent() {
  const { items } = useClosetCopilot()
  const [isLive, setIsLive] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const [autoDetect, setAutoDetect] = useState(true)
  const [mode, setMode] = useState<LiveMode>("scan")
  const [liveMessages, setLiveMessages] = useState(liveTranscript)
  const [liveSuggestions, setLiveSuggestions] = useState(matchSuggestions)
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("disconnected")

  const toggleLive = async () => {
    if (!isLive) {
      setConnectionState("connecting")
      try {
        const response = await fetch("/api/live", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            mode,
            items,
            prompt: "What should I pair with what I am showing?",
          }),
        })
        const payload = (await response.json()) as {
          assistantMessage?: string
          matchSuggestions?: Array<{ items: string; score: "High" | "Medium" | "Low" }>
        }

        if (response.ok && payload.assistantMessage) {
          setLiveMessages([
            {
              id: `live-system-${Date.now()}`,
              role: "assistant",
              content: payload.assistantMessage,
            },
          ])
        }
        if (response.ok && Array.isArray(payload.matchSuggestions) && payload.matchSuggestions.length > 0) {
          setLiveSuggestions(payload.matchSuggestions)
        }

        setConnectionState("live")
        setIsLive(true)
      } catch (error) {
        setConnectionState("live")
        setIsLive(true)
        toast({
          title: "Live started with fallback",
          description: error instanceof Error ? error.message : "Could not fetch AI bootstrap response.",
        })
      }
    } else {
      setConnectionState("disconnected")
      setIsLive(false)
    }
  }

  return (
    <div className="flex flex-col h-[calc(100vh-3.5rem)]">
      {/* Main content */}
      <div className="flex flex-1 min-h-0">
        {/* Left: Camera Feed */}
        <div className="flex-1 flex flex-col bg-foreground/[0.03] relative">
          {/* Top overlay */}
          <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ConnectionPill state={connectionState} />
            </div>
            <div className="flex items-center gap-1">
              <Button
                size="icon-sm"
                variant="secondary"
                className="size-7 rounded-full bg-background/80 backdrop-blur-sm"
                aria-label="Switch camera"
              >
                <SwitchCamera className="size-3.5" />
              </Button>
              <Button
                size="icon-sm"
                variant="secondary"
                className="size-7 rounded-full bg-background/80 backdrop-blur-sm"
                aria-label="Toggle flashlight"
              >
                <Flashlight className="size-3.5" />
              </Button>
            </div>
          </div>

          {/* Camera placeholder */}
          <div className="flex-1 flex items-center justify-center relative">
            {!isLive ? (
              <div className="flex flex-col items-center text-center gap-3">
                <div className="size-20 rounded-2xl bg-secondary flex items-center justify-center">
                  <Video className="size-8 text-muted-foreground" />
                </div>
                <div>
                  <p className="font-medium">Start Live Vision</p>
                  <p className="text-sm text-muted-foreground max-w-xs mt-1">
                    Point your camera at clothes or outfits for real-time AI
                    assistance
                  </p>
                </div>
                <Button onClick={toggleLive} className="gap-1.5">
                  <Video className="size-4" />
                  Start Session
                </Button>
              </div>
            ) : (
              <>
                {/* Simulated camera view with detection overlays */}
                <div className="w-full h-full bg-foreground/5 flex items-center justify-center">
                  <div className="relative">
                    <div className="size-48 rounded-xl bg-muted/30 border-2 border-dashed border-muted-foreground/20" />
                    {/* Bounding box overlays */}
                    {detectedItems.map((item, i) => (
                      <div
                        key={item.id}
                        className="absolute border-2 border-accent rounded-lg"
                        style={{
                          top: `${10 + i * 45}%`,
                          left: `${5 + i * 15}%`,
                          width: "60%",
                          height: "35%",
                        }}
                      >
                        <div className="absolute -top-6 left-0 flex items-center gap-1">
                          <Badge className="text-[10px] bg-accent text-accent-foreground border-0 py-0">
                            {item.label}
                          </Badge>
                          <span className="text-[10px] text-accent font-medium bg-background/80 px-1 rounded">
                            {item.color}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Right: Live Copilot Panel */}
        <div className="hidden md:flex w-80 lg:w-96 flex-col border-l bg-card">
          <div className="flex items-center justify-between p-3 border-b">
            <div className="flex items-center gap-2">
              <Sparkles className="size-4 text-accent" />
              <h3 className="text-sm font-semibold">Live Copilot</h3>
            </div>
            <Badge
              variant="secondary"
              className={cn(
                "text-[10px]",
                isLive && "bg-accent/15 text-accent"
              )}
            >
              {isLive ? "Active" : "Inactive"}
            </Badge>
          </div>

          <ScrollArea className="flex-1 h-0">
            <div className="p-3 space-y-4">
              {/* Transcript */}
              <div className="space-y-2">
                {isLive &&
                  liveMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={cn(
                        "flex flex-col gap-0.5 max-w-[90%]",
                        msg.role === "user"
                          ? "self-end items-end"
                          : "self-start items-start"
                      )}
                    >
                      <div
                        className={cn(
                          "rounded-2xl px-3 py-2 text-sm leading-relaxed",
                          msg.role === "user"
                            ? "bg-primary text-primary-foreground"
                            : "bg-secondary text-secondary-foreground"
                        )}
                      >
                        {msg.content}
                      </div>
                    </div>
                  ))}
                {!isLive && (
                  <div className="flex flex-col items-center py-8 text-center">
                    <p className="text-sm text-muted-foreground">
                      Start a live session to see the conversation feed
                    </p>
                  </div>
                )}
              </div>

              {/* Action Cards */}
              {isLive && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    Detected Items
                  </p>
                  {detectedItems.map((item) => (
                    <DetectedItemCard key={item.id} item={item} />
                  ))}

                  <p className="text-xs font-medium text-muted-foreground mt-3">
                    Match Suggestions
                  </p>
                  {liveSuggestions.map((sug, i) => (
                    <MatchSuggestionCard key={i} suggestion={sug} />
                  ))}
                </div>
              )}
            </div>
          </ScrollArea>

          {/* Voice controls */}
          <div className="p-3 border-t flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="flex-1 gap-1.5 text-xs"
              aria-label="Hold to talk"
            >
              <Hand className="size-3.5" />
              Hold to Talk
            </Button>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Snapshot"
            >
              <Camera className="size-4" />
            </Button>
            <Button
              size="sm"
              variant="destructive"
              className="text-xs gap-1.5"
              disabled={!isLive}
              aria-label="Interrupt"
            >
              Interrupt
            </Button>
          </div>
        </div>
      </div>

      {/* Bottom dock / control bar */}
      <div className="border-t bg-background px-4 py-2.5 flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant={isLive ? "destructive" : "default"}
            onClick={toggleLive}
            className="gap-1.5 text-xs"
          >
            {isLive ? (
              <VideoOff className="size-3.5" />
            ) : (
              <Video className="size-3.5" />
            )}
            {isLive ? "Stop" : "Start"} Live
          </Button>
          <Button
            size="icon-sm"
            variant="outline"
            disabled={!isLive}
            aria-label="Snapshot"
          >
            <Camera className="size-4" />
          </Button>
          <Button
            size="icon-sm"
            variant={isMuted ? "destructive" : "outline"}
            onClick={() => setIsMuted(!isMuted)}
            aria-label={isMuted ? "Unmute" : "Mute"}
          >
            {isMuted ? (
              <MicOff className="size-4" />
            ) : (
              <Mic className="size-4" />
            )}
          </Button>
        </div>

        <div className="h-5 w-px bg-border" />

        {/* Auto-detect toggle */}
        <button
          onClick={() => setAutoDetect(!autoDetect)}
          className={cn(
            "text-xs px-2.5 py-1.5 rounded-full border transition-colors font-medium",
            autoDetect
              ? "bg-accent/15 text-accent border-accent/30"
              : "bg-secondary text-muted-foreground"
          )}
        >
          Auto-detect: {autoDetect ? "On" : "Off"}
        </button>

        <div className="h-5 w-px bg-border" />

        {/* Mode selector */}
        <div className="flex items-center gap-1">
          {[
            { value: "scan" as const, label: "Scan", icon: ScanLine },
            {
              value: "outfit-build" as const,
              label: "Outfit Build",
              icon: Shirt,
            },
            {
              value: "style-check" as const,
              label: "Style Check",
              icon: CheckCircle,
            },
          ].map((m) => (
            <button
              key={m.value}
              onClick={() => setMode(m.value)}
              className={cn(
                "flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-full border transition-colors",
                mode === m.value
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background text-muted-foreground hover:border-foreground/20"
              )}
            >
              <m.icon className="size-3" />
              {m.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

function ConnectionPill({ state }: { state: ConnectionState }) {
  return (
    <div
      className={cn(
        "flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium backdrop-blur-sm",
        state === "live" && "bg-accent/20 text-accent",
        state === "connecting" && "bg-amber-500/20 text-amber-600",
        state === "paused" && "bg-secondary text-muted-foreground",
        state === "disconnected" && "bg-secondary text-muted-foreground"
      )}
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          state === "live" && "bg-accent animate-pulse",
          state === "connecting" && "bg-amber-500 animate-pulse",
          state === "paused" && "bg-muted-foreground",
          state === "disconnected" && "bg-muted-foreground"
        )}
      />
      {state === "live" && "LIVE"}
      {state === "connecting" && "Connecting..."}
      {state === "paused" && "Paused"}
      {state === "disconnected" && "Offline"}
    </div>
  )
}

function DetectedItemCard({
  item,
}: {
  item: (typeof detectedItems)[number]
}) {
  return (
    <Card className="py-2">
      <CardContent className="flex items-center gap-2.5">
        <div className="size-10 rounded-lg bg-secondary/60 shrink-0 flex items-center justify-center">
          <div className="size-5 rounded bg-muted" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium truncate">{item.name}</p>
          <div className="flex items-center gap-1 mt-0.5">
            <Badge variant="secondary" className="text-[10px] py-0 font-normal">
              {item.label}
            </Badge>
            <Badge variant="secondary" className="text-[10px] py-0 font-normal">
              {item.color}
            </Badge>
            <Badge variant="secondary" className="text-[10px] py-0 font-normal">
              {item.pattern}
            </Badge>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Button size="icon-sm" variant="outline" className="size-6" aria-label="Add to closet">
            <Plus className="size-3" />
          </Button>
          <Button size="icon-sm" variant="ghost" className="size-6" aria-label="Edit tags">
            <Pencil className="size-3" />
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function MatchSuggestionCard({
  suggestion,
}: {
  suggestion: { items: string; score: "High" | "Medium" | "Low" }
}) {
  return (
    <Card className="py-2">
      <CardContent className="flex items-center gap-2.5">
        <div className="flex-1 min-w-0">
          <p className="text-xs text-muted-foreground">Pairs well with:</p>
          <p className="text-sm font-medium">{suggestion.items}</p>
        </div>
        <Badge
          className={cn(
            "text-[10px] border-0",
            suggestion.score === "High"
              ? "bg-accent/15 text-accent"
              : "bg-secondary text-muted-foreground"
          )}
        >
          {suggestion.score}
        </Badge>
        <Button size="sm" variant="outline" className="text-xs h-7 shrink-0">
          Add to Outfit
        </Button>
      </CardContent>
    </Card>
  )
}
