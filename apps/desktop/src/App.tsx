import { useEffect } from "react"
import { useChatStore } from "@/stores/chatStore"
import { useSettingsStore } from "@/stores/settingsStore"
import { useTasksStore } from "@/stores/tasksStore"

import { AppLayout } from "./components/layout/AppLayout"
import { ThemeProvider } from "./components/theme-provider"
import { Toaster } from "./components/ui/toaster"

function App() {
  const initializeSettings = useSettingsStore((state) => state.initialize)
  const initializeChat = useChatStore((state) => state.initialize)
  const disposeChat = useChatStore((state) => state.dispose)
  const initializeTasks = useTasksStore((state) => state.initialize)
  const disposeTasks = useTasksStore((state) => state.dispose)

  useEffect(() => {
    initializeSettings()
    initializeChat()
    initializeTasks()
    return () => {
      disposeChat()
      disposeTasks()
    }
  }, [initializeSettings, initializeChat, disposeChat, initializeTasks, disposeTasks])

  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
      <AppLayout />
      <Toaster />
    </ThemeProvider>
  )
}

export default App
