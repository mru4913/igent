import { useEffect } from "react"
import { open as openDialog } from "@tauri-apps/plugin-dialog"
import { Plus, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { useAvatarStore } from "@/stores/avatarStore"
import { cn } from "@/lib/utils"

export function ModelPanel() {
  const models = useAvatarStore((s) => s.models)
  const activeModelId = useAvatarStore((s) => s.activeModelId)
  const modelUrl = useAvatarStore((s) => s.modelUrl)
  const setModel = useAvatarStore((s) => s.setModel)
  const refresh = useAvatarStore((s) => s.refreshModels)
  const importModels = useAvatarStore((s) => s.importModels)
  const deleteModel = useAvatarStore((s) => s.deleteModel)

  useEffect(() => {
    void refresh()
  }, [refresh])

  const onImport = async () => {
    const selected = await openDialog({
      multiple: true,
      filters: [{ name: "VRM", extensions: ["vrm"] }],
    })
    if (!selected) return
    const paths = Array.isArray(selected) ? selected : [selected]
    await importModels(paths)
  }

  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <div className="flex items-center justify-between">
        <div className="text-sm font-medium">模型库</div>
        <Button size="sm" onClick={onImport} className="gap-1">
          <Plus className="h-3.5 w-3.5" /> 导入
        </Button>
      </div>
      <div className="flex-1 space-y-1 overflow-auto">
        {models.length === 0 && (
          <div className="text-xs text-muted-foreground">
            尚未导入模型。默认使用内置模型 {modelUrl.split("/").pop()}
          </div>
        )}
        {models.map((m) => {
          const isActive = activeModelId === m.id || modelUrl === m.url
          return (
            <button
              key={m.id}
              onClick={() => setModel(m.url, m.id)}
              className={cn(
                "group flex w-full items-center gap-2 rounded border px-2 py-1.5 text-left text-xs transition-colors",
                isActive
                  ? "border-primary bg-primary/10"
                  : "border-border hover:bg-muted"
              )}
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded bg-muted">
                {m.thumbnail ? (
                  <img
                    src={m.thumbnail}
                    alt=""
                    className="h-full w-full object-cover"
                    onError={(e) => {
                      ;(e.currentTarget as HTMLImageElement).style.display =
                        "none"
                    }}
                  />
                ) : (
                  <span className="text-[10px] opacity-50">VRM</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{m.name}</div>
                <div className="truncate text-[10px] text-muted-foreground">
                  {m.source === "builtin" ? "内置" : "已导入"}
                </div>
              </div>
              {m.source === "user" && (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation()
                    void deleteModel(m.id)
                  }}
                  className="invisible rounded p-1 hover:bg-destructive/10 hover:text-destructive group-hover:visible"
                >
                  <Trash2 className="h-3 w-3" />
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
