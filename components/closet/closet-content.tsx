"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { useHydrated } from "@/hooks/use-hydrated"
import { Loader2, Search, ScanLine, SlidersHorizontal } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { useIsMobile } from "@/hooks/use-mobile"
import { DEFAULT_CLOTHING_CATEGORIES } from "@/lib/data"
import { ClothingItemCard } from "./clothing-item-card"
import { ItemDetailDrawer } from "./item-detail-drawer"
import { ClosetStagePanel } from "./closet-stage-panel"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"

const seasons = ["All Seasons", "Summer", "Winter"]

export function ClosetContent() {
  const { items, removeItem, storageHydrated } = useClosetCopilot()
  const mounted = useHydrated()
  const [search, setSearch] = useState("")
  const [category, setCategory] = useState("All")
  const [season, setSeason] = useState("All Seasons")
  const [sortBy, setSortBy] = useState("most-worn")
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const isMobile = useIsMobile()

  const categories = useMemo(() => {
    const values = new Set<string>(DEFAULT_CLOTHING_CATEGORIES)
    for (const item of items) {
      if (item.category.trim()) values.add(item.category)
    }
    return ["All", ...Array.from(values)]
  }, [items])

  const filtered = items
    .filter((item) => {
      const matchSearch = item.name.toLowerCase().includes(search.toLowerCase())
      const matchCategory = category === "All" || item.category === category
      const matchSeason = season === "All Seasons" || item.season === season || item.season === "All"
      return matchSearch && matchCategory && matchSeason
    })
    .sort((a, b) => {
      if (sortBy === "most-worn") return b.wearCount - a.wearCount
      if (sortBy === "least-worn") return a.wearCount - b.wearCount
      if (sortBy === "recent") {
        return new Date(b.createdAt ?? b.lastWorn).getTime() - new Date(a.createdAt ?? a.lastWorn).getTime()
      }
      return 0
    })
  const hasActiveFilters = search.trim().length > 0 || category !== "All" || season !== "All Seasons"
  const selectedItem = filtered.find((item) => item.id === selectedItemId) ?? filtered[0] ?? null

  return (
    <div className="p-4 md:p-6 lg:p-8 space-y-5">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Closet</h1>
          <p className="text-sm text-muted-foreground">
            {storageHydrated ? `${items.length} items in your wardrobe` : "Loading your wardrobe..."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" className="gap-1.5" asChild>
            <Link href="/scan">
              <ScanLine className="size-3.5" />
              Scan to Add
            </Link>
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="space-y-3">
        <div className="relative max-w-md">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search items (e.g., 'black hoodie')"
            className="pl-9 h-9"
            aria-label="Search closet items"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Category chips */}
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={cn(
                  "px-2.5 py-1 text-xs font-medium rounded-full border transition-colors",
                  category === cat
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-muted-foreground hover:border-foreground/20"
                )}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="h-5 w-px bg-border hidden md:block" />

          {/* Season chips */}
          <div className="flex flex-wrap gap-1.5">
            {seasons.map((s) => (
              <button
                key={s}
                onClick={() => setSeason(s)}
                className={cn(
                  "px-2.5 py-1 text-xs font-medium rounded-full border transition-colors",
                  season === s
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background text-muted-foreground hover:border-foreground/20"
                )}
              >
                {s}
              </button>
            ))}
          </div>

          <div className="ml-auto">
            {mounted ? (
              <Select value={sortBy} onValueChange={setSortBy}>
                <SelectTrigger className="h-8 w-36 text-xs">
                  <SlidersHorizontal className="mr-1.5 size-3" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="most-worn">Most worn</SelectItem>
                  <SelectItem value="least-worn">Least worn</SelectItem>
                  <SelectItem value="recent">Recently added</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <Button variant="outline" size="sm" className="h-8 w-36 justify-start text-xs" disabled>
                <SlidersHorizontal className="mr-1.5 size-3" />
                Most worn
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="xl:grid xl:grid-cols-[minmax(0,1.55fr)_minmax(380px,0.95fr)] xl:items-start xl:gap-6">
        <div>
          {!storageHydrated ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-muted-foreground">
              <Loader2 className="mb-3 size-6 animate-spin" />
              <p className="text-sm">Loading your closet...</p>
            </div>
          ) : filtered.length > 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {filtered.map((item) => (
                <ClothingItemCard
                  key={item.id}
                  item={item}
                  selected={item.id === selectedItem?.id}
                  onRemove={() => removeItem(item.id)}
                  onClick={() => {
                    setSelectedItemId(item.id)
                    if (isMobile) {
                      setDrawerOpen(true)
                    }
                  }}
                />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-secondary">
                <Search className="size-7 text-muted-foreground" />
              </div>
              <p className="font-medium">{hasActiveFilters ? "No items found" : "Your closet is empty"}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {hasActiveFilters
                  ? "Try adjusting your search or filters"
                  : "Use Scan to Add to build your wardrobe."}
              </p>
            </div>
          )}
        </div>

        <ClosetStagePanel
          item={selectedItem}
          onOpenDetails={() => {
            if (!selectedItem) return
            setDrawerOpen(true)
          }}
        />
      </div>

      {/* Item Detail Drawer */}
      <ItemDetailDrawer
        item={selectedItem}
        open={drawerOpen}
        onRemove={(itemId) => {
          removeItem(itemId)
          setDrawerOpen(false)
          setSelectedItemId(null)
        }}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  )
}
