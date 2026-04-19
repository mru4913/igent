import { useMemo } from "react"
import { ShieldAlert, Check, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import type { AgentActivity, ApprovalStatus } from "@/types/chat"
import { useChatStore } from "@/stores/chatStore"

interface ApprovalCardProps {
  activity: AgentActivity
}

function summarizeToolCall(activity: AgentActivity): string {
  const args = activity.toolArgs as Record<string, unknown> | undefined
  if (!args) return ""
  switch (activity.toolName) {
    case "shell":
      return String(args.command ?? "")
    case "write_file":
    case "patch":
      return String(args.path ?? "")
    default: {
      const first = Object.values(args)[0]
      return first != null ? String(first).slice(0, 80) : ""
    }
  }
}

export function ApprovalCard({ activity }: ApprovalCardProps) {
  const respondToApproval = useChatStore((s) => s.respondToApproval)
  const summary = useMemo(() => summarizeToolCall(activity), [activity])
  const status = activity.status as ApprovalStatus | undefined

  return (
    <div
      className={cn(
        "my-1.5 border-l-2 pl-3 py-2",
        status === "approved"
          ? "border-emerald-500/50"
          : status === "denied"
            ? "border-red-500/50"
            : "border-amber-500/70"
      )}
    >
      <div className="flex items-start gap-2 text-[12px]">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500/70" />
        <div className="min-w-0 flex-1">
          <div className="font-medium text-muted-foreground">
            <span className="text-foreground/80">{activity.toolName}</span>
            {" "}请求执行
          </div>
          {summary && (
            <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground/50">
              {summary}
            </div>
          )}

          {status === "pending" ? (
            <div className="mt-2 flex items-center gap-2">
              <Button
                size="sm"
                className="h-6 px-3 text-[11px]"
                onClick={() => respondToApproval(activity.id, true)}
              >
                允许
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-3 text-[11px] text-muted-foreground"
                onClick={() => respondToApproval(activity.id, false)}
              >
                拒绝
              </Button>
            </div>
          ) : (
            <div
              className={cn(
                "mt-1.5 flex items-center gap-1 text-[11px]",
                status === "approved"
                  ? "text-emerald-600/70"
                  : "text-red-500/70"
              )}
            >
              {status === "approved" ? (
                <>
                  <Check className="h-3 w-3" /> 已允许
                </>
              ) : (
                <>
                  <X className="h-3 w-3" /> 已拒绝
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
