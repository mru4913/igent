import { useMemo } from "react"
import { UserRound } from "lucide-react"

import { AvatarSidebar } from "@/components/avatar/AvatarSidebar"
import { VRMStage } from "@/components/avatar/VRMStage"
import { Button } from "@/components/ui/button"
import { useAvatarStore } from "@/stores/avatarStore"
import { useTopBar } from "@/hooks/useTopBar"

export default function AvatarPage() {
  const agentStatus = useAvatarStore((s) => s.agentStatus)
  const emotion = useAvatarStore((s) => s.emotion)
  const petOpen = useAvatarStore((s) => s.petWindowOpen)
  const showPet = useAvatarStore((s) => s.showPetWindow)
  const hidePet = useAvatarStore((s) => s.hidePetWindow)

  const actions = useMemo(
    () => (
      <div className="flex items-center gap-2">
        <span className="rounded bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
          {emotion ? `${emotion.name} ${emotion.intensity.toFixed(2)}` : agentStatus}
        </span>
        <Button
          size="sm"
          variant="outline"
          className="h-7 gap-1"
          onClick={() => (petOpen ? void hidePet() : void showPet())}
        >
          <UserRound className="h-3.5 w-3.5" />
          {petOpen ? "关闭桌宠" : "打开桌宠"}
        </Button>
      </div>
    ),
    [agentStatus, emotion, petOpen, showPet, hidePet]
  )

  useTopBar({ title: "角色 / Avatar", actions })

  return (
    <div className="relative flex h-full w-full">
      <div className="relative flex-1">
        <VRMStage mode="main" />
      </div>
      <AvatarSidebar />
    </div>
  )
}
