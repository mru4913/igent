import { Sidebar } from "./Sidebar"
import { useNavigationStore } from "@/stores/navigationStore"
import ChatPage from "@/pages/ChatPage"
import TasksPage from "@/pages/TasksPage"
import MemoryPage from "@/pages/MemoryPage"
import SettingsPage from "@/pages/SettingsPage"
import AssetsPage from "@/pages/AssetsPage"

export function AppLayout() {
  const { currentPage } = useNavigationStore()

  const renderPage = () => {
    switch (currentPage) {
      case "chat":
        return <ChatPage />
      case "tasks":
        return <TasksPage />
      case "memory":
        return <MemoryPage />
      case "assets":
        return <AssetsPage />
      case "settings":
        return <SettingsPage />
      default:
        return <ChatPage />
    }
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background">
      <Sidebar />
      <main className="flex-1 overflow-hidden">
        {renderPage()}
      </main>
    </div>
  )
}
