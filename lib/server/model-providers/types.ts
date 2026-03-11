import type { JsonRecord, NormalizedTaskStatus } from "./shared"

export type ModelProviderName = "tripo" | "fal"

export type ModelTaskResult = {
  provider: ModelProviderName
  taskId: string
  status: NormalizedTaskStatus
  modelUrl?: string
  thumbnailUrl?: string
  previewUrl?: string
  error?: string
  metadata?: unknown
  extraAssetUrls?: string[]
  raw: JsonRecord
}

export type GarmentModelRequest = {
  imageUrl: string
  fileType?: string
}

export type HumanModelRequest = {
  imageUrl: string
  maskUrl?: string
  exportMeshes?: boolean
  include3dKeypoints?: boolean
}

export interface GarmentModelProvider {
  readonly provider: "tripo"
  isConfigured(): boolean
  createTask(input: GarmentModelRequest): Promise<ModelTaskResult>
  getTask(taskId: string): Promise<ModelTaskResult>
}

export interface HumanModelProvider {
  readonly provider: "fal"
  isConfigured(): boolean
  createTask(input: HumanModelRequest): Promise<ModelTaskResult>
  getTask(taskId: string): Promise<ModelTaskResult>
}
