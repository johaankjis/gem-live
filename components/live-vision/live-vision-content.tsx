"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import {
  AlertCircle,
  Video,
  VideoOff,
  Camera,
  MicOff,
  Mic,
  SwitchCamera,
  Flashlight,
  Shirt,
  CheckCircle,
  Sparkles,
  Hand,
  Images,
  PlusSquare,
  Trash2,
  UserSquare2,
} from "lucide-react"
import {
  startAudioConversation,
  type AudioConversationController,
} from "firebase/ai"
import { LiveBodyScanPanel } from "@/components/body-scan/live-body-scan-panel"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"
import { toast } from "@/hooks/use-toast"
import {
  connectGeminiLiveSession,
  type GeminiLiveSession,
} from "@/lib/client/gemini-live"

type LiveMode = "scan" | "body-scan" | "outfit-build" | "style-check"
type ConnectionState = "disconnected" | "connecting" | "live" | "paused"
type ChatMessage = {
  id: string
  role: "user" | "assistant" | "system"
  content: string
}

const liveModelName =
  process.env.NEXT_PUBLIC_GEMINI_LIVE_MODEL ?? "gemini-2.5-flash-native-audio-preview-12-2025"

const INITIAL_SYSTEM_MESSAGE: ChatMessage = {
  id: "system-initial",
  role: "system",
  content: "Start Live Vision to open a real Gemini Live session with camera + voice.",
}

function getLiveStartupErrorMessage(error: unknown) {
  if (!(error instanceof Error)) {
    return "Failed to initialize live video session."
  }

  if (error.message.includes("setupComplete")) {
    return `Gemini Live rejected the session setup. Check NEXT_PUBLIC_GEMINI_LIVE_MODEL and use a current native-audio model like ${liveModelName}.`
  }

  return error.message
}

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
  const transcriptionText = message.outputTranscription?.text ?? ""
  if (transcriptionText.trim()) {
    return transcriptionText.trim()
  }

  return message.modelTurn?.parts?.map((part) => part.text ?? "").join("").trim() ?? ""
}

function asAudioConversationSession(session: GeminiLiveSession) {
  return session as Parameters<typeof startAudioConversation>[0]
}

function getLiveSystemInstruction(mode: LiveMode) {
  if (mode === "scan") {
    return [
      "You are Closet Copilot Scan Guide, a realtime voice assistant for adding clothes to a closet repository from a live camera stream.",
      "Your job is to guide the user through scanning one clothing item at a time.",
      "At the start of the session, explain the process briefly and clearly.",
      "During onboarding, guide the user through adding their first item step by step.",
      "Use the live video frames to verify whether the user is following the current step correctly.",
      "Only move to the next step after the current step looks correct.",
      "If the user makes a mistake, immediately interrupt with a short correction.",
      "Common mistakes include: multiple items visible, item being worn, item partly out of frame, frame too dark, frame blurry, background too busy, or the garment not shown clearly enough.",
      "When the user is doing well, give a short confirmation and the next step.",
      "Listen for user questions at all times, answer briefly, then resume the current step.",
      "Keep spoken replies short and practical, usually one sentence and never more than two short sentences.",
      "Do not ramble, do not narrate every frame, and do not repeat earlier instructions unless needed.",
      "Preferred scan flow: one item only, hold it up or place it clearly, show the full front view, steady the frame, confirm visibility, then tell them they can capture or continue.",
    ].join(" ")
  }

  if (mode === "body-scan") {
    return [
      "You are Closet Copilot Body Scan Guide, a realtime voice assistant helping the user capture clean body-scan reference photos from a live camera stream.",
      "Your job is to guide the user through capturing a front view first and a side view second.",
      "At the start, explain the process briefly and clearly.",
      "Use the live video frames to validate pose, framing, lighting, and visibility before the user captures each image.",
      "Only move to the next step after the current frame looks acceptable.",
      "Interrupt with short corrections when needed.",
      "Common mistakes include: body cropped, feet missing, arms pressed against the torso, bent posture, camera too high or too low, mirror selfies, shadows, and cluttered backgrounds.",
      "Keep spoken replies short and practical, usually one sentence and never more than two short sentences.",
      "When the user captures the front frame, confirm it and direct them to turn 90 degrees for the side view.",
      "After the side frame is captured, confirm the reference set is ready for 3D generation.",
    ].join(" ")
  }

  if (mode === "outfit-build") {
    return [
      "You are Closet Copilot Outfit Builder, a realtime stylist helping the user assemble a strong outfit.",
      "Focus on combining pieces, balancing silhouette, color, texture, and occasion.",
      "Keep spoken replies short and useful, usually one sentence and no more than two short sentences.",
      "Do not ramble or narrate the obvious camera view.",
      "Ask at most one targeted follow-up question when it materially improves the outfit recommendation.",
      "Prefer actionable suggestions like swap, layer, tuck, roll, or change shoes.",
    ].join(" ")
  }

  return [
    "You are Closet Copilot Style Check, a realtime fit-check coach.",
    "Evaluate what the user is wearing with direct, constructive feedback.",
    "Keep spoken replies short and useful, usually one sentence and no more than two short sentences.",
    "Do not ramble or narrate the obvious camera view.",
    "State what is working, what is not, and the single highest-impact improvement.",
    "Be honest but concise.",
  ].join(" ")
}

