import { useMemo, useState } from "react"
import { Check, Copy } from "lucide-react"
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter"
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"

interface CodeBlockProps {
  language: string
  value: string
  className?: string
}

export function CodeBlock({ language, value, className }: CodeBlockProps) {
  const [copied, setCopied] = useState(false)

  const lineCount = useMemo(() => value.split("\n").length, [value])

  const copyToClipboard = () => {
    navigator.clipboard.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div
      className={cn(
        "group/code relative my-3 w-full overflow-hidden rounded-lg",
        "bg-[#282c34] dark:bg-[#1e1e1e]",
        className
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-1.5">
        <span className="text-[11px] font-medium lowercase tracking-wide text-white/40">
          {language || "text"}
        </span>
        <div className="flex items-center gap-2">
          <span className="text-[10px] tabular-nums text-white/25">
            {lineCount} {lineCount === 1 ? "line" : "lines"}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-white/40 opacity-0 transition-opacity group-hover/code:opacity-100 hover:bg-white/10 hover:text-white/70"
            onClick={copyToClipboard}
          >
            {copied ? (
              <Check className="h-3 w-3" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span className="sr-only">复制代码</span>
          </Button>
        </div>
      </div>

      {/* Code */}
      <SyntaxHighlighter
        language={language}
        style={oneDark}
        showLineNumbers={lineCount > 3}
        lineNumberStyle={{
          minWidth: "2.5em",
          paddingRight: "1em",
          color: "rgba(255,255,255,0.15)",
          fontSize: "0.75rem",
          userSelect: "none",
        }}
        customStyle={{
          margin: 0,
          padding: "0.75rem 1rem",
          background: "transparent",
          fontSize: "0.8125rem",
          lineHeight: "1.6",
        }}
        wrapLines
        wrapLongLines
        PreTag="div"
      >
        {value}
      </SyntaxHighlighter>
    </div>
  )
}
