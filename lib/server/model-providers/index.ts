import { falHumanProvider } from "./fal-human"
import { tripoGarmentProvider } from "./tripo-garment"
import type { GarmentModelProvider, HumanModelProvider } from "./types"

export function getGarmentModelProvider(
  providerName = process.env.GARMENT_3D_PROVIDER ?? "tripo"
): GarmentModelProvider {
  switch (providerName) {
    case "tripo":
      return tripoGarmentProvider
    default:
      throw new Error(`Unsupported garment 3D provider: ${providerName}`)
  }
}

export function getHumanModelProvider(
  providerName = process.env.HUMAN_3D_PROVIDER ?? "fal"
): HumanModelProvider {
  switch (providerName) {
    case "fal":
      return falHumanProvider
    default:
      throw new Error(`Unsupported human 3D provider: ${providerName}`)
  }
}
