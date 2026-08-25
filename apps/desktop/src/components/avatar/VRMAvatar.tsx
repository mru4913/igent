import { useEffect } from "react"
import type { VRM } from "@pixiv/three-vrm"
import { useFrame } from "@react-three/fiber"

import { useAvatarStore } from "@/stores/avatarStore"
import { useVRMRegistry } from "@/hooks/avatar/vrmRegistry"
import { useBlink } from "@/hooks/avatar/useBlink"
import { useChibiScale } from "@/hooks/avatar/useChibiScale"
import { useDancePlayer } from "@/hooks/avatar/useDancePlayer"
import { useDanceSafetyZone } from "@/hooks/avatar/useDanceSafetyZone"
import { useHandIK } from "@/hooks/avatar/useHandIK"
import { useIdleAnimation } from "@/hooks/avatar/useIdleAnimation"
import { useMouseSpringCollider } from "@/hooks/avatar/useMouseSpringCollider"
import { useTouchZones } from "@/hooks/avatar/useTouchZones"
import { useVRMExpression } from "@/hooks/avatar/useVRMExpression"
import { useVRMLookAt } from "@/hooks/avatar/useVRMLookAt"
import { useWindowMotionSpring } from "@/hooks/avatar/useWindowMotionSpring"

interface Props {
  vrm: VRM | null
  idleUrl?: string
  onReady?: (ready: boolean) => void
}

export function VRMAvatar({ vrm, idleUrl, onReady }: Props) {
  const idleVrma = useAvatarStore((s) => s.idleVrmaUrl)
  const effectiveIdle = idleUrl ?? idleVrma
  const idle = useIdleAnimation(vrm, effectiveIdle)

  useEffect(() => {
    onReady?.(!!vrm)
    useVRMRegistry.getState().setVrm(vrm)
    return () => {
      if (useVRMRegistry.getState().vrm === vrm) {
        useVRMRegistry.getState().setVrm(null)
      }
    }
  }, [vrm, onReady])

  // Face-front correction: three-vrm loads with face pointing toward -z by
  // default; rotate so the avatar faces the camera (positive z).
  useEffect(() => {
    if (!vrm) return
    vrm.scene.rotation.y = Math.PI
  }, [vrm])

  // 顺序很重要：useVRMExpression 会在 useFrame 末尾调用 expr.update()，
  // 因此 useBlink 必须注册在它之后，才能让 blink 的 setValue 成为最后
  // 一个写入者，避免被 expression pipeline 的 reset 路径清掉。
  useVRMExpression(vrm)
  useBlink(vrm)
  useVRMLookAt(vrm)
  useHandIK(vrm)
  useTouchZones(vrm)
  useChibiScale(vrm)
  useWindowMotionSpring(vrm)
  useMouseSpringCollider(vrm)
  useDancePlayer(vrm, idle)
  useDanceSafetyZone(vrm)

  useFrame((_, delta) => {
    vrm?.update?.(delta)
  })

  if (!vrm) return null
  return <primitive object={vrm.scene} />
}
