import { useMemo } from "react"
import {
  Brain,
  Clock,
  FileSearch,
  FilePen,
  FileText,
  GitBranch,
  GitCompareArrows,
  Globe,
  History,
  ListTodo,
  Loader2,
  MessageCircleQuestion,
  Monitor,
  Plug,
  Search as SearchIcon,
  Terminal,
  Check,
  ChevronRight,
  ChevronDown,
} from "lucide-react"

import { cn } from "@/lib/utils"
import type { AgentActivity } from "@/types/chat"

const TOOL_ICONS: Record<string, React.ElementType> = {
  shell: Terminal,
  read_file: FileText,
  write_file: FilePen,
  search_files: SearchIcon,
  file_search: FileSearch,
  web_extract: Globe,
  web_search: Globe,
  patch: GitCompareArrows,
  memory_read: Brain,
  memory_write: Brain,
  memory: Brain,
  todo: ListTodo,
  session_search: History,
  clarify: MessageCircleQuestion,
  process: Monitor,
  cronjob: Clock,
  delegate_task: GitBranch,
}

function getToolIcon(name: string) {
  if (name.startsWith("mcp_")) return Plug
  return TOOL_ICONS[name] ?? Terminal
}

function summarizeArgs(name: string, args: unknown): string {
  if (!args || typeof args !== "object") return ""
  const a = args as Record<string, unknown>
  switch (name) {
    case "shell":
      return truncate(String(a.command ?? ""), 50)
    case "read_file":
    case "write_file":
    case "patch":
      return truncate(String(a.path ?? ""), 50)
    case "search_files":
    case "file_search":
      return truncate(String(a.pattern ?? a.query ?? ""), 40)
    case "web_extract":
      return truncate(String(a.url ?? ""), 50)
    case "web_search":
      return truncate(String(a.query ?? ""), 50)
    case "todo":
      return String(a.action ?? "write")
    case "session_search":
      return truncate(String(a.query ?? "list"), 40)
    case "memory_read":
    case "memory_write":
    case "memory":
      return truncate(String(a.key ?? a.action ?? ""), 30)
    case "process":
      return String(a.action ?? "list")
    case "cronjob":
      return String(a.action ?? "list")
    case "delegate_task":
      return truncate(String(a.goal ?? ""), 40)
    default:
      if (name.startsWith("mcp_")) return truncate(name, 30)
      return ""
  }
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max) + "…" : s
}

interface ToolCallChipProps {
  activity: AgentActivity
  hasResult: boolean
  isExpanded: boolean
  onToggle: () => void
}

export function ToolCallChip({
  activity,
  hasResult,
  isExpanded,
  onToggle,
}: ToolCallChipProps) {
  const Icon = getToolIcon(activity.toolName ?? "")
  const summary = useMemo(
    () => summarizeArgs(activity.toolName ?? "", activity.toolArgs),
    [activity.toolName, activity.toolArgs]
  )
  const isComplete = activity.completedAt != null
  const elapsed = useMemo(() => {
    if (!activity.startedAt || !activity.completedAt) return null
    return Math.round(((activity.completedAt - activity.startedAt) / 1000) * 10) / 10
  }, [activity.startedAt, activity.completedAt])

  return (
    <button
      onClick={hasResult ? onToggle : undefined}
      className={cn(
        "flex items-center gap-1.5 h-5 text-left",
        "text-[11px] text-muted-foreground/50 transition-colors",
        hasResult && "cursor-pointer hover:text-muted-foreground/70",
        !hasResult && "cursor-default"
      )}
    >
      {hasResult ? (
        isExpanded ? (
          <ChevronDown className="h-2.5 w-2.5 shrink-0 text-muted-foreground/30" />
        ) : (
          <ChevronRight className="h-2.5 w-2.5 shrink-0 text-muted-foreground/30" />
        )
      ) : (
        <span className="w-2.5 shrink-0" />
      )}
      <Icon className="h-3 w-3 shrink-0" />
      <span className="font-medium shrink-0">{activity.toolName}</span>
      {summary && (
        <span className="truncate text-muted-foreground/35">{summary}</span>
      )}
      <span className="ml-auto flex items-center gap-1 shrink-0">
        {elapsed !== null && (
          <span className="tabular-nums text-[10px] text-muted-foreground/25">
            {elapsed}s
          </span>
        )}
        {isComplete ? (
          <Check className="h-2 w-2 text-emerald-500/50" />
        ) : (
          <Loader2 className="h-2 w-2 animate-spin text-muted-foreground/30" />
        )}
      </span>
    </button>
  )
}
