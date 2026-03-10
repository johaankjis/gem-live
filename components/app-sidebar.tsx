"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  LayoutDashboard,
  Shirt,
  Bookmark,
  ScanLine,
  CheckCircle,
  Video,
  ShoppingBag,
  Settings,
  Sparkles,
} from "lucide-react"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarHeader,
  SidebarFooter,
  SidebarSeparator,
} from "@/components/ui/sidebar"
import { Button } from "@/components/ui/button"
import { useClosetCopilot } from "@/components/providers/closet-copilot-provider"
import { toast } from "@/hooks/use-toast"

function getInitials(displayName: string | null, email: string | null) {
  const source = displayName?.trim() || email?.trim() || "Guest"
  const parts = source.split(/[\s@._-]+/).filter(Boolean)
  if (parts.length === 0) return "G"
  return parts[0][0].toUpperCase()
}

const navItems = [
  { title: "Dashboard", href: "/", icon: LayoutDashboard },
  { title: "Closet", href: "/closet", icon: Shirt },
  { title: "Outfits", href: "/outfits", icon: Bookmark },
  { title: "Scan & Add", href: "/scan", icon: ScanLine },
  { title: "Style Check", href: "/style-check", icon: CheckCircle },
  { title: "Live Vision", href: "/live-vision", icon: Video },
  { title: "Shop Smarter", href: "/shop", icon: ShoppingBag },
]

const settingsItems = [
  { title: "Settings", href: "/settings", icon: Settings },
]

export function AppSidebar() {
  const pathname = usePathname()
  const { user, signInWithGoogle, authReady, isSyncing, isFirebaseConfigured } = useClosetCopilot()

  const displayName = user?.displayName ?? "Guest User"
  const email = user?.email ?? "Not signed in"

  const handleSignIn = async () => {
    try {
      await signInWithGoogle()
      toast({
        title: "Signed in",
        description: "Connected to your Google account.",
      })
    } catch (error) {
      toast({
        title: "Sign in failed",
        description: error instanceof Error ? error.message : "Could not sign in with Google.",
      })
    }
  }

  return (
    <Sidebar variant="sidebar" collapsible="icon">
      <SidebarHeader className="p-4">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <Sparkles className="size-4" />
          </div>
          <div className="flex flex-col group-data-[collapsible=icon]:hidden">
            <span className="text-sm font-semibold tracking-tight">Closet Copilot</span>
            <span className="text-[11px] text-muted-foreground leading-none">AI Wardrobe Assistant</span>
          </div>
        </Link>
      </SidebarHeader>
      <SidebarSeparator />
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Navigation</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {navItems.map((item) => {
                const isActive = pathname === item.href
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton asChild isActive={isActive} tooltip={item.title}>
                      <Link href={item.href}>
                        <item.icon className="size-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarSeparator />
        <SidebarGroup>
          <SidebarGroupLabel>Account</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {settingsItems.map((item) => {
                const isActive = pathname === item.href
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton asChild isActive={isActive} tooltip={item.title}>
                      <Link href={item.href}>
                        <item.icon className="size-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="p-4">
        {user ? (
          <div className="flex items-center gap-2.5 group-data-[collapsible=icon]:justify-center">
            <div className="size-8 rounded-full bg-accent text-accent-foreground text-xs font-medium flex items-center justify-center shrink-0">
              {getInitials(user?.displayName ?? null, user?.email ?? null)}
            </div>
            <div className="flex flex-col group-data-[collapsible=icon]:hidden">
              <span className="text-sm font-medium">{displayName}</span>
              <span className="text-[11px] text-muted-foreground leading-none">{email}</span>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border bg-sidebar-accent/50 p-3 group-data-[collapsible=icon]:hidden">
            <div className="mb-3 flex items-center gap-2.5">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground text-xs font-medium">
                {getInitials(null, null)}
              </div>
              <div className="flex flex-col">
                <span className="text-sm font-medium">Guest User</span>
                <span className="text-[11px] leading-none text-muted-foreground">Not signed in</span>
              </div>
            </div>
            <p className="mb-3 text-[11px] leading-5 text-muted-foreground">
              Log in to sync your closet and unlock 3D wardrobe generation.
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={handleSignIn}
                disabled={!authReady || isSyncing || !isFirebaseConfigured}
              >
                Log in
              </Button>
              <Button
                type="button"
                size="sm"
                className="flex-1"
                onClick={handleSignIn}
                disabled={!authReady || isSyncing || !isFirebaseConfigured}
              >
                Get started
              </Button>
            </div>
          </div>
        )}
      </SidebarFooter>
    </Sidebar>
  )
}
