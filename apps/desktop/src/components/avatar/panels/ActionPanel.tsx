import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { useAvatarStore } from "@/stores/avatarStore"

export function ActionPanel() {
  const mods = useAvatarStore((s) => s.mods)
  const currentDanceId = useAvatarStore((s) => s.currentDanceId)
  const playDance = useAvatarStore((s) => s.playDance)
  const danceSafetyZone = useAvatarStore((s) => s.danceSafetyZone)
  const setDanceSafetyZone = useAvatarStore((s) => s.setDanceSafetyZone)

  const danceMods = mods.filter((m) => m.kind === "dance" && m.enabled)

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="text-sm font-medium">动作 / 舞蹈</div>
      <div className="flex items-center gap-2">
        <Switch
          id="safety"
          checked={danceSafetyZone}
          onCheckedChange={setDanceSafetyZone}
        />
        <Label htmlFor="safety" className="text-xs">
          桌宠舞蹈安全区（反向拉回窗口）
        </Label>
      </div>
      <div className="space-y-1">
        {danceMods.length === 0 && (
          <div className="text-xs text-muted-foreground">
            尚未启用舞蹈包。可在「Mod」面板安装。
          </div>
        )}
        {danceMods.map((m) => (
          <div
            key={m.id}
            className="flex items-center justify-between gap-2 rounded border px-2 py-1 text-xs"
          >
            <span className="truncate">{m.name}</span>
            <Button
              size="sm"
              variant={currentDanceId === m.id ? "default" : "outline"}
              onClick={() =>
                playDance(currentDanceId === m.id ? null : m.id)
              }
            >
              {currentDanceId === m.id ? "停止" : "播放"}
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}
