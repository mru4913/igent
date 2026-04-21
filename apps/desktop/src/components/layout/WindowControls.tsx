import { Minus, Square, X } from "lucide-react"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { cn } from "@/lib/utils"

export function WindowControls({ className }: { className?: string }) {
  const win = getCurrentWindow()

  const toggleMaximize = async () => {
    if (await win.isMaximized()) {
      await win.unmaximize()
    } else {
      await win.maximize()
    }
  }

  return (
    <div
      className={cn("flex h-full items-center", className)}
      data-tauri-drag-region="false"
    >
      <button
        type="button"
        onClick={() => win.minimize()}
        className="flex h-full w-12 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        <Minus className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={toggleMaximize}
        className="flex h-full w-12 items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        <Square className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={() => win.close()}
        className="flex h-full w-12 items-center justify-center text-muted-foreground transition-colors hover:bg-destructive hover:text-destructive-foreground"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
