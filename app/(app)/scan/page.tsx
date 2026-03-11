import { Suspense } from "react"
import { ScanContent } from "@/components/scan/scan-content"
import { Spinner } from "@/components/ui/spinner"

function ScanPageFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center px-4">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-4" />
        <span>Loading scan tools...</span>
      </div>
    </div>
  )
}

export default function ScanPage() {
  return (
    <Suspense fallback={<ScanPageFallback />}>
      <ScanContent />
    </Suspense>
  )
}
