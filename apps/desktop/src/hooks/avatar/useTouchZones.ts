import { useEffect, useMemo, useRef } from "react"
import type { VRM } from "@pixiv/three-vrm"
import { useThree } from "@react-three/fiber"
import { Vector2, Vector3 } from "three"

import { useAvatarStore } from "@/stores/avatarStore"
import { getZoneAudioPool, playRandomSfx } from "./sfx"
import type { TouchZoneDef } from "@/types/avatar"

// Mate PetVoiceReactionHandler 对位：
// - 骨骼 + 偏移 + 半径定义多个球形 hover/click 区域；
// - 屏幕空间射线最近球即命中；
// - 点击 → 触发表情 + 随机 SFX；
// - pat 模式 → 维护相对 zone 中心角度，累积 2π 时触发 1 次「被摸」。

const PAT_ANGLE_THRESHOLD = Math.PI * 1.2 // 约 220°
const PAT_MIN_DIST = 0.03
const PAT_COOLDOWN_MS = 700

interface PatState {
  zoneId: string | null
  lastAngle: number | null
  accumulated: number
  lastTriggerAt: number
  lastPoint: Vector2 | null
}

function worldForZone(zone: TouchZoneDef, vrm: VRM): Vector3 | null {
  const bone =
    vrm.humanoid?.getNormalizedBoneNode(zone.boneName as any) ?? null
  if (!bone) return null
  const pos = new Vector3().fromArray(zone.offset)
  bone.localToWorld(pos)
  return pos
}

export function useTouchZones(vrm: VRM | null) {
  const { camera, gl } = useThree()
  const patRef = useRef<PatState>({
    zoneId: null,
    lastAngle: null,
    accumulated: 0,
    lastTriggerAt: 0,
    lastPoint: null,
  })
  const canvas = gl.domElement

  const zoneLookup = useMemo(() => {
    return (x: number, y: number): TouchZoneDef | null => {
      const store = useAvatarStore.getState()
      if (!vrm || !store.zonesEnabled || store.isLocked("zones")) return null
      const pt = new Vector3()
      const screen = new Vector2(x, y)
      let best: { zone: TouchZoneDef; score: number } | null = null
      for (const z of store.zones) {
        const world = worldForZone(z, vrm)
        if (!world) continue
        pt.copy(world).project(camera)
        const d = screen.distanceTo(new Vector2(pt.x, pt.y))
        const projectedRadius = z.radius * 1.2
        if (d > projectedRadius) continue
        if (!best || d < best.score) best = { zone: z, score: d }
      }
      return best?.zone ?? null
    }
  }, [vrm, camera])

  useEffect(() => {
    if (!vrm) return

    const toNdc = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect()
      return {
        x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
        y: -((e.clientY - rect.top) / rect.height) * 2 + 1,
      }
    }

    const onClick = (e: MouseEvent) => {
      const { x, y } = toNdc(e)
      const zone = zoneLookup(x, y)
      if (!zone) return
      const store = useAvatarStore.getState()
      if (zone.expression) {
        store.setEmotion(zone.expression, 0.8)
      }
      const pack = getZoneAudioPool(zone.sfxGroup ?? zone.id)
      if (pack.length > 0) void playRandomSfx(pack)
    }

    const onMove = (e: MouseEvent) => {
      const { x, y } = toNdc(e)
      const zone = zoneLookup(x, y)
      const pat = patRef.current
      if (!zone) {
        pat.zoneId = null
        pat.lastAngle = null
        pat.accumulated = 0
        pat.lastPoint = null
        return
      }
      // Project zone centre
      const world = worldForZone(zone, vrm)
      if (!world) return
      const projected = world.clone().project(camera)
      const rel = new Vector2(x - projected.x, y - projected.y)
      if (rel.length() < 1e-3) return
      const angle = Math.atan2(rel.y, rel.x)

      const now = performance.now()
      if (pat.zoneId !== zone.id) {
        pat.zoneId = zone.id
        pat.lastAngle = angle
        pat.accumulated = 0
        pat.lastPoint = new Vector2(x, y)
        return
      }
      if (pat.lastPoint && pat.lastPoint.distanceTo(new Vector2(x, y)) < PAT_MIN_DIST) {
        // 同样要刷新 lastAngle/lastPoint，否则下一次真正有效的 move 会计入
        // 一个堆积多帧的超大 Δangle，触发假阳性 pat。
        pat.lastAngle = angle
        pat.lastPoint = new Vector2(x, y)
        return
      }
      pat.lastPoint = new Vector2(x, y)
      if (pat.lastAngle != null) {
        let delta = angle - pat.lastAngle
        if (delta > Math.PI) delta -= 2 * Math.PI
        if (delta < -Math.PI) delta += 2 * Math.PI
        pat.accumulated += Math.abs(delta)
      }
      pat.lastAngle = angle
      if (
        pat.accumulated >= PAT_ANGLE_THRESHOLD &&
        now - pat.lastTriggerAt > PAT_COOLDOWN_MS
      ) {
        pat.accumulated = 0
        pat.lastTriggerAt = now
        const store = useAvatarStore.getState()
        if (zone.expression) store.setEmotion(zone.expression, 0.9, 2500)
        const pool = getZoneAudioPool(zone.sfxGroup ?? zone.id)
        if (pool.length > 0) void playRandomSfx(pool)
      }
    }

    canvas.addEventListener("click", onClick)
    canvas.addEventListener("mousemove", onMove)
    return () => {
      canvas.removeEventListener("click", onClick)
      canvas.removeEventListener("mousemove", onMove)
    }
  }, [vrm, canvas, zoneLookup, camera])
}