function getLiveOpeningPrompt(mode: LiveMode) {
  if (mode === "scan") {
    return [
      "Scan mode is active.",
      "Give a short welcome.",
      "Explain that you will help the user add clothing to their closet one item at a time from the live stream.",
      "Briefly walk through the first steps: show one unworn item clearly, center it in frame, hold steady, and wait for your confirmation.",
      "Then begin guiding their first item.",
    ].join(" ")
  }

  if (mode === "body-scan") {
    return [
      "Body Scan mode is active.",
      "Give a short welcome.",
      "Explain that you will guide the user through capturing a front body reference and then a side reference from the live stream.",
      "Tell them to stand in a neutral pose, keep their full body and feet in frame, and wait for your confirmation before each capture.",
      "Then begin guiding the front-view capture.",
    ].join(" ")
  }

  if (mode === "outfit-build") {
    return [
      "Outfit Build mode is active.",
      "Give a short welcome and say you can help build a polished outfit from what they show you.",
      "Do not give a long introduction.",
    ].join(" ")
  }

  return [
    "Style Check mode is active.",
    "Give a short welcome and say you can give a quick fit check and improvement suggestions.",
    "Do not give a long introduction.",
  ].join(" ")
}

function getModeSwitchPrompt(mode: LiveMode) {
  if (mode === "scan") {
    return [
      "Switch to Scan Guide mode.",
      "Guide the user through scanning one clothing item at a time.",
      "Explain the scan flow briefly, then validate each step with the camera feed.",
      "Correct mistakes immediately and resume the workflow after answering any questions.",
    ].join(" ")
  }

  if (mode === "body-scan") {
    return [
      "Switch to Body Scan Guide mode.",
      "Guide the user through capturing a front-view full-body reference first and a side-view reference second.",
      "Keep future replies short and focused on pose, framing, lighting, and capture readiness.",
    ].join(" ")
  }

  if (mode === "outfit-build") {
    return [
      "Switch to Outfit Builder mode.",
      "Keep future replies short, practical, and focused on composing a strong outfit.",
    ].join(" ")
  }

  return [
    "Switch to Style Check mode.",
    "Keep future replies short, direct, and focused on evaluating and improving the current look.",
  ].join(" ")
}

function getModeLabel(mode: LiveMode) {
  if (mode === "scan") return "Closet Scan"
  if (mode === "body-scan") return "Body Scan"
  if (mode === "outfit-build") return "Outfit Build"
  return "Style Check"
}

function getSnapshotPrompt(mode: LiveMode) {
  if (mode === "scan") {
    return "Analyze this snapshot and confirm whether the clothing item is centered, fully visible, and ready to capture."
  }

  if (mode === "body-scan") {
    return "Analyze this body-scan snapshot and give one short correction or confirmation about pose, framing, and full-body visibility."
  }

  if (mode === "outfit-build") {
    return "Analyze this snapshot and suggest best matching outfit pieces."
  }

  return "Analyze this snapshot and give one short fit-check improvement."
}

