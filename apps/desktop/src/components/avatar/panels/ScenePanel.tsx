import { Label } from "@/components/ui/label"
import { useAvatarStore } from "@/stores/avatarStore"
import type { AvatarChibiPreset } from "@/types/avatar"

const CHIBI_LABEL: Record<AvatarChibiPreset, string> = {
  normal: "标准",
  chibi: "Q 版",
  tall: "修长",
}

export function ScenePanel() {
  const chibi = useAvatarStore((s) => s.chibiPreset)
  const setChibi = useAvatarStore((s) => s.setChibiPreset)
  const dpr = useAvatarStore((s) => s.dpr)
  const setDpr = useAvatarStore((s) => s.setDpr)
  const bg = useAvatarStore((s) => s.renderBackground)
  const setBg = useAvatarStore((s) => s.setBackground)

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="text-sm font-medium">场景</div>
      <div className="space-y-1">
        <Label className="text-xs">体型比例</Label>
        <div className="flex gap-1">
          {(Object.keys(CHIBI_LABEL) as AvatarChibiPreset[]).map((p) => (
            <button
              key={p}
              onClick={() => setChibi(p)}
              className={
                "rounded border px-2 py-1 text-xs " +
                (chibi === p
                  ? "border-primary bg-primary/10"
                  : "border-border hover:bg-muted")
              }
            >
              {CHIBI_LABEL[p]}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-1">
        <Label className="text-xs">渲染 DPR ({dpr.toFixed(2)})</Label>
        <input
          type="range"
          min={0.5}
          max={2}
          step={0.05}
          value={dpr}
          onChange={(e) => setDpr(parseFloat(e.target.value))}
          className="w-full"
        />
      </div>
      <div className="space-y-1">
        <Label className="text-xs">背景</Label>
        <div className="flex gap-2">
          {["transparent", "#111827", "#f5f5f5"].map((c) => (
            <button
              key={c}
              onClick={() => setBg(c)}
              className={
                "h-6 w-10 rounded border " +
                (bg === c ? "border-primary" : "border-border")
              }
              style={{
                background:
                  c === "transparent"
                    ? "repeating-conic-gradient(#ddd 0 25%, #fff 0 50%) 50%/10px 10px"
                    : c,
              }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
