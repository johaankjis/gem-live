"use client"

import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar"
import { AppSidebar } from "@/components/app-sidebar"
import { AppHeader } from "@/components/app-header"
import { BottomNav } from "@/components/bottom-nav"
import { ClosetCopilotProvider, ClosetNotices } from "@/components/providers/closet-copilot-provider"

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <ClosetCopilotProvider>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset>
          <AppHeader />
          <ClosetNotices />
          <div className="flex-1 overflow-y-auto pb-20 md:pb-0">
            {children}
          </div>
        </SidebarInset>
        <BottomNav />
      </SidebarProvider>
    </ClosetCopilotProvider>
  )
}
