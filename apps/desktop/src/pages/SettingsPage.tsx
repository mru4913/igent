import { useMemo, useRef, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { useChatStore } from "@/stores/chatStore"
import {
  useSettingsStore,
  type SchemaGroup,
  type SchemaItem,
} from "@/stores/settingsStore"
import {
  AlertTriangle,
  Bot,
  BrainCircuit,
  FileJson,
  Loader2,
  Search,
  Settings2,
  Trash2,
} from "lucide-react"

import { cn } from "@/lib/utils"
import { SettingsItem } from "@/components/settings/SettingsItem"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { toast } from "@/stores/toastStore"

const GROUP_ICONS: Record<string, React.ElementType> = {
  general: Settings2,
  llm: BrainCircuit,
  agent: Bot,
}

interface ResetPreview {
  fileCount: number
  totalSizeMb: string
  files: string[]
}

export default function SettingsPage() {
  const { schema, openSettingsFile } = useSettingsStore()
  const [search, setSearch] = useState("")
  const [activeGroup, setActiveGroup] = useState<string | null>(null)
  const contentRef = useRef<HTMLDivElement>(null)

  const groups = useMemo(
    () =>
      schema?.groups
        .slice()
        .sort((a, b) => a.order - b.order) ?? [],
    [schema]
  )

  const itemsByGroup = useMemo(() => {
    if (!schema) return new Map<string, SchemaItem[]>()
    const q = search.toLowerCase()
    const filtered = q
      ? schema.items.filter(
          (item) =>
            item.title.toLowerCase().includes(q) ||
            item.description.toLowerCase().includes(q) ||
            item.key.toLowerCase().includes(q)
        )
      : schema.items

    const map = new Map<string, SchemaItem[]>()
    for (const group of groups) {
      const items = filtered
        .filter((i) => i.group === group.id)
        .sort((a, b) => a.order - b.order)
      if (items.length > 0) {
        map.set(group.id, items)
      }
    }
    return map
  }, [schema, groups, search])

  const scrollToGroup = (groupId: string) => {
    setActiveGroup(groupId)
    const el = document.getElementById(`settings-group-${groupId}`)
    el?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  const scrollToDanger = () => {
    setActiveGroup("danger")
    const el = document.getElementById("settings-group-danger")
    el?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  if (!schema) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        加载设置中...
      </div>
    )
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-background">
      {/* Sidebar */}
      <div className="flex h-full w-44 shrink-0 flex-col border-r bg-background">
        <div className="p-4 pb-3">
          <h2 className="px-1 text-sm font-semibold text-foreground">设置</h2>
        </div>
        <ScrollArea className="w-full flex-1">
          <div className="flex flex-col gap-0.5 px-2 pb-2">
            {groups.map((group) => {
              const hasItems = itemsByGroup.has(group.id)
              if (!hasItems && search) return null
              const Icon = GROUP_ICONS[group.id] ?? Settings2
              return (
                <button
                  key={group.id}
                  onClick={() => scrollToGroup(group.id)}
                  className={cn(
                    "flex items-center gap-2.5 w-full rounded-lg px-3 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    activeGroup === group.id
                      ? "bg-accent font-medium text-accent-foreground"
                      : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {group.title}
                </button>
              )
            })}

            {/* Danger Zone sidebar item */}
            {!search && (
              <>
                <div className="my-2 border-t border-border/40" />
                <button
                  onClick={scrollToDanger}
                  className={cn(
                    "flex items-center gap-2.5 w-full rounded-lg px-3 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    activeGroup === "danger"
                      ? "bg-accent font-medium text-accent-foreground"
                      : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                  )}
                >
                  <Trash2 className="h-4 w-4 shrink-0" />
                  危险操作
                </button>
              </>
            )}
          </div>
        </ScrollArea>
      </div>

      {/* Content */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="z-10 flex h-10 shrink-0 items-center justify-between gap-4 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/60">
          <div className="relative max-w-sm flex-1">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="搜索设置..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 border-none bg-muted/50 pl-8 text-xs focus-visible:ring-1"
            />
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={openSettingsFile}
            title="打开 settings.json"
            className="h-8 w-8 shrink-0"
          >
            <FileJson className="h-4 w-4" />
          </Button>
        </header>

        <ScrollArea className="flex-1">
          <div ref={contentRef} className="mx-auto max-w-2xl px-6 py-6">
            {groups.map((group) => {
              const items = itemsByGroup.get(group.id)
              if (!items || items.length === 0) return null
              return (
                <GroupSection key={group.id} group={group} items={items} />
              )
            })}
            {itemsByGroup.size === 0 && search && (
              <div className="py-16 text-center text-sm text-muted-foreground">
                没有找到匹配的设置项
              </div>
            )}

            {/* Danger Zone */}
            {!search && <DangerZoneSection />}
          </div>
        </ScrollArea>
      </div>
    </div>
  )
}

function GroupSection({
  group,
  items,
}: {
  group: SchemaGroup
  items: SchemaItem[]
}) {
  return (
    <section id={`settings-group-${group.id}`} className="mb-8">
      <div className="mb-3">
        <h2 className="text-base font-semibold">{group.title}</h2>
        {group.description && (
          <p className="mt-0.5 text-xs text-muted-foreground">{group.description}</p>
        )}
      </div>
      <div className="divide-y divide-border/40 rounded-lg border bg-card">
        {items.map((item) => (
          <SettingsItem key={item.key} item={item} />
        ))}
      </div>
    </section>
  )
}

function DangerZoneSection() {
  const [preview, setPreview] = useState<ResetPreview | null>(null)
  const [phase, setPhase] = useState<"idle" | "previewing" | "confirming" | "executing">("idle")

  const handlePreview = async () => {
    setPhase("previewing")
    try {
      const result = await invoke<ResetPreview>("settings_reset_preview")
      setPreview(result)
      setPhase("confirming")
    } catch (err) {
      toast({
        title: "获取预览失败",
        description: String(err),
        variant: "destructive",
      })
      setPhase("idle")
    }
  }

  const handleExecute = async () => {
    setPhase("executing")
    try {
      const result = await invoke<{ deleted: number; errors: string[] }>(
        "settings_reset_execute"
      )

      // Clear in-memory chat state so stale sessions don't linger
      const chatStore = useChatStore.getState()
      chatStore.dispose()
      useChatStore.setState({
        sessions: [],
        currentSessionId: null,
        isLoading: false,
        streamingMessageId: null,
      })
      chatStore.initialize()

      if (result.errors.length > 0) {
        toast({
          title: "部分重置完成",
          description: `删除了 ${result.deleted} 项，但有 ${result.errors.length} 个错误`,
          variant: "destructive",
        })
      } else {
        toast({
          title: "重置完成",
          description: "所有记忆数据已清除，默认文件已重新创建。",
        })
      }
    } catch (err) {
      toast({
        title: "重置失败",
        description: String(err),
        variant: "destructive",
      })
    } finally {
      setPhase("idle")
      setPreview(null)
    }
  }

  const handleCancel = () => {
    setPhase("idle")
    setPreview(null)
  }

  return (
    <section id="settings-group-danger" className="mb-8 mt-4">
      <div className="mb-3">
        <h2 className="text-base font-semibold text-destructive">危险操作</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          不可逆操作，请谨慎使用
        </p>
      </div>
      <div className="rounded-lg border border-destructive/30 bg-card">
        <div className="flex items-center justify-between gap-6 px-4 py-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Trash2 className="h-4 w-4 shrink-0 text-destructive/70" />
              <span className="text-[13px] font-medium">重置记忆数据</span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground/70">
              删除数据库、对话历史（JSONL）、记忆文件等所有数据。
              设置文件和日志将保留。重置后会自动恢复默认目录结构。
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0 border-destructive/40 text-destructive hover:bg-destructive hover:text-destructive-foreground"
            onClick={handlePreview}
            disabled={phase !== "idle"}
          >
            {phase === "previewing" ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : null}
            重置...
          </Button>
        </div>
      </div>

      {/* Phase 2: Confirmation AlertDialog */}
      <AlertDialog open={phase === "confirming" || phase === "executing"} onOpenChange={(open) => {
        if (!open) handleCancel()
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              确认重置所有记忆数据？
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>此操作将永久删除以下数据，且无法恢复：</p>

                {preview && (
                  <div className="rounded-md border bg-muted/50 px-3 py-2.5">
                    <div className="flex items-center gap-4 text-sm">
                      <span>
                        <strong>{preview.fileCount}</strong> 个文件
                      </span>
                      <span className="text-muted-foreground">
                        共 <strong>{preview.totalSizeMb}</strong> MB
                      </span>
                    </div>
                    {preview.fileCount > 0 && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                          查看文件列表
                        </summary>
                        <div className="mt-1.5 max-h-32 overflow-y-auto rounded bg-background p-2">
                          {preview.files.map((f) => (
                            <div
                              key={f}
                              className="truncate font-mono text-[10px] leading-relaxed text-muted-foreground"
                            >
                              {f}
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>
                )}

                <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                  <p className="text-xs leading-relaxed text-destructive">
                    包括：数据库（igent.db）、所有对话历史记录、记忆文件（SOUL/USER/MEMORY/AGENTS 等）。
                    设置文件和日志不受影响。
                  </p>
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={phase === "executing"}>
              取消
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleExecute}
              disabled={phase === "executing"}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {phase === "executing" ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : null}
              确认重置
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
