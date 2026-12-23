"use client"

import {
  GoogleGenAI,
  Modality,
  type LiveServerContent,
  type LiveServerMessage,
  type Session,
} from "@google/genai"
import {
  authenticatedFetch,
  parseProviderApiError,
  readJsonSafe,
} from "@/lib/client/api-auth"

type RealtimeMediaChunk = {
  mimeType: string
  data: string
}

type GeminiLiveMessage =
  | ({ type: "serverContent" } & LiveServerContent)
  | ({ type: "toolCall" } & NonNullable<LiveServerMessage["toolCall"]>)
  | ({ type: "toolCallCancellation" } & NonNullable<LiveServerMessage["toolCallCancellation"]>)
  | { type: "goingAwayNotice"; timeLeft: number }

type QueueItem =
  | { kind: "message"; message: GeminiLiveMessage }
  | { kind: "error"; error: Error }
  | { kind: "close" }

type Subscriber = {
  queue: QueueItem[]
  resolvers: Array<() => void>
}

type PendingEvent =
  | { kind: "message"; message: LiveServerMessage }
  | { kind: "error"; error: Error }
  | { kind: "close"; event: CloseEvent }

export type GeminiLiveSession = {
  isClosed: boolean
  inConversation: boolean
  send(prompt: string, turnComplete?: boolean): Promise<void>
  sendTextRealtime(text: string): Promise<void>
  sendAudioRealtime(chunk: RealtimeMediaChunk): Promise<void>
  sendVideoRealtime(chunk: RealtimeMediaChunk): Promise<void>
  receive(): AsyncGenerator<GeminiLiveMessage>
  close(): Promise<void>
}

function parseDurationSeconds(value?: string) {
  if (!value?.endsWith("s")) return 0
  return Number(value.slice(0, -1)) || 0
}

function normalizeLiveError(error: unknown) {
  if (error instanceof Error) return error
  return new Error("Gemini Live connection failed.")
}

function closeEventToError(event: CloseEvent) {
  const reason = event.reason?.trim()
  return new Error(reason || `Gemini Live closed the connection (code ${event.code}).`)
}

class GeminiLiveSessionAdapter implements GeminiLiveSession {
  isClosed = false
  inConversation = false

  private readonly subscribers = new Set<Subscriber>()
  private closedByClient = false
  private terminalError: Error | null = null

  constructor(private readonly session: Session) {}

  async send(prompt: string, turnComplete = true) {
    this.ensureOpen()
    this.session.sendClientContent({
      turns: prompt,
      turnComplete,
    })
  }

  async sendTextRealtime(text: string) {
    this.ensureOpen()
    this.session.sendRealtimeInput({ text })
  }

  async sendAudioRealtime(chunk: RealtimeMediaChunk) {
    this.ensureOpen()
    this.session.sendRealtimeInput({ audio: chunk })
  }

  async sendVideoRealtime(chunk: RealtimeMediaChunk) {
    this.ensureOpen()
    this.session.sendRealtimeInput({ video: chunk })
  }

  async *receive(): AsyncGenerator<GeminiLiveMessage> {
    const subscriber: Subscriber = {
      queue: [],
      resolvers: [],
    }

    this.subscribers.add(subscriber)

    try {
      while (true) {
        const nextItem = subscriber.queue.shift()

        if (nextItem) {
          if (nextItem.kind === "message") {
            yield nextItem.message
            continue
          }

          if (nextItem.kind === "error") {
            throw nextItem.error
          }

          return
        }

        if (this.terminalError) {
          throw this.terminalError
        }

        if (this.isClosed) {
          return
        }

        await new Promise<void>((resolve) => {
          subscriber.resolvers.push(resolve)
        })
      }
    } finally {
      this.subscribers.delete(subscriber)
    }
  }

  async close() {
    if (this.isClosed) return

    this.closedByClient = true
    this.isClosed = true
    this.session.close()
    this.broadcast({ kind: "close" })
  }

