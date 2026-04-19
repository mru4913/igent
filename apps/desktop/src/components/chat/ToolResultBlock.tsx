import { useMemo, useState } from "react"

interface ToolResultBlockProps {
  result: string
  isVisible: boolean
}

const TRUNCATE_CHARS = 500

export function ToolResultBlock({ result, isVisible }: ToolResultBlockProps) {
  const [showFull, setShowFull] = useState(false)

  const isTruncated = result.length > TRUNCATE_CHARS
  const displayText = useMemo(
    () => (isTruncated && !showFull ? result.slice(0, TRUNCATE_CHARS) : result),
    [result, isTruncated, showFull]
  )

  if (!isVisible || !result) return null

  return (
    <div className="ml-[18px] border-l border-muted/40 pl-2.5 max-h-[200px] overflow-y-auto">
      <pre className="whitespace-pre-wrap break-words py-0.5 font-mono text-[10px] leading-relaxed text-muted-foreground/40">
        {displayText}
        {isTruncated && !showFull && (
          <button
            onClick={() => setShowFull(true)}
            className="ml-1 text-[10px] text-muted-foreground/35 hover:text-muted-foreground/55 underline underline-offset-2"
          >
            … 展开全部
          </button>
        )}
      </pre>
    </div>
  )
}
