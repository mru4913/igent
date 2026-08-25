import { useEffect } from "react"
import { open as openDialog } from "@tauri-apps/plugin-dialog"
import { Plus, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { useAvatarStore } from "@/stores/avatarStore"

export function ModPanel() {
  const mods = useAvatarStore((s) => s.mods)
  const refresh = useAvatarStore((s) => s.refreshMods)
  const installMod = useAvatarStore((s) => s.installMod)
  const enableMod = useAvatarStore((s) => s.enableMod)
  const deleteMod = useAvatarStore((s) => s.deleteMod)

  useEffect(() => {
    void refresh()
  }, [refresh])

  const onInstall = async () => {
    // v0.2 mod system is directory-based: the user points at the folder that
    // contains manifest.json (or at the manifest.json file itself). Tauri's
    // dialog plugin returns a filesystem path string.
    const selected = await openDialog({
      multiple: false,
      directory: true,
    })
    if (!selected || Array.isArray(selected)) return
    try {
      await installMod(selected)
    } catch (e) {
      alert(`安装失败: ${(e as Error).message}`)
    }
  }

  return (
    <div className="flex h-full flex-col gap-3 p-3">
      <div className="flex items-center justify-between">
        <div className="text-sm font-medium">Mod</div>
        <Button size="sm" onClick={onInstall} className="gap-1">
          <Plus className="h-3.5 w-3.5" /> 安装目录
        </Button>
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-auto">
        {mods.length === 0 && (
          <div className="text-xs text-muted-foreground">
            还没有 Mod。选择包含 manifest.json 的目录（kind=dance 或
            voicepack）。
          </div>
        )}
        {mods.map((m) => (
          <div
            key={m.id}
            className="flex items-center gap-2 rounded border px-2 py-1.5 text-xs"
          >
            <Switch
              checked={m.enabled}
              onCheckedChange={(v) => void enableMod(m.id, v)}
            />
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{m.name}</div>
              <div className="text-[10px] text-muted-foreground">
                {m.kind === "dance" ? "舞蹈" : "语音包"}
              </div>
            </div>
            <button
              onClick={() => void deleteMod(m.id)}
              className="rounded p-1 hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
