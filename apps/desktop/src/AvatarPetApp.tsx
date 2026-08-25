import { useEffect } from "react"

import { ThemeProvider } from "@/components/theme-provider"
import { AvatarPetRoot } from "@/components/avatar/AvatarPetRoot"
import { useAvatarStore } from "@/stores/avatarStore"

export default function AvatarPetApp() {
  const initialize = useAvatarStore((s) => s.initialize)
  const dispose = useAvatarStore((s) => s.dispose)

  useEffect(() => {
    initialize("pet")
    return () => dispose()
  }, [initialize, dispose])

  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
      <AvatarPetRoot />
    </ThemeProvider>
  )
}
