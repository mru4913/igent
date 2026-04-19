import { useEffect, useMemo, useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"

interface ThinkingBlockProps {
  content: string
  isStreaming?: boolean
  startedAt?: number
  completedAt?: number
}

export function ThinkingBlock({
  content,
  isStreaming = false,
  startedAt,
  completedAt,
}: ThinkingBlockProps) {
  const [isOpen, setIsOpen] = useState(isStreaming)

  useEffect(() => {
    if (isStreaming) setIsOpen(true)
  }, [isStreaming])

  useEffect(() => {
    if (completedAt && !isStreaming) setIsOpen(false)
  }, [completedAt, isStreaming])

  const duration = useMemo(() => {
    if (!startedAt) return null
    const end = completedAt ?? Date.now()
    const secs = Math.round((end - startedAt) / 1000)
    return secs
  }, [startedAt, completedAt])

  if (!content && !isStreaming) return null

  return (
    <div className="my-1">
      <button
        onClick={() => setIsOpen((o) => !o)}
        className="flex items-center gap-1.5 text-[11px] text-muted-foreground/50 hover:text-muted-foreground/70 transition-colors select-none"
      >
        {isOpen ? (
          <ChevronDown className="h-3 w-3" />
        ) : (
          <ChevronRight className="h-3 w-3" />
        )}
        <span className="italic">
          {isStreaming
            ? "思考中…"
            : duration !== null
              ? `思考了 ${duration} 秒`
              : "思考过程"}
        </span>
      </button>

      {isOpen && (
        <div
          className={cn(
            "mt-1 border-l-2 border-muted pl-3",
            "max-h-[200px] overflow-y-auto",
            "text-[12px] italic leading-relaxed text-muted-foreground/50",
            "whitespace-pre-wrap break-words"
          )}
        >
          {content}
          {isStreaming && (
            <span className="inline-block h-3 w-1.5 ml-0.5 -mb-0.5 animate-pulse rounded-sm bg-muted-foreground/30" />
          )}
        </div>
      )}
    </div>
  )
}
