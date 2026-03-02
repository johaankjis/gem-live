"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  LayoutDashboard,
  Shirt,
  Bookmark,
  Video,
  ShoppingBag,
} from "lucide-react"
import { cn } from "@/lib/utils"

const navItems = [
  { title: "Home", href: "/", icon: LayoutDashboard },
  { title: "Closet", href: "/closet", icon: Shirt },
  { title: "Live", href: "/live-vision", icon: Video },
  { title: "Outfits", href: "/outfits", icon: Bookmark },
  { title: "Shop", href: "/shop", icon: ShoppingBag },
]

export function BottomNav() {
  const pathname = usePathname()

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 border-t bg-background/95 backdrop-blur-sm md:hidden"
      role="navigation"
      aria-label="Mobile navigation"
    >
      <div className="flex items-center justify-around py-2">
        {navItems.map((item) => {
          const isActive = pathname === item.href
          return (
            <Link
              key={item.title}
              href={item.href}
              className={cn(
                "flex flex-col items-center gap-0.5 px-3 py-1.5 text-[11px] font-medium transition-colors rounded-lg",
                isActive
                  ? "text-accent"
                  : "text-muted-foreground hover:text-foreground"
              )}
              aria-current={isActive ? "page" : undefined}
            >
              <item.icon className={cn("size-5", isActive && "text-accent")} />
              <span>{item.title}</span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
