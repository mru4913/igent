import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { useAvatarStore } from "@/stores/avatarStore"
import type { AvatarTrackingMode } from "@/types/avatar"

const TRACKING_LABEL: Record<AvatarTrackingMode, string> = {
  mouse: "跟随鼠标",
  camera: "看向相机",
  none: "关闭",
}

export function InteractionPanel() {
  const tracking = useAvatarStore((s) => s.trackingMode)
  const setTracking = useAvatarStore((s) => s.setTrackingMode)
  const zones = useAvatarStore((s) => s.zonesEnabled)
  const setZones = useAvatarStore((s) => s.setZonesEnabled)
  const handIK = useAvatarStore((s) => s.handIKEnabled)
  const setHandIK = useAvatarStore((s) => s.setHandIKEnabled)
  const interactionMode = useAvatarStore((s) => s.interactionMode)
  const setInteractionMode = useAvatarStore((s) => s.setInteractionMode)
  const dragSfx = useAvatarStore((s) => s.dragSfxEnabled)
  const setDragSfx = useAvatarStore((s) => s.setDragSfxEnabled)
  const windowSpring = useAvatarStore((s) => s.windowSpringEnabled)
  const setWindowSpring = useAvatarStore((s) => s.setWindowSpringEnabled)

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="text-sm font-medium">互动 / 感知</div>

      <div className="space-y-1">
        <Label className="text-xs">视线跟踪</Label>
        <div className="flex gap-1">
          {(Object.keys(TRACKING_LABEL) as AvatarTrackingMode[]).map((m) => (
            <button
              key={m}
              onClick={() => setTracking(m)}
              className={
                "rounded border px-2 py-1 text-xs " +
                (tracking === m
                  ? "border-primary bg-primary/10"
                  : "border-border hover:bg-muted")
              }
            >
              {TRACKING_LABEL[m]}
            </button>
          ))}
        </div>
      </div>

      <Toggle label="触摸区域（头/脸/胸）" checked={zones} onChange={setZones} />
      <Toggle label="手部 IK 跟鼠标" checked={handIK} onChange={setHandIK} />
      <Toggle
        label="互动模式（大屏 collider + 放大 IK 半径）"
        checked={interactionMode}
        onChange={setInteractionMode}
      />
      <Toggle label="拖拽音效" checked={dragSfx} onChange={setDragSfx} />
      <Toggle
        label="窗口位移带动头发"
        checked={windowSpring}
        onChange={setWindowSpring}
      />
    </div>
  )
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div className="flex items-center gap-2">
      <Switch checked={checked} onCheckedChange={onChange} />
      <Label className="text-xs">{label}</Label>
    </div>
  )
}
