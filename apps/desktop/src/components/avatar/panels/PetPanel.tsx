import { Button } from "@/components/ui/button"
import { useAvatarStore } from "@/stores/avatarStore"

export function PetPanel() {
  const open = useAvatarStore((s) => s.petWindowOpen)
  const show = useAvatarStore((s) => s.showPetWindow)
  const hide = useAvatarStore((s) => s.hidePetWindow)

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="text-sm font-medium">桌宠窗口</div>
      <div className="text-xs text-muted-foreground">
        独立的透明置顶窗口，共享当前模型与表情状态。支持拖拽与舞蹈安全区。
      </div>
      <div className="flex gap-2">
        {open ? (
          <Button size="sm" variant="outline" onClick={() => void hide()}>
            关闭桌宠
          </Button>
        ) : (
          <Button size="sm" onClick={() => void show()}>
            打开桌宠
          </Button>
        )}
      </div>
    </div>
  )
}
