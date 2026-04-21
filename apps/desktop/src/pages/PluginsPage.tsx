import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import { useSettingsStore } from "@/stores/settingsStore"
import { invoke } from "@tauri-apps/api/core"
import {
  Loader2,
  Power,
  PowerOff,
  Puzzle,
  Search,
  Sparkles,
  TestTube,
  Trash2,
} from "lucide-react"

import { useTopBar } from "@/hooks/useTopBar"
import { ViewToggle, type ViewMode } from "@/components/common/ViewToggle"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  PluginsSidebar,
  type PluginFilter,
} from "@/components/plugins/PluginsSidebar"

interface McpServer {
  name: string
  command?: string
  url?: string
  args?: string[]
  enabled: boolean
}

export default function PluginsPage() {
  const [filter, setFilter] = useState<PluginFilter>("mcp")
  const [search, setSearch] = useState("")
  const [viewMode, setViewMode] = useState<ViewMode>("grid")
  const [servers, setServers] = useState<McpServer[]>([])
  const [testing, setTesting] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<
    Record<string, { status: string; tools: number }>
  >({})
  const [showAdd, setShowAdd] = useState(false)
  const [newName, setNewName] = useState("")
  const [newCommand, setNewCommand] = useState("")
  const [newArgs, setNewArgs] = useState("")
  const [newUrl, setNewUrl] = useState("")

  const { getValue, setValue } = useSettingsStore()

  const loadServers = useCallback(() => {
    const mcp = getValue("mcp") as Record<string, unknown> | undefined
    const serverMap = (mcp?.servers ?? {}) as Record<
      string,
      Record<string, unknown>
    >
    const list: McpServer[] = Object.entries(serverMap).map(([name, cfg]) => ({
      name,
      command: cfg.command as string | undefined,
      url: cfg.url as string | undefined,
      args: cfg.args as string[] | undefined,
      enabled: cfg.enabled !== false,
    }))
    setServers(list)
  }, [getValue])

  useEffect(() => {
    loadServers()
  }, [loadServers])

  const saveServers = (list: McpServer[]) => {
    const serverMap: Record<string, Record<string, unknown>> = {}
    for (const s of list) {
      const entry: Record<string, unknown> = { enabled: s.enabled }
      if (s.command) {
        entry.command = s.command
        if (s.args?.length) entry.args = s.args
      }
      if (s.url) entry.url = s.url
      serverMap[s.name] = entry
    }
    setValue("mcp.servers", serverMap)
    setServers(list)
  }

  const handleAdd = () => {
    if (!newName.trim()) return
    const entry: McpServer = {
      name: newName.trim(),
      enabled: true,
    }
    if (newCommand.trim()) {
      entry.command = newCommand.trim()
      if (newArgs.trim()) {
        entry.args = newArgs.split(/\s+/).filter(Boolean)
      }
    }
    if (newUrl.trim()) entry.url = newUrl.trim()

    saveServers([...servers, entry])
    setNewName("")
    setNewCommand("")
    setNewArgs("")
    setNewUrl("")
    setShowAdd(false)
  }

  const handleRemove = (name: string) => {
    saveServers(servers.filter((s) => s.name !== name))
  }

  const handleToggle = (name: string) => {
    saveServers(
      servers.map((s) => (s.name === name ? { ...s, enabled: !s.enabled } : s))
    )
  }

  const handleTest = async (name: string) => {
    setTesting(name)
    try {
      const result = await invoke<{ status: string; tools_discovered: number }>(
        "mcp_test_server",
        {
          serverName: name,
        }
      )
      setTestResults((prev) => ({
        ...prev,
        [name]: { status: result.status, tools: result.tools_discovered },
      }))
    } catch {
      setTestResults((prev) => ({
        ...prev,
        [name]: { status: "error", tools: 0 },
      }))
    }
    setTesting(null)
  }

  const filteredServers = useMemo(() => {
    if (filter === "skill") return []
    const q = search.trim().toLowerCase()
    if (!q) return servers
    return servers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.command?.toLowerCase().includes(q) ||
        s.url?.toLowerCase().includes(q)
    )
  }, [filter, search, servers])

  const skillsCount = 0

  const counts: Record<PluginFilter, number> = {
    mcp: servers.length,
    skill: skillsCount,
  }

  const showMcp = filter === "mcp"
  const showSkill = filter === "skill"

  const topBarActions = useMemo(
    () => (
      <>
        <ViewToggle mode={viewMode} onChange={setViewMode} />
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="搜索插件..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 w-64 rounded-full border-none bg-muted/50 pl-8 text-xs focus-visible:ring-1"
          />
        </div>
      </>
    ),
    [viewMode, search]
  )

  useTopBar({ title: "插件", actions: topBarActions })

  return (
    <div className="flex h-full w-full overflow-hidden bg-background">
      <PluginsSidebar
        activeFilter={filter}
        onFilterChange={setFilter}
        counts={counts}
      />

      <div className="flex flex-1 flex-col overflow-hidden">
        {showAdd && filter === "mcp" && (
          <div className="border-b bg-muted/30 p-4">
            <div className="grid max-w-lg gap-2">
              <Input
                placeholder="服务器名称 (例如: filesystem)"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="h-8 text-xs"
              />
              <Input
                placeholder="命令 (例如: npx)"
                value={newCommand}
                onChange={(e) => setNewCommand(e.target.value)}
                className="h-8 text-xs"
              />
              <Input
                placeholder="参数 (空格分隔, 例如: -y @modelcontextprotocol/server-filesystem /tmp)"
                value={newArgs}
                onChange={(e) => setNewArgs(e.target.value)}
                className="h-8 text-xs"
              />
              <Input
                placeholder="或 HTTP URL (例如: https://mcp.example.com/sse)"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                className="h-8 text-xs"
              />
              <div className="flex gap-2">
                <Button size="sm" className="h-7 text-xs" onClick={handleAdd}>
                  添加
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => setShowAdd(false)}
                >
                  取消
                </Button>
              </div>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-auto p-4">
          {showMcp && (
            <section className="mb-6">
              {filteredServers.length === 0 && !showAdd ? (
                <EmptyState
                  icon={<Puzzle className="h-12 w-12 opacity-20" />}
                  title="暂无 MCP"
                  hint='点击上方"添加 MCP"开始配置'
                />
              ) : viewMode === "grid" ? (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {filteredServers.map((s) => {
                    const result = testResults[s.name]
                    return (
                      <div
                        key={s.name}
                        className="flex flex-col gap-3 rounded-lg border bg-card p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-col gap-1">
                            <span className="truncate text-sm font-medium">
                              {s.name}
                            </span>
                            <span className="truncate text-xs text-muted-foreground">
                              {s.command
                                ? `${s.command} ${(s.args ?? []).join(" ")}`
                                : (s.url ?? "未配置")}
                            </span>
                          </div>
                          <Badge
                            variant={s.enabled ? "default" : "secondary"}
                            className="shrink-0 text-[10px]"
                          >
                            {s.enabled ? "启用" : "停用"}
                          </Badge>
                        </div>
                        <div className="flex items-center justify-between">
                          {result ? (
                            <Badge
                              variant={
                                result.status === "connected"
                                  ? "default"
                                  : "destructive"
                              }
                              className="text-[10px]"
                            >
                              {result.status === "connected"
                                ? `${result.tools} 个工具`
                                : "连接失败"}
                            </Badge>
                          ) : (
                            <span className="text-[10px] text-muted-foreground/60">
                              未测试
                            </span>
                          )}
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              onClick={() => handleTest(s.name)}
                              disabled={testing === s.name}
                            >
                              {testing === s.name ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <TestTube className="h-3.5 w-3.5" />
                              )}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              onClick={() => handleToggle(s.name)}
                            >
                              {s.enabled ? (
                                <Power className="h-3.5 w-3.5" />
                              ) : (
                                <PowerOff className="h-3.5 w-3.5 text-muted-foreground" />
                              )}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-destructive hover:text-destructive"
                              onClick={() => handleRemove(s.name)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="grid gap-2">
                  {filteredServers.map((s) => {
                    const result = testResults[s.name]
                    return (
                      <div
                        key={s.name}
                        className="flex items-center justify-between rounded-lg border bg-card p-3"
                      >
                        <div className="flex min-w-0 flex-col gap-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium">
                              {s.name}
                            </span>
                            <Badge
                              variant={s.enabled ? "default" : "secondary"}
                              className="text-[10px]"
                            >
                              {s.enabled ? "启用" : "停用"}
                            </Badge>
                            {result && (
                              <Badge
                                variant={
                                  result.status === "connected"
                                    ? "default"
                                    : "destructive"
                                }
                                className="text-[10px]"
                              >
                                {result.status === "connected"
                                  ? `${result.tools} 个工具`
                                  : "连接失败"}
                              </Badge>
                            )}
                          </div>
                          <span className="truncate text-xs text-muted-foreground">
                            {s.command
                              ? `${s.command} ${(s.args ?? []).join(" ")}`
                              : (s.url ?? "未配置")}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => handleTest(s.name)}
                            disabled={testing === s.name}
                          >
                            {testing === s.name ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <TestTube className="h-3.5 w-3.5" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            onClick={() => handleToggle(s.name)}
                          >
                            {s.enabled ? (
                              <Power className="h-3.5 w-3.5" />
                            ) : (
                              <PowerOff className="h-3.5 w-3.5 text-muted-foreground" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-destructive hover:text-destructive"
                            onClick={() => handleRemove(s.name)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          )}

          {showSkill && (
            <section>
              <EmptyState
                icon={<Sparkles className="h-12 w-12 opacity-20" />}
                title="暂无 Skill"
                hint="Skill 即将上线，敬请期待"
              />
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

function EmptyState({
  icon,
  title,
  hint,
}: {
  icon: ReactNode
  title: string
  hint: string
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-12 text-muted-foreground">
      {icon}
      <p className="text-sm">{title}</p>
      <p className="text-xs text-muted-foreground/70">{hint}</p>
    </div>
  )
}
