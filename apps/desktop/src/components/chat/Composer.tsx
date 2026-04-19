import React, { useEffect, useRef } from "react"
import { open } from "@tauri-apps/plugin-dialog"
import { useChatStore } from "@/stores/chatStore"
import {
  ArrowUp,
  ChevronDown,
  Eraser,
  MessageSquareDiff,
  Paperclip,
  Square,
} from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"

function dirDisplayName(fullPath: string): string {
  if (!fullPath) return "Home"
  const parts = fullPath.replace(/[/\\]+$/, "").split(/[/\\]/)
  const last = parts[parts.length - 1]
  if (last === "~" || !last) return "Home"
  return last
}

interface ToolbarButtonProps {
  icon: React.ElementType
  label: string
  onClick?: () => void
}

function ToolbarButton({ icon: Icon, label, onClick }: ToolbarButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClick}
          className="h-7 w-7 rounded-lg text-muted-foreground/50 transition-colors hover:bg-accent hover:text-accent-foreground"
        >
          <Icon className="h-3.5 w-3.5" strokeWidth={2} />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" className="text-xs">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

export function Composer() {
  const {
    sendMessage,
    stopChat,
    isLoading,
    input,
    setInput,
    newTopic,
    workingDirectory,
    setWorkingDirectory,
  } = useChatStore()
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto"
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 200)}px`
    }
  }, [input])

  const handleSubmit = async () => {
    if (!input.trim() || isLoading) return
    const userMessageContent = input
    setInput("")
    if (textareaRef.current) textareaRef.current.style.height = "auto"
    await sendMessage(userMessageContent)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }

  const handleClear = () => {
    setInput("")
    textareaRef.current?.focus()
  }

  const handlePickDirectory = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "选择工作目录",
      defaultPath: workingDirectory || undefined,
    })
    if (typeof selected === "string") {
      setWorkingDirectory(selected)
    }
  }

  const displayName = dirDisplayName(workingDirectory)

  return (
    <div className="mx-auto mb-2 w-full max-w-3xl px-4">
      {/* CWD selector row — above input box, Cursor-style */}
      <div className="mb-1.5 flex items-center px-1">
        <TooltipProvider delayDuration={300}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={handlePickDirectory}
                className="flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-medium text-muted-foreground/70 transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                <span className="max-w-[200px] truncate">{displayName}</span>
                <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="text-xs">
              {workingDirectory || "点击选择工作目录"}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>

      <div className="relative flex flex-col rounded-2xl border border-border/50 dark:border-border/60 bg-background/80 dark:bg-muted/30 shadow-sm backdrop-blur-xl transition-[border-color,box-shadow] duration-200 focus-within:border-primary/20 focus-within:bg-background/90 dark:focus-within:bg-muted/40 focus-within:shadow-md">
        <Textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="输入消息..."
          className="max-h-[300px] min-h-[40px] w-full resize-none rounded-t-2xl border-0 bg-transparent px-4 py-3 text-sm shadow-none outline-none placeholder:text-muted-foreground/50 focus-visible:ring-0 focus-visible:ring-offset-0"
          rows={1}
          disabled={isLoading}
        />

        <div className="flex items-center justify-end px-2 pb-1.5">
          <TooltipProvider delayDuration={300}>
            <div className="flex items-center gap-0.5">
              <ToolbarButton
                icon={MessageSquareDiff}
                label="新话题"
                onClick={newTopic}
              />
              <ToolbarButton
                icon={Eraser}
                label="清空"
                onClick={handleClear}
              />
              <ToolbarButton icon={Paperclip} label="附件" />

              <div className="ml-1">
                {isLoading ? (
                  <Button
                    size="icon"
                    onClick={stopChat}
                    className="h-7 w-7 shrink-0 rounded-lg bg-muted text-muted-foreground shadow-sm transition-all duration-200 ease-in-out hover:scale-105 hover:bg-muted/80 active:scale-95"
                  >
                    <Square className="h-3 w-3" />
                    <span className="sr-only">停止</span>
                  </Button>
                ) : (
                  <Button
                    size="icon"
                    onClick={handleSubmit}
                    disabled={!input.trim()}
                    className={cn(
                      "h-7 w-7 shrink-0 rounded-lg transition-all duration-200 ease-in-out",
                      input.trim()
                        ? "bg-primary text-primary-foreground shadow-sm hover:scale-105 hover:bg-primary/90 active:scale-95"
                        : "cursor-not-allowed bg-muted text-muted-foreground/40"
                    )}
                  >
                    <ArrowUp className="h-4 w-4" strokeWidth={2.5} />
                    <span className="sr-only">发送</span>
                  </Button>
                )}
              </div>
            </div>
          </TooltipProvider>
        </div>
      </div>
      <div className="mt-1.5 text-center text-[10px] tracking-wide text-muted-foreground/25">
        AI 可能会犯错。请核对重要信息。
      </div>
    </div>
  )
}
