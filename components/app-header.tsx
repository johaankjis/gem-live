"use client"

import Link from "next/link"
import { useHydrated } from "@/hooks/use-hydrated"
import { Search, CloudRain, Sun, Moon } from "lucide-react"
import { useTheme } from "next-themes"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { toast } from "@/hooks/use-toast"

function getInitials(displayName: string | null, email: string | null) {
  const source = displayName?.trim() || email?.trim() || "User"
  const parts = source.split(/[\s@._-]+/).filter(Boolean)
  if (parts.length === 0) return "U"
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

export function AppHeader() {
  const { setTheme } = useTheme()
  const { weather, user, signOut, signInWithGoogle, authReady, isSyncing, isFirebaseConfigured } =
    useClosetCopilot()
  const mounted = useHydrated()
  const hasWeather = weather.condition !== "Unavailable"

  const handleSignIn = async () => {
    try {
      await signInWithGoogle()
      toast({
        title: "Signed in",
        description: "Connected to your Firebase account.",
      })
    } catch (error) {
      toast({
        title: "Sign in failed",
        description: error instanceof Error ? error.message : "Could not sign in.",
      })
    }
  }

  const handleSignOut = async () => {
    try {
      await signOut()
      toast({
        title: "Signed out",
        description: "You are now using local mode.",
      })
    } catch (error) {
      toast({
        title: "Sign out failed",
        description: error instanceof Error ? error.message : "Could not sign out.",
      })
    }
  }

  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b bg-background/95 backdrop-blur-sm px-4">
      <SidebarTrigger className="md:hidden" />
      <div className="relative flex-1 max-w-md">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
        <Input
          placeholder="Search your wardrobe..."
          className="pl-9 h-9 bg-secondary/50 border-0 focus-visible:ring-1"
          aria-label="Search your wardrobe"
        />
      </div>
      <div className="flex items-center gap-2 ml-auto">
        {hasWeather && (
          <Badge variant="secondary" className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 font-normal text-xs">
            <CloudRain className="size-3.5" />
            <span>
              {weather.city} &middot; {weather.temperatureF}&deg;F &middot; {weather.condition}
            </span>
          </Badge>
        )}
        {mounted ? (
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Toggle theme">
                  <Sun className="size-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
                  <Moon className="absolute size-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setTheme("light")}>Light</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setTheme("dark")}>Dark</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setTheme("system")}>System</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label="Profile menu">
                    <Avatar className="size-7">
                      <AvatarFallback className="bg-accent text-accent-foreground text-xs">
                        {getInitials(user?.displayName ?? null, user?.email ?? null)}
                      </AvatarFallback>
                    </Avatar>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem disabled>{user.email ?? "Signed in"}</DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/settings">Settings</Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={isSyncing} onClick={handleSignOut}>
                    {isSyncing ? "Syncing..." : "Sign out"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleSignIn}
                  disabled={!authReady || isSyncing || !isFirebaseConfigured}
                >
                  Log in
                </Button>
                <Button
                  size="sm"
                  onClick={handleSignIn}
                  disabled={!authReady || isSyncing || !isFirebaseConfigured}
                >
                  Get started
                </Button>
              </>
            )}
          </>
        ) : (
          <>
            <Button variant="ghost" size="icon-sm" aria-label="Toggle theme">
              <Sun className="size-4" />
            </Button>
            <Button variant="outline" size="sm" disabled>
              Log in
            </Button>
            <Button size="sm" disabled>
              Get started
            </Button>
          </>
        )}
      </div>
    </header>
  )
}
