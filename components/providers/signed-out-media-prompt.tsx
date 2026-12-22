"use client"

import { useId } from "react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"

export function SignedOutMediaPrompt({
  onAdd, onDismiss, onDelete, status,
}: {
  onAdd: () => void
  onDismiss: () => void
  onDelete: () => void
  status: string
}) {
  const headingId = useId()
  return (
    <section
      aria-labelledby={headingId}
      className="fixed inset-x-4 bottom-20 z-40 space-y-2 rounded-lg border bg-background px-4 py-3 shadow-lg sm:left-auto sm:max-w-sm md:bottom-4"
    >
      <h2 id={headingId} className="text-sm font-semibold">Photos saved without an account</h2>
      <p className="text-sm">
        Photos or scans on this browser aren’t linked to an account. Add them only if they’re yours.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={onAdd}>Add to my account</Button>
        <Button type="button" size="sm" variant="outline" onClick={onDismiss}>Not now</Button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" size="sm" variant="outline">Delete from this browser</Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete photos and scans without an account?</AlertDialogTitle>
              <AlertDialogDescription>
                This permanently removes the photos and scans saved without an account on this browser.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={onDelete}>Delete</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      <div role="status" className="text-sm">{status}</div>
    </section>
  )
}
