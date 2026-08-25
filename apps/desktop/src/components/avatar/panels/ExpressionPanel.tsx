import { Button } from "@/components/ui/button"
import { useAvatarStore } from "@/stores/avatarStore"
import { EXPRESSION_LIST } from "@/types/avatar"

const LABELS: Record<string, string> = {
  neutral: "默认",
  happy: "开心",
  sad: "难过",
  angry: "生气",
  surprised: "惊讶",
  think: "思考",
  relaxed: "放松",
}

export function ExpressionPanel() {
  const emotion = useAvatarStore((s) => s.emotion)
  const setEmotion = useAvatarStore((s) => s.setEmotion)
  const clearEmotion = useAvatarStore((s) => s.clearEmotion)

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="text-sm font-medium">表情预设</div>
      <div className="grid grid-cols-2 gap-2">
        {EXPRESSION_LIST.map((e) => {
          const active = emotion?.expression === e
          return (
            <Button
              key={e}
              size="sm"
              variant={active ? "default" : "outline"}
              onClick={() => setEmotion(e, 1.0, 60_000)}
            >
              {LABELS[e] ?? e}
            </Button>
          )
        })}
      </div>
      <div>
        <Button variant="ghost" size="sm" onClick={clearEmotion}>
          清除表情
        </Button>
      </div>
      <div className="text-xs text-muted-foreground">
        当前:{" "}
        <span className="font-mono">
          {emotion
            ? `${emotion.name}(${emotion.intensity.toFixed(2)})`
            : "none"}
        </span>
      </div>
    </div>
  )
}
