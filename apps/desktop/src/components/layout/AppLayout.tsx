import AssetsPage from "@/pages/AssetsPage"
import ChatPage from "@/pages/ChatPage"
import PluginsPage from "@/pages/PluginsPage"
import SettingsPage from "@/pages/SettingsPage"
import TasksPage from "@/pages/TasksPage"
import { useNavigationStore } from "@/stores/navigationStore"

import { NavBar } from "./NavBar"

export function AppLayout() {
  const { currentPage } = useNavigationStore()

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
    <div className="flex h-screen w-screen overflow-hidden bg-background">
      <NavBar />
      <main className="flex-1 overflow-hidden">{renderPage()}</main>
    </div>
  )
}
