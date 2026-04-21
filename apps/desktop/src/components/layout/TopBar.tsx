import { useEffect, useState } from "react"
import { useTopBarStore } from "@/stores/topBarStore"
import { listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"

import { cn } from "@/lib/utils"
import { usePlatform } from "@/hooks/usePlatform"

import { WindowControls } from "./WindowControls"

export function TopBar() {
  const title = useTopBarStore((s) => s.title)
  const actions = useTopBarStore((s) => s.actions)
  const leftExtras = useTopBarStore((s) => s.leftExtras)
  const platform = usePlatform()
  const isMac = platform === "macos"
  const isNonMac = platform !== "unknown" && !isMac

  const [isFullscreen, setIsFullscreen] = useState(false)

  useEffect(() => {
    if (!isMac) return

    let cancelled = false
    getCurrentWindow()
      .isFullscreen()
      .then((fs) => {
        if (!cancelled) setIsFullscreen(fs)
      })

    const unsub1 = listen("tauri://window-fullscreen", () =>
      setIsFullscreen(true)
    )
    const unsub2 = listen("tauri://window-unfullscreen", () =>
      setIsFullscreen(false)
    )

    return () => {
      cancelled = true
      unsub1.then((fn) => fn())
      unsub2.then((fn) => fn())
    }
  }, [isMac])

  const handleDoubleClick = async () => {
    if (isNonMac) {
      const win = getCurrentWindow()
      if (await win.isMaximized()) {
        await win.unmaximize()
      } else {
        await win.maximize()
      }
    }
  }

  const leftPadding = isMac ? (isFullscreen ? "w-3" : "w-[78px]") : "w-3"

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={handleDoubleClick}
      className={cn(
        "relative z-20 flex h-11 shrink-0 items-center gap-3"
      )}
    >
      <div
        data-tauri-drag-region
        className={cn(
          "flex h-full shrink-0 items-center transition-[width] duration-200",
          leftPadding
        )}
      />

      {leftExtras && (
        <div className="flex items-center gap-2" data-tauri-drag-region="false">
          {leftExtras}
        </div>
      )}

      <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center">
        <h1
          data-tauri-drag-region
          className="truncate text-sm font-semibold text-foreground"
        >
          {title}
        </h1>
      </div>

      {actions && (
        <div
          className="flex items-center gap-2 pr-3"
          data-tauri-drag-region="false"
        >
          {actions}
        </div>
      )}

      {isNonMac && <WindowControls />}
    </header>
  )
}
