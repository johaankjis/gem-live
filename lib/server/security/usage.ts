import type { ModelProviderName } from "@/lib/server/model-providers/types"
import { firebase } from "./firebase"
import { ApiError } from "./http"

// Fixed UTC minute/day windows. Keep one document per user and operation.
const limits = {
  scan: [10, 100],
  style: [10, 100],
  recommend: [10, 100],
  live: [15, 150],
  token: [3, 20],
  tripo: [3, 10],
  fal: [2, 5],
  poll: [60, 3000],
  bake: [3, 20],
} as const

type Task = { provider: ModelProviderName; taskId: string }

function taskPath(task: Task) {
  return `providerTasks/${task.provider}-${task.taskId}`
}

export async function bindTask(uid: string, task: Task) {
  try {
    // create() is atomic and must never replace a previous owner's binding.
    await firebase.database().doc(taskPath(task)).create({ uid, createdAt: new Date() })
  } catch {
    throw new ApiError(503)
  }
}

type Operation = Exclude<keyof typeof limits, "poll" | "bake">

export async function reserve(uid: string, operation: Operation): Promise<void>
export async function reserve(uid: string, operation: "poll" | "bake", task: Task): Promise<void>
export async function reserve(uid: string, operation: keyof typeof limits, task?: Task) {
  const [minuteLimit, dayLimit] = limits[operation]
  try {
    const db = firebase.database()
    const userKey = Buffer.from(uid).toString("base64url")
    const quota = db.doc(`providerQuotas/${userKey}.${operation}`)
    await db.runTransaction(async (transaction) => {
      if (task) {
        const binding = await transaction.get(db.doc(taskPath(task)))
        if (binding.get("uid") !== uid) throw new ApiError(404)
      }

      const previous = (await transaction.get(quota)).data()
      const minute = Math.floor(Date.now() / 60_000)
      const day = Math.floor(minute / 1440)
      const minuteCount = previous?.minute === minute ? previous.minuteCount : 0
      const dayCount = previous?.day === day ? previous.dayCount : 0
      if (minuteCount >= minuteLimit || dayCount >= dayLimit) throw new ApiError(429)
      transaction.set(quota, { minute, day, minuteCount: minuteCount + 1, dayCount: dayCount + 1 })
    })
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError(503)
  }
}
