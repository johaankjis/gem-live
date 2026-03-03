"use client"

import { useEffect, useRef, useState } from "react"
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
  Hand,
} from "lucide-react"
import { getAI, getLiveGenerativeModel, ResponseModality, startAudioConversation, type AudioConversationController, type LiveSession } from "firebase/ai"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"
import { toast } from "@/hooks/use-toast"
import { firebaseApp, isFirebaseConfigured } from "@/lib/firebase/client"

type LiveMode = "scan" | "outfit-build" | "style-check"
type ConnectionState = "disconnected" | "connecting" | "live" | "paused"
type ChatMessage = {
  id: string
  role: "user" | "assistant" | "system"
  content: string
}

const liveModelName = process.env.NEXT_PUBLIC_GEMINI_LIVE_MODEL ?? "gemini-2.0-flash-live-001"

function createMessage(role: ChatMessage["role"], content: string): ChatMessage {
  return {
    id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    role,
    content,
  }
}

function extractAssistantText(message: {
  modelTurn?: { parts?: Array<{ text?: string }> }
  outputTranscription?: { text?: string }
}): string {
  const partText = message.modelTurn?.parts?.map((part) => part.text ?? "").join("") ?? ""
  const transcriptionText = message.outputTranscription?.text ?? ""
  return `${transcriptionText}${partText}`.trim()
}

