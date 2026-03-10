"use client"

import React from "react"
import Script from "next/script"
import { Move3d } from "lucide-react"

export function NativeModelViewer({
  src,
  alt,
  poster,
  className,
}: {
  src: string
  alt: string
  poster?: string
  className?: string
}) {
  return (
    <>
      <Script
        id="google-model-viewer"
        type="module"
        src="https://unpkg.com/@google/model-viewer/dist/model-viewer.min.js"
        strategy="afterInteractive"
      />
      <div className={className}>
        {React.createElement("model-viewer", {
          src,
          alt,
          poster,
          className: "h-full w-full bg-transparent",
          style: {
            width: "100%",
            height: "100%",
            backgroundColor: "transparent",
            ["--poster-color" as string]: "transparent",
          } as React.CSSProperties,
          loading: "eager",
          reveal: "auto",
          exposure: "1.05",
          "shadow-intensity": "1",
          "camera-controls": true,
          "auto-rotate": true,
          "interaction-prompt": "none",
          "touch-action": "pan-y",
          crossorigin: "anonymous",
        } as Record<string, unknown>)}

        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-center justify-between rounded-full border border-white/20 bg-black/45 px-3 py-2 text-[11px] font-medium tracking-[0.2em] text-white/80 uppercase backdrop-blur">
          <span className="flex items-center gap-2">
            <Move3d className="size-3.5" />
            3D Render
          </span>
          <span>Drag to rotate</span>
        </div>
      </div>
    </>
  )
}
