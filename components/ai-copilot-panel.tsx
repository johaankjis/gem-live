"use client"

import { useState } from "react"
import { Send, Mic, ImagePlus, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"

const suggestedPrompts = [
  "Plan outfits for the week",
  "What should I buy next?",
  "Make it more formal",
]

export function AICopilotPanel({ className }: { className?: string }) {
  const [messages, setMessages] = useState<Array<{ id: string; role: "user"; content: string }>>([])
  const [input, setInput] = useState("")
  const [isLive, setIsLive] = useState(false)

  const handleSend = () => {
    const trimmed = input.trim()
    if (!trimmed) return
    setMessages((prev) => [
      ...prev,
      {
        id: `msg-${Date.now()}`,
        role: "user",
        content: trimmed,
      },
    ])
    setInput("")
  }

  return (
    <div className={cn("flex flex-col border-l bg-card", className)}>
      <div className="flex items-center justify-between p-4 border-b">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-accent" />
          <h3 className="text-sm font-semibold">AI Copilot</h3>
        </div>
        <button
          onClick={() => setIsLive(!isLive)}
          className={cn(
            "flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
            isLive
              ? "bg-accent/15 text-accent"
              : "bg-secondary text-muted-foreground"
          )}
          aria-label={isLive ? "Stop live mode" : "Start live mode"}
        >
          <span className={cn("size-1.5 rounded-full", isLive ? "bg-accent animate-pulse" : "bg-muted-foreground")} />
          {isLive ? "Live: Listening" : "Live: Off"}
        </button>
      </div>

      <ScrollArea className="flex-1 h-0">
        <div className="flex flex-col gap-3 p-4">
          {messages.length === 0 ? (
            <div className="text-xs text-muted-foreground rounded-lg border border-dashed p-3 text-center">
              Ask a question and start a new copilot thread.
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={cn(
                  "flex flex-col gap-1 max-w-[85%]",
                  msg.role === "user" ? "self-end items-end" : "self-start items-start"
                )}
              >
                <div
                  className={cn(
                    "rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
                    msg.role === "user"
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-secondary-foreground"
                  )}
                >
                  {msg.content}
                </div>
              </div>
            ))
          )}
        </div>
      </ScrollArea>

      <div className="p-3 border-t">
        <div className="flex flex-wrap gap-1.5 mb-2.5">
          {suggestedPrompts.map((prompt) => (
            <button
              key={prompt}
              onClick={() => setInput(prompt)}
              className="text-[11px] px-2.5 py-1 rounded-full border bg-background text-muted-foreground hover:text-foreground hover:border-accent/50 transition-colors"
            >
              {prompt}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask your copilot..."
            className="flex-1 h-9 text-sm"
            aria-label="Message input"
          />
          <Button size="icon-sm" variant="ghost" aria-label="Upload image">
            <ImagePlus className="size-4" />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label="Voice input">
            <Mic className="size-4" />
          </Button>
          <Button size="icon-sm" aria-label="Send message" onClick={handleSend}>
            <Send className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}

export function AICopilotMiniToggle() {
  return (
    <Badge variant="secondary" className="gap-1.5 cursor-pointer hover:bg-secondary/80 transition-colors">
      <Sparkles className="size-3" />
      Ask Copilot
    </Badge>
  )
}
