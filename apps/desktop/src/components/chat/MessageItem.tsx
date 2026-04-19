import React, { useMemo, useState, useCallback } from "react"
import { Bot, Check, Copy, RefreshCw, User } from "lucide-react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

import { Message, AgentActivity } from "@/types/chat"
import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"

import { CodeBlock } from "./CodeBlock"
import { ThinkingBlock } from "./ThinkingBubble"
import { ToolCallChip } from "./ToolCallChip"
import { ToolResultBlock } from "./ToolResultBlock"
import { ApprovalCard } from "./ApprovalCard"
import { ClarifyCard } from "./ClarifyCard"

interface MessageItemProps {
  message: Message
}

function ActivityRenderer({
  activities,
  isStreaming,
}: {
  activities: AgentActivity[]
  isStreaming: boolean
}) {
  const [expandedTools, setExpandedTools] = useState<Set<string>>(new Set())

  const toggleTool = useCallback((id: string) => {
    setExpandedTools((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  if (activities.length === 0) return null

  return (
    <div className="flex flex-col gap-0 py-0.5">
      {activities.map((activity, idx) => {
        switch (activity.type) {
          case "thinking":
            return (
              <ThinkingBlock
                key={`thinking-${idx}`}
                content={activity.content ?? ""}
                isStreaming={isStreaming && !activity.completedAt}
                startedAt={activity.startedAt}
                completedAt={activity.completedAt}
              />
            )
          case "tool_call": {
            const resultActivity = activities.find(
              (a) => a.type === "tool_result" && a.id === activity.id
            )
            const hasResult = resultActivity != null
            const isExpanded = expandedTools.has(activity.id)
            return (
              <div key={`tool-${activity.id}`}>
                <ToolCallChip
                  activity={activity}
                  hasResult={hasResult}
                  isExpanded={isExpanded}
                  onToggle={() => toggleTool(activity.id)}
                />
                {hasResult && isExpanded && (
                  <ToolResultBlock
                    result={resultActivity.result ?? ""}
                    isVisible
                  />
                )}
              </div>
            )
          }
          case "tool_result":
            return null
          case "approval":
            return <ApprovalCard key={`approval-${activity.id}`} activity={activity} />
          case "clarify":
            return <ClarifyCard key={`clarify-${activity.id}`} activity={activity} />
          default:
            return null
        }
      })}
    </div>
  )
}

export function MessageItem({ message }: MessageItemProps) {
  const isUser = message.role === "user"
  const isSystem = message.role === "system"
  const [copied, setCopied] = React.useState(false)

  const rawContent = message.content ?? ""
  const activities = message.activities ?? []
  const hasActivities = activities.length > 0

  const { thinking, content } = useMemo(() => {
    if (isUser) return { thinking: null, content: rawContent }

    if (hasActivities) return { thinking: null, content: rawContent }

    const thinkMatch = /<think>([\s\S]*?)<\/think>/.exec(rawContent)
    if (thinkMatch) {
      return {
        thinking: thinkMatch[1],
        content: rawContent.replace(thinkMatch[0], "").trim(),
      }
    }

    const unclosedThinkMatch = /^<think>([\s\S]*)/.exec(rawContent)
    if (unclosedThinkMatch) {
      return { thinking: unclosedThinkMatch[1], content: "" }
    }

    return { thinking: null, content: rawContent }
  }, [rawContent, isUser, hasActivities])

  if (isSystem) return null

  const handleCopy = () => {
    navigator.clipboard.writeText(rawContent)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div
      className={cn(
        "group flex w-full gap-3 py-1.5",
        isUser ? "flex-row-reverse" : "flex-row"
      )}
    >
      <Avatar className="mt-0.5 h-7 w-7 shrink-0 border">
        <AvatarFallback
          className={cn(
            "text-xs",
            isUser ? "bg-primary text-primary-foreground dark:bg-accent dark:text-accent-foreground" : "bg-muted"
          )}
        >
          {isUser ? (
            <User className="h-3.5 w-3.5" />
          ) : (
            <Bot className="h-3.5 w-3.5" />
          )}
        </AvatarFallback>
      </Avatar>

      <div
        className={cn(
          "flex min-w-0 max-w-[85%] flex-col gap-0.5",
          isUser ? "items-end" : "items-start"
        )}
      >
        <div className="mb-0.5 flex items-center gap-2 px-1">
          <span className="text-[11px] font-medium text-foreground">
            {isUser ? "你" : message.model || "Igent"}
          </span>
          <span className="text-[11px] text-muted-foreground/60">
            {new Date(message.timestamp).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        </div>

        {/* Fallback: inline <think> tags for historical messages without activities */}
        {!isUser && thinking && !hasActivities && (
          <ThinkingBlock content={thinking} />
        )}

        {/* Message Bubble (with embedded activities for assistant) */}
        {(content ||
          hasActivities ||
          (!thinking && message.status === "streaming")) && (
          <div
            className={cn(
              "relative rounded-2xl px-3.5 py-2 text-[13px] shadow-sm",
              isUser
                ? "rounded-tr-sm bg-primary/90 text-primary-foreground dark:bg-accent dark:text-accent-foreground"
                : "rounded-tl-sm border bg-card text-card-foreground"
            )}
          >
            {isUser ? (
              <div className="whitespace-pre-wrap break-words leading-normal">
                {content}
              </div>
            ) : (
              <>
                {/* Activities section */}
                {hasActivities && (
                  <ActivityRenderer
                    activities={activities}
                    isStreaming={message.status === "streaming"}
                  />
                )}

                {/* Separator between activities and content */}
                {hasActivities && content && (
                  <div className="my-1.5 border-b border-border/20" />
                )}

                {/* Main markdown content */}
                {content && (
                  <div className="prose prose-sm max-w-none break-words dark:prose-invert prose-p:my-1.5 prose-p:leading-normal prose-headings:mb-2 prose-headings:mt-3 prose-ul:my-1.5 prose-ol:my-1.5 prose-li:my-0.5 prose-pre:my-2 prose-blockquote:my-2 prose-hr:my-3">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        code({ className, children, ...props }: React.ComponentPropsWithoutRef<"code">) {
                          const match = /language-(\w+)/.exec(className || "")
                          const isInline =
                            !match && !String(children).includes("\n")

                          if (isInline) {
                            return (
                              <code
                                className={cn(
                                  "rounded bg-muted/70 px-1.5 py-0.5 font-mono text-[0.8em]",
                                  className
                                )}
                                {...props}
                              >
                                {children}
                              </code>
                            )
                          }

                          return (
                            <CodeBlock
                              language={match?.[1] || "text"}
                              value={String(children).replace(/\n$/, "")}
                              className="my-3"
                            />
                          )
                        },
                      }}
                    >
                      {content}
                    </ReactMarkdown>
                  </div>
                )}

                {/* Streaming cursor (only when there's no content yet or streaming) */}
                {message.status === "streaming" && (
                  <span className="ml-1 inline-block h-4 w-2 animate-pulse bg-current align-middle" />
                )}
              </>
            )}
          </div>
        )}

        {/* Message Actions */}
        {!isUser && message.status !== "streaming" && content && (
          <div className="mt-1 flex items-center gap-1 px-1 opacity-0 transition-opacity duration-200 ease-in-out group-hover:opacity-100">
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6 rounded-full transition-all duration-200 ease-in-out"
              onClick={handleCopy}
            >
              {copied ? (
                <Check className="h-3 w-3" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6 rounded-full transition-all duration-200 ease-in-out"
            >
              <RefreshCw className="h-3 w-3" />
            </Button>
          </div>
        )}

        {message.status === "error" && (
          <div className="mt-1 flex items-center gap-1.5 text-xs text-destructive">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-destructive" />
            {message.content || "发送失败，请重试"}
          </div>
        )}
      </div>
    </div>
  )
}
