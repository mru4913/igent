import { useEffect } from "react"
import { useSettingsStore } from "@/stores/settingsStore"
import { useChatStore } from "@/stores/chatStore"
import { TailwindIndicator } from "./components/tailwind-indicator"
import { ThemeProvider } from "./components/theme-provider"
import { AppLayout } from "./components/layout/AppLayout"

function App() {
  const initializeSettings = useSettingsStore((state) => state.initialize)
  const initializeChat = useChatStore((state) => state.initialize)

  useEffect(() => {
    initializeSettings()
    initializeChat()
  }, [initializeSettings, initializeChat])

  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
      <AppLayout />
      <TailwindIndicator />
    </ThemeProvider>
  )
}

export default App
