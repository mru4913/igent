import { useEffect } from "react"
import AssetsPage from "@/pages/AssetsPage"
import ChatPage from "@/pages/ChatPage"
import PluginsPage from "@/pages/PluginsPage"
import SettingsPage from "@/pages/SettingsPage"
import TasksPage from "@/pages/TasksPage"
import { useNavigationStore } from "@/stores/navigationStore"
import { getCurrentWindow } from "@tauri-apps/api/window"

import { getPlatform } from "@/hooks/usePlatform"

import { NavBar } from "./NavBar"
import { TopBar } from "./TopBar"

export function AppLayout() {
  const { currentPage } = useNavigationStore()

  useEffect(() => {
    const p = getPlatform()
    if (p !== "macos" && p !== "unknown") {
      getCurrentWindow().setDecorations(false)
    }
  }, [])

  const renderPage = () => {
    switch (currentPage) {
      case "chat":
        return <ChatPage />
      case "tasks":
        return <TasksPage />
      case "assets":
        return <AssetsPage />
      case "plugins":
        return <PluginsPage />
      case "settings":
        return <SettingsPage />
      default:
        return <ChatPage />
    }
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-muted">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <NavBar />
        <main className="flex-1 overflow-hidden rounded-tl-[10px] border-l border-t border-border/60 bg-background">
          {renderPage()}
        </main>
      </div>
    </div>
  )
}
