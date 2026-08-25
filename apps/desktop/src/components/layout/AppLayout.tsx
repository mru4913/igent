import { useEffect } from "react"
import AssetsPage from "@/pages/AssetsPage"
import AvatarPage from "@/pages/AvatarPage"
import ChatPage from "@/pages/ChatPage"
import PluginsPage from "@/pages/PluginsPage"
import SettingsPage from "@/pages/SettingsPage"
import TasksPage from "@/pages/TasksPage"
import { useAvatarStore } from "@/stores/avatarStore"
import { useNavigationStore } from "@/stores/navigationStore"
import { getCurrentWindow } from "@tauri-apps/api/window"

import { getPlatform } from "@/hooks/usePlatform"

import { NavBar } from "./NavBar"
import { TopBar } from "./TopBar"

export function AppLayout() {
  const { currentPage } = useNavigationStore()
  const initialize = useAvatarStore((s) => s.initialize)
  const dispose = useAvatarStore((s) => s.dispose)
  const setPaused = useAvatarStore((s) => s.setPaused)

  useEffect(() => {
    const p = getPlatform()
    if (p !== "macos" && p !== "unknown") {
      getCurrentWindow().setDecorations(false)
    }
  }, [])

  useEffect(() => {
    initialize("main")
    return () => dispose()
  }, [initialize, dispose])

  // Freeze the WebGL render loop when the avatar page is not visible so the
  // GPU stays quiet but the canvas/texture memory is retained.
  useEffect(() => {
    setPaused(currentPage !== "avatar")
  }, [currentPage, setPaused])

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-muted">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <NavBar />
        <main className="relative flex-1 overflow-hidden rounded-tl-[10px] border-l border-t border-border/60 bg-background">
          {/* Avatar page stays mounted to preserve WebGL context. */}
          <div
            className="absolute inset-0"
            style={{ display: currentPage === "avatar" ? "block" : "none" }}
          >
            <AvatarPage />
          </div>
          {currentPage === "chat" && <ChatPage />}
          {currentPage === "tasks" && <TasksPage />}
          {currentPage === "assets" && <AssetsPage />}
          {currentPage === "plugins" && <PluginsPage />}
          {currentPage === "settings" && <SettingsPage />}
        </main>
      </div>
    </div>
  )
}