export function LiveVisionContent() {
  const [isLive, setIsLive] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const [autoDetect, setAutoDetect] = useState(true)
  const [mode, setMode] = useState<LiveMode>("scan")
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("disconnected")
  const [messages, setMessages] = useState<ChatMessage[]>([
    createMessage(
      "system",
      "Start Live Vision to open a real Gemini Live session with camera + voice."
    ),
  ])

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const frameIntervalRef = useRef<number | null>(null)
  const liveSessionRef = useRef<LiveSession | null>(null)
  const audioControllerRef = useRef<AudioConversationController | null>(null)
  const closedRef = useRef(false)
  const assistantStreamMessageIdRef = useRef<string | null>(null)

  const setCameraStream = (stream: MediaStream | null) => {
    const video = videoRef.current
    if (!video) return
    video.srcObject = stream
  }

  const stopFrameLoop = () => {
    if (frameIntervalRef.current !== null) {
      window.clearInterval(frameIntervalRef.current)
      frameIntervalRef.current = null
    }
  }

  const sendCurrentFrame = async () => {
    const session = liveSessionRef.current
    const video = videoRef.current
    if (!session || !video || video.readyState < 2) return

    const canvas = canvasRef.current ?? document.createElement("canvas")
    canvasRef.current = canvas

    const width = video.videoWidth || 640
    const height = video.videoHeight || 360
    canvas.width = width
    canvas.height = height

    const context = canvas.getContext("2d")
    if (!context) return

    context.drawImage(video, 0, 0, width, height)
    const dataUrl = canvas.toDataURL("image/jpeg", 0.75)
    const encoded = dataUrl.split(",")[1]

    if (!encoded) return

    await session.sendVideoRealtime({
      mimeType: "image/jpeg",
      data: encoded,
    })
  }

  const startFrameLoop = () => {
    stopFrameLoop()
    frameIntervalRef.current = window.setInterval(() => {
      void sendCurrentFrame().catch(() => {
        // Avoid noisy UI for intermittent frame transport issues.
      })
    }, 1000)
  }

  const stopMediaTracks = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    setCameraStream(null)
  }

  const stopAudioConversation = async () => {
    if (!audioControllerRef.current) return
    try {
      await audioControllerRef.current.stop()
    } finally {
      audioControllerRef.current = null
    }
  }

  const closeLiveSession = async () => {
    const session = liveSessionRef.current
    if (!session) return
    liveSessionRef.current = null
    try {
      await session.close()
    } catch {
      // Best-effort close.
    }
  }

  const stopLive = async () => {
    closedRef.current = true
    setConnectionState("disconnected")
    setIsLive(false)
    stopFrameLoop()
    await stopAudioConversation()
    await closeLiveSession()
    stopMediaTracks()
    assistantStreamMessageIdRef.current = null
  }

  const handleAssistantChunk = (text: string, turnComplete?: boolean) => {
    if (!text) return

    const activeId = assistantStreamMessageIdRef.current
    if (!activeId) {
      const message = createMessage("assistant", text)
      assistantStreamMessageIdRef.current = turnComplete ? null : message.id
      setMessages((prev) => [...prev, message])
      return
    }

    setMessages((prev) =>
      prev.map((message) =>
        message.id === activeId
          ? {
              ...message,
              content: `${message.content}${text}`,
            }
          : message
      )
    )

    if (turnComplete) {
      assistantStreamMessageIdRef.current = null
    }
  }

  const startLive = async () => {
    if (!isFirebaseConfigured || !firebaseApp) {
      toast({
        title: "Firebase AI not configured",
        description: "Missing Firebase web config for live session.",
      })
      return
    }

    try {
      closedRef.current = false
      setConnectionState("connecting")

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      })
      streamRef.current = stream
      setCameraStream(stream)

      const ai = getAI(firebaseApp)
      const liveModel = getLiveGenerativeModel(ai, {
        model: liveModelName,
        generationConfig: {
          responseModalities: [ResponseModality.TEXT, ResponseModality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
        systemInstruction:
          "You are Closet Copilot, a concise real-time stylist. Prioritize practical outfit guidance based on camera view.",
      })

      const session = await liveModel.connect()
      liveSessionRef.current = session
      setConnectionState("live")
      setIsLive(true)

      setMessages((prev) => [
        ...prev,
        createMessage("system", `Live connected with model: ${liveModelName}`),
      ])

      await session.send(
        `Live mode is ${mode}. Greet the user and ask what they want to style today.`,
        true
      )

      if (!isMuted) {
        audioControllerRef.current = await startAudioConversation(session)
      }

      if (autoDetect) {
        startFrameLoop()
      }

      void (async () => {
        try {
          for await (const message of session.receive()) {
            if (closedRef.current) break
            if (message.type !== "serverContent") continue

            if (message.inputTranscription?.text) {
              setMessages((prev) => [
                ...prev,
                createMessage("user", message.inputTranscription?.text ?? ""),
              ])
            }

            const assistantText = extractAssistantText(message)
            if (assistantText) {
              handleAssistantChunk(assistantText, message.turnComplete)
            }
          }
        } catch (error) {
          if (!closedRef.current) {
            toast({
              title: "Live session interrupted",
              description: error instanceof Error ? error.message : "Connection closed unexpectedly.",
            })
            await stopLive()
          }
        }
      })()

      await sendCurrentFrame()
    } catch (error) {
      await stopLive()
      toast({
        title: "Unable to start live",
        description: error instanceof Error ? error.message : "Failed to initialize live video session.",
      })
    }
  }

  const toggleLive = async () => {
    if (isLive) {
      await stopLive()
    } else {
      await startLive()
    }
  }

  const toggleMute = async () => {
    const session = liveSessionRef.current
    if (!session) {
      setIsMuted((prev) => !prev)
      return
    }

    if (isMuted) {
      try {
        audioControllerRef.current = await startAudioConversation(session)
        setIsMuted(false)
      } catch (error) {
        toast({
          title: "Microphone unavailable",
          description: error instanceof Error ? error.message : "Could not start microphone.",
        })
      }
      return
    }

    await stopAudioConversation()
    setIsMuted(true)
  }

  const takeSnapshot = async () => {
    try {
      await sendCurrentFrame()
      const session = liveSessionRef.current
      if (session) {
        await session.sendTextRealtime("Analyze this snapshot and suggest best matching outfit pieces.")
      }
      toast({
        title: "Snapshot sent",
        description: "Gemini is analyzing the current frame.",
      })
    } catch (error) {
      toast({
        title: "Snapshot failed",
        description: error instanceof Error ? error.message : "Could not capture frame.",
      })
    }
  }

  useEffect(() => {
    if (!isLive) return
    if (autoDetect) {
      startFrameLoop()
    } else {
      stopFrameLoop()
    }
  }, [autoDetect, isLive])

  useEffect(() => {
    const session = liveSessionRef.current
    if (!isLive || !session) return

    void session
      .sendTextRealtime(
        `Switching to ${mode} mode. Keep guidance specific to this mode and concise.`
      )
      .catch(() => {
        // Non-fatal.
      })
  }, [mode, isLive])

  useEffect(() => {
    return () => {
      void stopLive()
    }
  }, [])

  return (
    <div className="flex flex-col h-[calc(100vh-3.5rem)]">
      <div className="flex flex-1 min-h-0">
        <div className="flex-1 flex flex-col bg-foreground/[0.03] relative">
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

          <div className="flex-1 flex items-center justify-center relative">
            {!isLive ? (
              <div className="flex flex-col items-center text-center gap-3">
                <div className="size-20 rounded-2xl bg-secondary flex items-center justify-center">
                  <Video className="size-8 text-muted-foreground" />
                </div>
                <div>
                  <p className="font-medium">Start Gemini Live Vision</p>
                  <p className="text-sm text-muted-foreground max-w-xs mt-1">
                    Opens a real Gemini Live session with camera frames and realtime voice conversation.
                  </p>
                </div>
                <Button onClick={toggleLive} className="gap-1.5">
                  <Video className="size-4" />
                  Start Session
                </Button>
              </div>
            ) : (
              <div className="w-full h-full bg-black/60 flex items-center justify-center">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="h-full w-full object-cover"
                />
              </div>
            )}
          </div>
        </div>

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
              <div className="space-y-2">
                {messages.length > 0 ? (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={cn(
                        "flex flex-col gap-0.5 max-w-[92%]",
                        msg.role === "user" && "self-end items-end",
                        msg.role === "assistant" && "self-start items-start",
                        msg.role === "system" && "self-center items-center"
                      )}
                    >
                      <div
                        className={cn(
                          "rounded-2xl px-3 py-2 text-sm leading-relaxed",
                          msg.role === "user" && "bg-primary text-primary-foreground",
                          msg.role === "assistant" && "bg-secondary text-secondary-foreground",
                          msg.role === "system" && "bg-muted text-muted-foreground text-xs"
                        )}
                      >
                        {msg.content}
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="flex flex-col items-center py-8 text-center">
                    <p className="text-sm text-muted-foreground">
                      Start a live session to stream messages from Gemini.
                    </p>
                  </div>
                )}
              </div>

              {isLive && (
                <Card className="py-2">
                  <CardContent className="text-xs text-muted-foreground space-y-1">
                    <p>Model: {liveModelName}</p>
                    <p>Mode: {mode}</p>
                    <p>Frame stream: {autoDetect ? "1 FPS" : "Paused"}</p>
                    <p>Voice: {isMuted ? "Muted" : "Live mic + speaker"}</p>
                  </CardContent>
                </Card>
              )}
            </div>
          </ScrollArea>

          <div className="p-3 border-t flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="flex-1 gap-1.5 text-xs"
              aria-label="Hold to talk"
              disabled
            >
              <Hand className="size-3.5" />
              Voice is realtime
            </Button>
            <Button
              size="icon-sm"
              variant="outline"
              aria-label="Snapshot"
              onClick={takeSnapshot}
              disabled={!isLive}
            >
              <Camera className="size-4" />
            </Button>
            <Button
              size="sm"
              variant="destructive"
              className="text-xs gap-1.5"
              disabled={!isLive}
              onClick={stopLive}
              aria-label="Interrupt"
            >
              Interrupt
            </Button>
          </div>
        </div>
      </div>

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
            onClick={takeSnapshot}
          >
            <Camera className="size-4" />
          </Button>
          <Button
            size="icon-sm"
            variant={isMuted ? "destructive" : "outline"}
            onClick={toggleMute}
            aria-label={isMuted ? "Unmute" : "Mute"}
            disabled={!isLive}
          >
            {isMuted ? (
              <MicOff className="size-4" />
            ) : (
              <Mic className="size-4" />
            )}
          </Button>
        </div>

        <div className="h-5 w-px bg-border" />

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