  handleMessage(message: LiveServerMessage) {
    if (message.serverContent) {
      this.broadcast({
        kind: "message",
        message: {
          type: "serverContent",
          ...message.serverContent,
        },
      })
      return
    }

    if (message.toolCall) {
      this.broadcast({
        kind: "message",
        message: {
          type: "toolCall",
          ...message.toolCall,
        },
      })
      return
    }

    if (message.toolCallCancellation) {
      this.broadcast({
        kind: "message",
        message: {
          type: "toolCallCancellation",
          ...message.toolCallCancellation,
        },
      })
      return
    }

    if (message.goAway) {
      this.broadcast({
        kind: "message",
        message: {
          type: "goingAwayNotice",
          timeLeft: parseDurationSeconds(message.goAway.timeLeft),
        },
      })
    }
  }

  handleError(error: Error) {
    if (this.terminalError || this.closedByClient) return

    this.terminalError = error
    this.isClosed = true
    this.broadcast({ kind: "error", error })
  }

  handleClose(event: CloseEvent) {
    if (this.closedByClient) {
      this.isClosed = true
      this.broadcast({ kind: "close" })
      return
    }

    const error = closeEventToError(event)
    this.handleError(error)
  }

  private ensureOpen() {
    if (this.isClosed) {
      throw new Error("This Gemini Live session has been closed.")
    }
  }

  private broadcast(item: QueueItem) {
    for (const subscriber of this.subscribers) {
      subscriber.queue.push(item)
      const resolvers = subscriber.resolvers.splice(0)
      for (const resolve of resolvers) {
        resolve()
      }
    }
  }
}

export async function createLiveToken(options?: {
  fetchImpl?: typeof fetch
  getToken?: () => Promise<string | null>
}) {
  const response = await authenticatedFetch(
    "/api/gemini/live-token",
    {
      method: "POST",
      cache: "no-store",
    },
    {
      fetchImpl: options?.fetchImpl,
      getToken: options?.getToken,
    }
  )

  if (!response.ok) {
    throw await parseProviderApiError(
      response,
      "Failed to create a Gemini Live token.",
      {
        feature: "Gemini Live",
        resource: "live-token",
      }
    )
  }

  const payload = await readJsonSafe<{
    token?: string
    error?: string
  }>(response)

  if (!payload?.token) {
    throw new Error(payload?.error ?? "Failed to create a Gemini Live token.")
  }

  return payload.token
}

export async function connectGeminiLiveSession(params: {
  model: string
  systemInstruction: string
}) {
  const token = await createLiveToken()

  const ai = new GoogleGenAI({
    apiKey: token,
    httpOptions: { apiVersion: "v1alpha" },
  })

  const pendingEvents: PendingEvent[] = []
  let adapter: GeminiLiveSessionAdapter | null = null

  const forwardEvent = (event: PendingEvent) => {
    if (!adapter) {
      pendingEvents.push(event)
      return
    }

    if (event.kind === "message") {
      adapter.handleMessage(event.message)
      return
    }

    if (event.kind === "error") {
      adapter.handleError(event.error)
      return
    }

    adapter.handleClose(event.event)
  }

  const session = await ai.live.connect({
    model: params.model,
    config: {
      responseModalities: [Modality.AUDIO],
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      temperature: 0.35,
      proactivity: {
        proactiveAudio: true,
      },
      systemInstruction: params.systemInstruction,
    },
    callbacks: {
      onmessage: (message) => {
        forwardEvent({ kind: "message", message })
      },
      onerror: (event) => {
        forwardEvent({
          kind: "error",
          error: normalizeLiveError(event.error),
        })
      },
      onclose: (event) => {
        forwardEvent({ kind: "close", event })
      },
    },
  })

  adapter = new GeminiLiveSessionAdapter(session)

  for (const pendingEvent of pendingEvents) {
    forwardEvent(pendingEvent)
  }

  return adapter
}
