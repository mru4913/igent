import { useEffect, useRef } from "react"

import { useAvatarStore } from "@/stores/avatarStore"
import { playDrag } from "./sfx"

// Mate drag-latch 对位：press-down 后 150ms 才真正进入 dragging 态，release
// 后 300ms 内禁切 idle/dance。配合 useDragSfx 播放边缘 SFX。
export function useDragLatch(options: { target?: HTMLElement | null } = {}) {
  const latchRef = useRef<{ pressedAt: number; dragging: boolean }>({
    pressedAt: 0,
    dragging: false,
  })

  useEffect(() => {
    const el = options.target ?? window
    const down = (e: Event) => {
      if ((e as MouseEvent).button !== undefined && (e as MouseEvent).button !== 0)
        return
      latchRef.current.pressedAt = performance.now()
      setTimeout(() => {
        if (
          latchRef.current.pressedAt > 0 &&
          performance.now() - latchRef.current.pressedAt >= 140
        ) {
          latchRef.current.dragging = true
          const store = useAvatarStore.getState()
          if (store.dragSfxEnabled) void playDrag("start")
          store.lockCapability("dance")
          store.lockCapability("handIK")
        }
      }, 150)
    }
    const up = () => {
      const wasDragging = latchRef.current.dragging
      latchRef.current.pressedAt = 0
      latchRef.current.dragging = false
      if (!wasDragging) return
      const store = useAvatarStore.getState()
      if (store.dragSfxEnabled) void playDrag("end")
      setTimeout(() => {
        store.unlockCapability("dance")
        store.unlockCapability("handIK")
      }, 300)
    }
    el.addEventListener("pointerdown", down as EventListener)
    window.addEventListener("pointerup", up)
    return () => {
      el.removeEventListener("pointerdown", down as EventListener)
      window.removeEventListener("pointerup", up)
    }
  }, [options.target])

  return {
    isDragging() {
      return latchRef.current.dragging
    },
  }
}