export function LiveVisionContent() {
  const router = useRouter()
  const {
    user,
    authReady,
    isSyncing,
    isFirebaseConfigured,
    signInWithGoogle,
    addLiveCapture,
    clearLiveCaptures,
    liveCaptures,
  } = useClosetCopilot()
  const [isLive, setIsLive] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const [isCapturing, setIsCapturing] = useState(false)
  const [autoDetect, setAutoDetect] = useState(true)
  const [mode, setMode] = useState<LiveMode>("scan")
  const [connectionState, setConnectionState] = useState<ConnectionState>("disconnected")
  const [liveError, setLiveError] = useState<string | null>(null)
  const [lastSessionCaptureIds, setLastSessionCaptureIds] = useState<string[]>([])
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([INITIAL_SYSTEM_MESSAGE])

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const frameIntervalRef = useRef<number | null>(null)
  const liveSessionRef = useRef<GeminiLiveSession | null>(null)
  const audioControllerRef = useRef<AudioConversationController | null>(null)
  const closedRef = useRef(false)
  const assistantStreamMessageIdRef = useRef<string | null>(null)
  const sessionCaptureIdsRef = useRef<string[]>([])
  const liveSessionIdRef = useRef<string | null>(null)
  const lastInputTranscriptRef = useRef("")

  const setCameraStream = useCallback((stream: MediaStream | null) => {
    const video = videoRef.current
    if (!video) return
    video.srcObject = stream
  }, [])

  const stopFrameLoop = useCallback(() => {
    if (frameIntervalRef.current !== null) {
      window.clearInterval(frameIntervalRef.current)
      frameIntervalRef.current = null
    }
  }, [])

  const getCurrentFrameDataUrl = useCallback(() => {
    const video = videoRef.current
    if (!video || video.readyState < 2) return null

    const canvas = canvasRef.current ?? document.createElement("canvas")
    canvasRef.current = canvas

    const width = video.videoWidth || 640
    const height = video.videoHeight || 360
    canvas.width = width
    canvas.height = height

    const context = canvas.getContext("2d")
    if (!context) return null

    context.drawImage(video, 0, 0, width, height)
    return canvas.toDataURL("image/jpeg", 0.75)
  }, [])

  const sendCurrentFrame = useCallback(async (dataUrl?: string) => {
    const session = liveSessionRef.current
    if (!session) return

    const resolvedDataUrl = dataUrl ?? getCurrentFrameDataUrl()
    if (!resolvedDataUrl) return

    const encoded = resolvedDataUrl.split(",")[1]
    if (!encoded) return

    await session.sendVideoRealtime({
      mimeType: "image/jpeg",
      data: encoded,
    })
  }, [getCurrentFrameDataUrl])

  const startFrameLoop = useCallback(() => {
    stopFrameLoop()
    frameIntervalRef.current = window.setInterval(() => {
      void sendCurrentFrame().catch(() => {
        // Avoid noisy UI for intermittent frame transport issues.
      })
    }, 1000)
  }, [sendCurrentFrame, stopFrameLoop])

  const stopMediaTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    setCameraStream(null)
  }, [setCameraStream])

  const stopAudioConversation = useCallback(async () => {
    if (!audioControllerRef.current) return
    try {
      await audioControllerRef.current.stop()
    } finally {
      audioControllerRef.current = null
    }
  }, [])

  const closeLiveSession = useCallback(async () => {
    const session = liveSessionRef.current
    if (!session) return
    liveSessionRef.current = null
    try {
      await session.close()
    } catch {
      // Best-effort close.
    }
  }, [])

  const stopLive = useCallback(async ({ openReview = false }: { openReview?: boolean } = {}) => {
    const capturedIds = [...sessionCaptureIdsRef.current]

    closedRef.current = true
    setConnectionState("disconnected")
    setIsLive(false)
    stopFrameLoop()
    await stopAudioConversation()
    await closeLiveSession()
    stopMediaTracks()
    assistantStreamMessageIdRef.current = null
    liveSessionIdRef.current = null
    sessionCaptureIdsRef.current = []
    lastInputTranscriptRef.current = ""
    setLastSessionCaptureIds(capturedIds)

    if (openReview && capturedIds.length > 0) {
      setReviewDialogOpen(true)
    }
  }, [closeLiveSession, stopAudioConversation, stopFrameLoop, stopMediaTracks])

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
    if (!user) {
      const message = isFirebaseConfigured
        ? "Sign in with Google before starting a Gemini Live session."
        : "Gemini Live requires Firebase sign-in and live provider credentials."
      setLiveError(message)
      toast({
        title: "Sign in required",
        description: message,
      })
      return
    }

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      const message = "Camera access is unavailable in this browser context."
      setLiveError(message)
      toast({
        title: "Camera unavailable",
        description: message,
      })
      return
    }

    try {
      closedRef.current = false
      setLiveError(null)
      setConnectionState("connecting")
      setReviewDialogOpen(false)
      setLastSessionCaptureIds([])

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      })
      if (closedRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      streamRef.current = stream
      setCameraStream(stream)

      const session = await connectGeminiLiveSession({
        model: liveModelName,
        systemInstruction: getLiveSystemInstruction(mode),
      })
      if (closedRef.current) {
        await session.close().catch(() => undefined)
        stopMediaTracks()
        return
      }
      liveSessionRef.current = session
      liveSessionIdRef.current = `live-session-${Date.now()}`
      sessionCaptureIdsRef.current = []
      lastInputTranscriptRef.current = ""
      setConnectionState("live")
      setIsLive(true)

      setMessages((prev) => [
        ...prev,
        createMessage("system", `Live connected with model: ${liveModelName}`),
      ])

      await session.send(
        getLiveOpeningPrompt(mode),
        true
      )
      if (closedRef.current) {
        await stopLive()
        return
      }

      if (!isMuted) {
        const controller = await startAudioConversation(asAudioConversationSession(session))
        if (closedRef.current) {
          await controller.stop().catch(() => undefined)
          await stopLive()
          return
        }
        audioControllerRef.current = controller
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
              const transcript = message.inputTranscription.text.trim()
              if (transcript && transcript !== lastInputTranscriptRef.current) {
                lastInputTranscriptRef.current = transcript
                setMessages((prev) => [...prev, createMessage("user", transcript)])
              }
            }

            const assistantText = extractAssistantText(message)
            if (assistantText) {
              handleAssistantChunk(assistantText, message.turnComplete)
            }
          }
        } catch (error) {
          if (!closedRef.current) {
            const errorMessage = error instanceof Error ? error.message : "Connection closed unexpectedly."
            setLiveError(errorMessage)
            toast({
              title: "Live session interrupted",
              description: errorMessage,
            })

            const captureCount = sessionCaptureIdsRef.current.length
            await stopLive()

            if (captureCount > 0) {
              toast({
                title: "Captured frames preserved",
                description: "Review them later in Scan & Add.",
              })
            }
          }
        }
      })()

      if (closedRef.current) return
      await sendCurrentFrame()
    } catch (error) {
      const wasClosed = closedRef.current
      await stopLive()
      if (wasClosed) return
      const message = getLiveStartupErrorMessage(error)
      setLiveError(message)
      toast({
        title: "Unable to start live",
        description: message,
      })
    }
  }

  const toggleLive = async () => {
    if (isLive) {
      await stopLive({ openReview: true })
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
        audioControllerRef.current = await startAudioConversation(asAudioConversationSession(session))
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
      const dataUrl = getCurrentFrameDataUrl()
      if (!dataUrl) {
        throw new Error("Camera frame is not ready yet.")
      }

      await sendCurrentFrame(dataUrl)
      const session = liveSessionRef.current
      if (session) {
        await session.sendTextRealtime(getSnapshotPrompt(mode))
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

  const captureBodyScanFrame = async (view: "front" | "side") => {
    if (!isLive) {
      throw new Error("Start Gemini Live before capturing body-scan references from the camera.")
    }

    const dataUrl = getCurrentFrameDataUrl()
    if (!dataUrl) {
      throw new Error("Camera frame is not ready yet.")
    }

    await sendCurrentFrame(dataUrl)

    const session = liveSessionRef.current
    if (session) {
      await session.sendTextRealtime(
        view === "front"
          ? "The user captured the front body-scan reference. Give one short confirmation or one correction, then direct them to capture the side view next."
          : "The user captured the side body-scan reference. Give one short confirmation and tell them the reference set is ready for body generation if the frame looks good."
      )
    }

    return dataUrl
  }

  const captureForCloset = async () => {
    if (!isLive) return

    try {
      setIsCapturing(true)

      const imageDataUrl = getCurrentFrameDataUrl()
      if (!imageDataUrl) {
        throw new Error("Camera frame is not ready yet.")
      }

      const captureId = `live-capture-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      addLiveCapture({
        id: captureId,
        createdAt: new Date().toISOString(),
        imageDataUrl,
        source: "live-vision",
        sessionId: liveSessionIdRef.current ?? undefined,
      })
      sessionCaptureIdsRef.current = [captureId, ...sessionCaptureIdsRef.current]

      const session = liveSessionRef.current
      if (session) {
        await session.sendTextRealtime(
          "The user captured this frame to review later for closet entry. Continue the conversation without asking them to name or categorize the item yet."
        )
      }

      toast({
        title: "Capture saved",
        description: "This frame is queued for metadata review after the live session ends.",
      })
    } catch (error) {
      toast({
        title: "Capture failed",
        description: error instanceof Error ? error.message : "Could not save the current frame.",
      })
    } finally {
      setIsCapturing(false)
    }
  }

  useEffect(() => {
    setCameraStream(streamRef.current)
  }, [isLive, setCameraStream])

  useEffect(() => {
    if (!isLive) return
    if (autoDetect) {
      startFrameLoop()
    } else {
      stopFrameLoop()
    }
  }, [autoDetect, isLive, startFrameLoop, stopFrameLoop])

  useEffect(() => {
    const session = liveSessionRef.current
    if (!isLive || !session) return

    void session
      .sendTextRealtime(getModeSwitchPrompt(mode))
      .catch(() => {
        // Non-fatal.
      })
  }, [mode, isLive])

  useEffect(() => {
    return () => {
      void stopLive()
    }
  }, [stopLive])

  const lastSessionCaptures = useMemo(() => {
    if (lastSessionCaptureIds.length === 0) return []
    const captureIds = new Set(lastSessionCaptureIds)
    return liveCaptures.filter((capture) => captureIds.has(capture.id))
  }, [lastSessionCaptureIds, liveCaptures])

  return (
    <>
      <div className="flex flex-col h-[calc(100vh-3.5rem)]">
        <div className="flex flex-1 min-h-0 flex-col md:flex-row">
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

            <div className="flex-1 flex items-center justify-center relative overflow-hidden">
              <div className="absolute inset-0 bg-black/60">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={cn(
                    "h-full w-full object-cover transition-opacity duration-200",
                    isLive ? "opacity-100" : "opacity-35"
                  )}
                />
              </div>

              {!isLive ? (
                <div className="relative z-10 flex flex-col items-center text-center gap-3 px-6">
                  <div className="size-20 rounded-2xl bg-secondary/95 flex items-center justify-center shadow-sm">
                    <Video className="size-8 text-muted-foreground" />
                  </div>
                  <div>
                    <p className="font-medium">Start Gemini Live Vision</p>
                    <p className="text-sm text-muted-foreground max-w-xs mt-1">
                      Opens a real Gemini Live session with on-page camera preview and realtime voice.
                    </p>
                  </div>
                  <Button
                    type="button"
                    onClick={() => void toggleLive()}
                    disabled={connectionState === "connecting"}
                    className="gap-1.5"
                  >
                    <Video className="size-4" />
                    {connectionState === "connecting" ? "Connecting..." : "Start Session"}
                  </Button>
                  <p className="max-w-xs text-[11px] text-muted-foreground">
                    Camera and microphone stream only while Live is active. Captured frames stay on this device until
                    you save or clear them.
                  </p>
                </div>
              ) : (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/70 via-black/20 to-transparent p-4">
                  <div className="flex items-end justify-between gap-3 text-white">
                    <div>
                      <p className="text-sm font-medium">Live camera preview</p>
                      <p className="text-xs text-white/80">
                        Gemini sees the current frame stream while the session is active.
                      </p>
                    </div>
                    <Badge className="bg-white/12 text-white hover:bg-white/12">
                      {getModeLabel(mode)}
                    </Badge>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div
            className={cn(
              "flex h-[44vh] w-full flex-col border-t bg-card md:h-auto md:border-l md:border-t-0",
              mode === "body-scan" ? "md:w-[28rem] lg:w-[32rem]" : "md:w-80 lg:w-96"
            )}
          >
            <div className="flex items-center justify-between p-3 border-b">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-accent" />
                <h3 className="text-sm font-semibold">
                  {mode === "body-scan" ? "Body Scan Copilot" : "Live Copilot"}
                </h3>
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
                {authReady && !user && mode !== "body-scan" ? (
                  <Alert>
                    <AlertCircle className="size-4" />
                    <AlertTitle>{isFirebaseConfigured ? "Sign in required for Gemini Live" : "Local mode active"}</AlertTitle>
                    <AlertDescription className="space-y-2">
                      <p>
                        {isFirebaseConfigured
                          ? "Sign in with Google to open a realtime Gemini Live session. You can still review or clear saved captures locally."
                          : "Firebase auth is not configured locally. Realtime Gemini Live requires sign-in and live provider credentials."}
                      </p>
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

                {liveError ? (
                  <Alert variant="destructive">
                    <AlertCircle className="size-4" />
                    <AlertTitle>Live session issue</AlertTitle>
                    <AlertDescription>{liveError}</AlertDescription>
                  </Alert>
                ) : null}

                {mode === "body-scan" ? (
                  <LiveBodyScanPanel isLive={isLive} captureLiveImage={captureBodyScanFrame} />
                ) : null}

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
                      <p>Mode: {getModeLabel(mode)}</p>
                      <p>Frame stream: {autoDetect ? "1 FPS" : "Paused"}</p>
                      <p>Voice: {isMuted ? "Muted" : "Live mic + speaker"}</p>
                      <p>Queued captures: {liveCaptures.length}</p>
                    </CardContent>
                  </Card>
                )}

                {liveCaptures.length > 0 ? (
                  <Card className="py-2">
                    <CardContent className="space-y-3 text-xs">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <p className="font-medium text-foreground">Closet capture queue</p>
                          <p className="text-muted-foreground">
                            {liveCaptures.length} frame{liveCaptures.length === 1 ? "" : "s"} waiting for metadata.
                          </p>
                        </div>
                        <Badge variant="secondary">{liveCaptures.length}</Badge>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {liveCaptures.slice(0, 3).map((capture) => (
                          <div key={capture.id} className="overflow-hidden rounded-lg border bg-secondary/40">
                            <img
                              src={capture.imageDataUrl}
                              alt="Saved live capture"
                              className="aspect-[3/4] w-full object-cover"
                            />
                          </div>
                        ))}
                      </div>

                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="flex-1 gap-1.5 text-xs"
                          onClick={() => router.push("/scan?source=live")}
                        >
                          <Images className="size-3.5" />
                          Review in Scan & Add
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="gap-1 text-xs text-muted-foreground hover:text-destructive"
                          onClick={() => {
                            clearLiveCaptures()
                            toast({
                              title: "Capture queue cleared",
                              description: "Removed queued live frames from local storage.",
                            })
                          }}
                        >
                          <Trash2 className="size-3.5" />
                          Clear
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ) : null}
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
              {mode !== "body-scan" ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5 text-xs"
                  onClick={captureForCloset}
                  disabled={!isLive || isCapturing}
                >
                  <PlusSquare className="size-3.5" />
                  {isCapturing ? "Saving..." : "Capture Item"}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="destructive"
                className="text-xs gap-1.5"
                disabled={!isLive}
                onClick={() => void stopLive({ openReview: true })}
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
              onClick={() => void toggleLive()}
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
            {mode !== "body-scan" ? (
              <Button
                size="sm"
                variant="outline"
                disabled={!isLive || isCapturing}
                className="gap-1.5 text-xs"
                onClick={captureForCloset}
              >
                <PlusSquare className="size-3.5" />
                {isCapturing ? "Saving..." : "Capture Item"}
              </Button>
            ) : (
              <Badge variant="outline" className="h-8 px-3 text-[11px]">
                Front and side capture live in the body-scan panel
              </Badge>
            )}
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
              { value: "scan" as const, label: "Closet Scan", icon: Shirt },
              { value: "body-scan" as const, label: "Body Scan", icon: UserSquare2 },
              {
                value: "outfit-build" as const,
                label: "Outfit Build",
                icon: Sparkles,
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

      <Dialog open={reviewDialogOpen} onOpenChange={setReviewDialogOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Review live captures</DialogTitle>
            <DialogDescription>
              {lastSessionCaptures.length} capture{lastSessionCaptures.length === 1 ? "" : "s"} from your last Gemini
              Live session are queued. Add item names and categories when you are ready.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {lastSessionCaptures.length > 0 ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {lastSessionCaptures.slice(0, 6).map((capture) => (
                  <div key={capture.id} className="overflow-hidden rounded-xl border bg-secondary/40">
                    <img
                      src={capture.imageDataUrl}
                      alt="Captured outfit frame"
                      className="aspect-[3/4] w-full object-cover"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                Your captures stay queued locally until you review them.
              </div>
            )}

            <Card className="py-2">
              <CardContent className="space-y-1 text-sm text-muted-foreground">
                <p>Use Scan & Add to finish metadata entry later.</p>
                <p>The images stay in a temporary queue until you save or dismiss them.</p>
              </CardContent>
            </Card>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setReviewDialogOpen(false)}>
              Later
            </Button>
            <Button
              type="button"
              className="gap-1.5"
              onClick={() => {
                setReviewDialogOpen(false)
                router.push("/scan?source=live")
              }}
            >
              <Images className="size-3.5" />
              Review Captures
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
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
