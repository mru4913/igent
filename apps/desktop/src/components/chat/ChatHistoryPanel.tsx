import React, { useState } from "react"
import { useChatStore } from "@/stores/chatStore"
import { MessageSquare, Search } from "lucide-react"

import { cn } from "@/lib/utils"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"

type FilterTab = "all" | "images" | "videos" | "files" | "audio"

const mediaTabs: { key: FilterTab; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "images", label: "图片" },
  { key: "videos", label: "视频" },
  { key: "files", label: "文件" },
  { key: "audio", label: "音频" },
]

function formatTime(ts: number) {
  const d = new Date(ts)
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
}

function formatDate(ts: number) {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

function getSessionPreview(session: {
  messages: { content?: string | null; type?: string }[]
}) {
  const real = session.messages.filter((m) => m.type !== "divider")
  if (real.length === 0) return "暂无消息"
  const last = real[real.length - 1]
  const text = last.content ?? ""
  return text.length > 40 ? text.slice(0, 40) + "..." : text
}

export function ChatHistoryPanel() {
  const { sessions, currentSessionId, selectSession } = useChatStore()

  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    currentSessionId
  )
  const [activeTab, setActiveTab] = useState<FilterTab>("all")
  const [search, setSearch] = useState("")

  const sortedSessions = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)

  const filteredSessions = sortedSessions.filter((s) => {
    if (!search) return true
    const inTitle = s.title.toLowerCase().includes(search.toLowerCase())
    const inMessages = s.messages.some(
      (m) =>
        m.type !== "divider" &&
        (m.content ?? "").toLowerCase().includes(search.toLowerCase())
    )
    return inTitle || inMessages
  })

  const selectedSession =
    sessions.find((s) => s.id === selectedSessionId) ?? null

  const selectedMessages =
    selectedSession?.messages.filter(
      (m) => m.type !== "divider" && m.role !== "system"
    ) ?? []

  const filteredMessages = selectedMessages.filter((m) => {
    if (
      search &&
      !(m.content ?? "").toLowerCase().includes(search.toLowerCase())
    ) {
      return false
    }
    return true
  })

  const handleSelectSession = (id: string) => {
    setSelectedSessionId(id)
  }

  const handleOpenSession = async (id: string) => {
    await selectSession(id)
  }

  return (
    <div className="flex h-full">
      {/* 左栏：Session 列表 */}
      <div className="flex w-48 shrink-0 flex-col border-r">
        <div className="px-3 pb-2 pt-2">
          <p className="text-xs font-medium text-muted-foreground">
            对话 ({sessions.length})
          </p>
        </div>
        <ScrollArea className="flex-1">
          <div className="flex flex-col gap-0.5 px-1.5 pb-2">
            {filteredSessions.map((session) => (
              <button
                key={session.id}
                onClick={() => handleSelectSession(session.id)}
                onDoubleClick={() => handleOpenSession(session.id)}
                className={cn(
                  "flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-2 text-left transition-colors",
                  selectedSessionId === session.id
                    ? "bg-accent text-accent-foreground"
                    : "hover:bg-muted/50"
                )}
              >
                <div className="flex items-center gap-1.5">
                  <MessageSquare className="h-3 w-3 shrink-0 text-muted-foreground" />
                  <span className="truncate text-xs font-medium">
                    {session.title}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-xs text-muted-foreground/70">
                    {getSessionPreview(session)}
                  </p>
                  <span className="shrink-0 text-xs text-muted-foreground/50">
                    {formatTime(session.updatedAt)}
                  </span>
                </div>
              </button>
            ))}
            {filteredSessions.length === 0 && (
              <p className="px-2 py-6 text-center text-xs text-muted-foreground/50">
                无匹配对话
              </p>
            )}
          </div>
        </ScrollArea>
      </div>

      {/* 右栏：搜索 + 分类 + 消息列表 */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* 搜索栏 */}
        <div className="relative px-4 pb-2 pt-1">
          <Search className="absolute left-7 top-[11px] h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="搜索消息..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 rounded-lg bg-muted/50 pl-9 text-xs"
          />
        </div>

        {/* 分类 Tabs */}
        <div className="flex gap-0 border-b px-4">
          {mediaTabs.map((tab) => {
            const disabled = tab.key !== "all"
            return (
              <button
                key={tab.key}
                onClick={() => !disabled && setActiveTab(tab.key)}
                disabled={disabled}
                className={cn(
                  "border-b-2 px-3 py-1.5 text-xs font-medium transition-colors",
                  activeTab === tab.key
                    ? "border-primary text-primary"
                    : disabled
                      ? "cursor-not-allowed border-transparent text-muted-foreground/40"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                )}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        {/* 消息列表 */}
        <ScrollArea className="flex-1">
          <div className="flex flex-col">
            {!selectedSession ? (
              <div className="flex flex-col items-center justify-center gap-2 py-16 text-muted-foreground">
                <MessageSquare className="h-8 w-8 opacity-20" />
                <p className="text-xs">选择左侧对话查看消息</p>
              </div>
            ) : filteredMessages.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-16 text-muted-foreground">
                <Search className="h-8 w-8 opacity-20" />
                <p className="text-xs">
                  {search ? "未找到匹配内容" : "暂无消息记录"}
                </p>
              </div>
            ) : (
              filteredMessages.map((msg) => (
                <div
                  key={msg.id}
                  className="flex items-start gap-3 border-b border-border/30 px-4 py-2.5 transition-colors hover:bg-muted/30"
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium">
                    {msg.role === "user" ? "你" : "AI"}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium">
                        {msg.role === "user" ? "你" : "Igent"}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground/50">
                        {formatDate(msg.timestamp)}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                      {msg.content ?? ""}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        </ScrollArea>
      </div>
    </div>
  )
}
