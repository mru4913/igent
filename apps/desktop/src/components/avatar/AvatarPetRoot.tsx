import { useEffect, useRef, useState } from "react"
import { Pin, PinOff, X } from "lucide-react"
import { getCurrentWindow } from "@tauri-apps/api/window"

import { useAvatarStore } from "@/stores/avatarStore"
import { useDragLatch } from "@/hooks/avatar/useDragLatch"

import { VRMStage } from "./VRMStage"

export function AvatarPetRoot() {
  const agentStatus = useAvatarStore((s) => s.agentStatus)
  const emotion = useAvatarStore((s) => s.emotion)
  const hidePetWindow = useAvatarStore((s) => s.hidePetWindow)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [pinned, setPinned] = useState(true)
  useDragLatch({ target: rootRef.current ?? undefined })

  useEffect(() => {
    void getCurrentWindow()
      .isAlwaysOnTop()
      .then(setPinned)
      .catch(() => {
        /* not in Tauri */
      })
  }, [])

  const togglePin = async () => {
    try {
      const win = getCurrentWindow()
      const next = !(await win.isAlwaysOnTop())
      await win.setAlwaysOnTop(next)
      setPinned(next)
    } catch {
      /* noop */
    }
  }

  return (
    <div
      ref={rootRef}
      data-tauri-drag-region
      className="relative h-screen w-screen overflow-hidden"
      style={{ background: "transparent" }}
    >
      <VRMStage mode="pet" allowOrbit={false} />
      <div
        className="pointer-events-auto absolute right-2 top-2 flex gap-1"
        data-tauri-drag-region="false"
      >
        <button
          aria-label={pinned ? "取消置顶" : "置顶"}
          className="rounded bg-black/40 p-1 text-white hover:bg-black/60"
          onClick={() => void togglePin()}
        >
          {pinned ? (
            <Pin className="h-3.5 w-3.5" />
          ) : (
            <PinOff className="h-3.5 w-3.5" />
          )}
        </button>
        <button
          aria-label="关闭"
          className="rounded bg-black/40 p-1 text-white hover:bg-black/60"
          onClick={() => void hidePetWindow()}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div
        className="pointer-events-none absolute bottom-2 left-2 select-none rounded bg-black/40 px-2 py-0.5 text-[10px] text-white"
        data-tauri-drag-region="false"
      >
        {emotion?.name ?? agentStatus}
      </div>
    </div>
  )
}
