import React from "react"

import { Session } from "@/types/chat"
import { EmptyState } from "@/components/common/EmptyState"
import { ScrollArea } from "@/components/ui/scroll-area"

import { MessageItem } from "./MessageItem"

interface MessageListProps {
  session: Session
}

function TopicDivider() {
  return (
    <div className="flex items-center gap-3 py-2">
      <div className="h-px flex-1 bg-border/50" />
      <span className="text-xs text-muted-foreground/40">新话题</span>
      <div className="h-px flex-1 bg-border/50" />
    </div>
  )
}

export function MessageList({ session }: MessageListProps) {
  const scrollRef = React.useRef<HTMLDivElement>(null)

  const lastMsg = session.messages[session.messages.length - 1]
  React.useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollIntoView({ behavior: "smooth" })
    }
  }, [
    session.messages.length,
    lastMsg?.status,
    lastMsg?.content?.length,
    lastMsg?.activities?.length,
  ])

  return (
    <ScrollArea className="h-full w-full">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-1 px-4 py-3">
        {session.messages.length === 0 ? (
          <div className="flex min-h-[50vh] items-center justify-center">
            <EmptyState title="暂无消息" description="开始对话以查看内容。" />
          </div>
        ) : (
          session.messages.map((message) =>
            message.type === "divider" ? (
              <TopicDivider key={message.id} />
            ) : (
              <MessageItem key={message.id} message={message} />
            )
          )
        )}
        <div ref={scrollRef} className="h-px w-full" />
      </div>
    </ScrollArea>
  )
}
