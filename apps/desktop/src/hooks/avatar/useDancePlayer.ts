import { useEffect, useRef } from "react"
import type { VRM } from "@pixiv/three-vrm"

import { useAvatarStore } from "@/stores/avatarStore"
import type { IdleAnimationHandle } from "./useIdleAnimation"

// Mate AvatarDancePlayer 对位：播放 .vrma + 匹配 audio；音画以 audio currentTime
// 为权威时间，mixer.time 对齐。
export function useDancePlayer(
  vrm: VRM | null,
  idle: IdleAnimationHandle | null
) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const activeDanceRef = useRef<string | null>(null)

  useEffect(() => {
    if (!vrm || !idle?.mixer) return

    const unsub = useAvatarStore.subscribe((state, prev) => {
      if (state.currentDanceId === prev.currentDanceId) return
      const id = state.currentDanceId
      if (!id) {
        if (activeDanceRef.current) {
          idle.stopDance()
          audioRef.current?.pause()
          audioRef.current = null
          activeDanceRef.current = null
        }
        return
      }
      const mod = state.mods.find((m) => m.id === id && m.kind === "dance")
      if (!mod || !mod.dance) return
      activeDanceRef.current = id
      void idle.playDance(mod.dance.vrmaUrl).then((action) => {
        if (!action) return
        if (mod.dance?.audioUrl) {
          const audio = new Audio(mod.dance.audioUrl)
          audio.volume = 0.85
          audio.loop = true
          audioRef.current = audio
          // tick 始终从 audioRef.current 读 currentTime；audio 被换成 null
          // （新 dance/停止）时自然退出 rAF 循环，避免串音和旧 dance 反向
          // 驱动 mixer.time。
          const tick = () => {
            const cur = audioRef.current
            if (!cur || cur !== audio) return
            if (idle.mixer) idle.mixer.setTime(cur.currentTime)
            requestAnimationFrame(tick)
          }
          audio.play().then(() => tick()).catch(() => {
            /* autoplay blocked; dance still plays silently */
          })
        }
      })
    })

    return () => {
      unsub()
      audioRef.current?.pause()
      audioRef.current = null
    }
  }, [vrm, idle])
}
