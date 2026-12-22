// Only accept JSON numbers. Coercion would also turn booleans and arrays into scores.
export function analysisScore(value: unknown, max: number, fallback: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(1, Math.min(max, value))
    : fallback
}

export function analysisText(value: unknown) {
  return typeof value === "string" ? value.trim() : ""
}

export function analysisTextList(value: unknown, limit: number) {
  const entries: string[] = []
  if (!Array.isArray(value)) return entries

  for (const entry of value) {
    const text = analysisText(entry)
    if (text) entries.push(text)
    if (entries.length === limit) break
  }
  return entries
}
