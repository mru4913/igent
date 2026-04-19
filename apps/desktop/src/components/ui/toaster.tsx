import { useToastStore } from "@/stores/toastStore"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"

export function Toaster() {
  const { toasts, removeToast } = useToastStore()

  if (toasts.length === 0) return null

  return (
    <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 md:max-w-[420px]">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cn(
            "pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-lg border p-4 pr-8 shadow-lg backdrop-blur-sm animate-in slide-in-from-bottom-2",
            t.variant === "destructive"
              ? "border-destructive/50 bg-destructive/90 text-destructive-foreground"
              : "border-border bg-background/95 text-foreground"
          )}
        >
          <div className="flex-1 space-y-1">
            {t.title && (
              <p className="text-sm font-semibold leading-none">{t.title}</p>
            )}
            <p className="text-sm opacity-90">{t.description}</p>
          </div>
          <button
            onClick={() => removeToast(t.id)}
            className="absolute right-2 top-2 rounded-md p-1 opacity-50 transition-opacity hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  )
}
