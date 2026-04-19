import React from "react"
import { useChatStore } from "@/stores/chatStore"

import { EmptyState } from "@/components/common/EmptyState"

import { Composer } from "./Composer"
import { MessageList } from "./MessageList"

export function ChatLayout() {
  const { currentSessionId, sessions } = useChatStore()
  const currentSession = sessions.find((s) => s.id === currentSessionId) ?? null

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-background/50">
      <div className="relative flex flex-1 flex-col overflow-hidden">
        {currentSession ? (
          <MessageList session={currentSession} />
        ) : (
          <EmptyState
            title="开始新的对话"
            description="输入消息，Igent 将为你创建新的会话。"
          />
        )}
      </div>
      <div className="pt-2">
        <Composer />
      </div>
    </div>
  )
}
