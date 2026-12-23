"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"
import { fetchModelTask, mergeGarmentModelTask } from "@/lib/client/model-task"
import type { ClothingItem } from "@/lib/data"

export function useGarmentModelRefresh(item: ClothingItem | null, enabled = true) {
  const { user, authReady, storageHydrated, updateItem } = useClosetCopilot()
  const itemId = item?.id
  const taskId = item?.model3d?.taskId
  const canRefresh = Boolean(user && authReady && storageHydrated && taskId)
  const refreshKey = canRefresh ? `${user?.uid}:${itemId}:${taskId}` : null
  const activeRequest = useRef<AbortController | null>(null)
  const [refresh, setRefresh] = useState<{ key: string; pending: boolean; error?: string } | null>(null)

  const refreshModelStatus = useCallback(async () => {
    if (!refreshKey || !itemId || !taskId) return

    activeRequest.current?.abort()
    const controller = new AbortController()
    activeRequest.current = controller
    setRefresh({ key: refreshKey, pending: true })

    try {
      const result = await fetchModelTask("tripo", taskId, controller.signal)
      if (controller.signal.aborted) return

      updateItem(itemId, ({ model3d }) => {
        const model = mergeGarmentModelTask(model3d, taskId, result)
        return model === model3d ? null : { model3d: model }
      })
      setRefresh({ key: refreshKey, pending: false })
    } catch (error) {
      if (controller.signal.aborted) return
      setRefresh({
        key: refreshKey,
        pending: false,
        error: error instanceof Error ? error.message : "Could not refresh the 3D model status.",
      })
    }
  }, [itemId, refreshKey, taskId, updateItem])

  useEffect(() => {
    if (!enabled || !refreshKey) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Expose the in-flight refresh immediately for the selected task.
    void refreshModelStatus()
    return () => activeRequest.current?.abort()
  }, [enabled, refreshKey, refreshModelStatus])

  const currentRefresh = refresh?.key === refreshKey ? refresh : null
  return {
    canRefresh,
    canRenderInteractiveModel: !canRefresh || currentRefresh?.pending === false,
    isRefreshingModel: currentRefresh?.pending ?? false,
    refreshError: currentRefresh?.error ?? item?.model3d?.error,
    refreshModelStatus,
  }
}
