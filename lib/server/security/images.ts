import sharp from "sharp"
import { z } from "zod"
import { ApiError, MiB } from "./http"

export const imageBodyLimit = 7 * MiB
export const imageSource = z.string().min(1).max(imageBodyLimit)

// Reject noncanonical base64 and unexpected file types before invoking a decoder.
export async function validateImage(source: string) {
  const header = /^data:image\/(jpeg|png|webp);base64,/.exec(source)
  if (!header) throw new ApiError(400)
  const data = source.slice(header[0].length)
  if (!data || data.length % 4 || data.length > Math.ceil(5 * MiB / 3) * 4) throw new ApiError(400)
  const bytes = Buffer.from(data, "base64")
  if (bytes.length > 5 * MiB || bytes.toString("base64") !== data) throw new ApiError(400)

  const format = header[1]
  const signature =
    (format === "jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
    (format === "png" && bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") ||
    (format === "webp" && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP")
  if (!signature) throw new ApiError(400)
  try {
    const info = await sharp(bytes, { limitInputPixels: 25_000_000 }).metadata()
    if (info.format !== format || (info.pages ?? 1) !== 1 ||
        info.width * info.height > 25_000_000 || info.width > 8192 || info.height > 8192) {
      throw new ApiError(400)
    }
  } catch {
    throw new ApiError(400)
  }
  return { mimeType: `image/${format}`, data }
}

// Only pass the signed-in owner's Firebase download URL to Tripo.
export function garmentSource(source: string, uid: string) {
  const bucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim()
  if (!bucket) throw new ApiError(503)
  const url = URL.parse(source)
  const prefix = `/v0/b/${bucket}/o/`
  if (!url || url.origin !== "https://firebasestorage.googleapis.com" || url.username || url.password ||
      url.hash || !url.pathname.startsWith(prefix)) throw new ApiError(400)

  const object = url.pathname.slice(prefix.length)
  const folder = encodeURIComponent(`wardrobe-source-images/${uid}/`)
  const token = url.searchParams.get("token")
  if (uid.includes("/") || !object.startsWith(folder) || !/^[\w-]{1,128}\.jpg$/.test(object.slice(folder.length)) ||
      url.searchParams.size !== 2 || url.searchParams.get("alt") !== "media" || !token ||
      !/^[\w-]{1,256}$/.test(token)) throw new ApiError(400)
  return url.href
}
