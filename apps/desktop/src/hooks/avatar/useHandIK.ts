import { useEffect, useRef } from "react"
import type { VRM } from "@pixiv/three-vrm"
import { useFrame, useThree } from "@react-three/fiber"
import { Object3D, Quaternion, Vector2, Vector3 } from "three"

import { useAvatarStore } from "@/stores/avatarStore"

// Mate HandHolder 对位:
// 1. 左右手在屏幕空间与鼠标比较距离，胜者独占 IK 目标；
// 2. 目标世界坐标 = ScreenToWorld(鼠标) on the plane 1.2m in front of camera;
// 3. 内核半径 R0 全权重、外环 R1 线性降到 0；
// 4. 以朴素 CCD 迭代三段：upperArm → lowerArm → hand 向目标对齐。

const R0 = 0.55
const R1 = 1.8
const ITERATIONS = 3
// Mate HandHolder 用 Mathf.MoveTowards(leftIKWeight, target, dt / blend)；
// blendInTime 比 blendOutTime 短，让手迅速跟上，但松开时慢慢归位。
const BLEND_IN_TIME = 0.12
const BLEND_OUT_TIME = 0.35

function moveTowards(current: number, target: number, dt: number): number {
  const blend = target > current ? BLEND_IN_TIME : BLEND_OUT_TIME
  const step = dt / Math.max(1e-3, blend)
  if (current < target) return Math.min(target, current + step)
  return Math.max(target, current - step)
}

export function useHandIK(vrm: VRM | null) {
  const { camera } = useThree()
  const mouseRef = useRef(new Vector2())
  const chainsRef = useRef<{
    left: Object3D[] | null
    right: Object3D[] | null
    leftHandTip: Object3D | null
    rightHandTip: Object3D | null
  }>({ left: null, right: null, leftHandTip: null, rightHandTip: null })
  const rest = useRef<Map<Object3D, Quaternion>>(new Map())
  // 左右手 IK 的当前平滑权重（0..1），MoveTowards 逐帧收敛到目标。
  const smoothedRef = useRef<{ left: number; right: number }>({
    left: 0,
    right: 0,
  })

  useEffect(() => {
    chainsRef.current = { left: null, right: null, leftHandTip: null, rightHandTip: null }
    rest.current.clear()
    if (!vrm?.humanoid) return
    const h = vrm.humanoid
    const make = (side: "left" | "right") => {
      const upper = h.getNormalizedBoneNode(`${side}UpperArm` as any)
      const lower = h.getNormalizedBoneNode(`${side}LowerArm` as any)
      const hand = h.getNormalizedBoneNode(`${side}Hand` as any)
      if (!upper || !lower || !hand) return null
      for (const b of [upper, lower, hand]) {
        rest.current.set(b, b.quaternion.clone())
      }
      return [upper, lower, hand]
    }
    chainsRef.current.left = make("left")
    chainsRef.current.right = make("right")
    chainsRef.current.leftHandTip = chainsRef.current.left?.[2] ?? null
    chainsRef.current.rightHandTip = chainsRef.current.right?.[2] ?? null
  }, [vrm])

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const x = (e.clientX / window.innerWidth) * 2 - 1
      const y = -(e.clientY / window.innerHeight) * 2 + 1
      mouseRef.current.set(x, y)
    }
    window.addEventListener("mousemove", onMove)
    return () => window.removeEventListener("mousemove", onMove)
  }, [])

  useFrame((_, delta) => {
    const store = useAvatarStore.getState()
    const smoothed = smoothedRef.current
    if (!vrm || !store.handIKEnabled || store.isLocked("handIK")) {
      // 目标权重 0：让 left/right 权重 MoveTowards 0，再按权重插值回 rest。
      smoothed.left = moveTowards(smoothed.left, 0, delta)
      smoothed.right = moveTowards(smoothed.right, 0, delta)
      for (const [bone, q] of rest.current) {
        bone.quaternion.slerp(q, Math.min(1, delta * 4))
      }
      return
    }

    const chains = chainsRef.current
    if (!chains.left && !chains.right) return

    // Compute target world position from mouse.
    const target = new Vector3(mouseRef.current.x, mouseRef.current.y, 0.5)
      .unproject(camera)
    const camPos = camera.position.clone()
    const dir = target.clone().sub(camPos).normalize()
    const scale = store.interactionMode ? 1.8 : 1.0
    const worldTarget = camPos.add(dir.multiplyScalar(1.2 * scale))

    // Pick the winning hand: whichever is closer to the cursor in screen space.
    const projected = new Vector3()
    const score = (tip: Object3D | null): number => {
      if (!tip) return Number.POSITIVE_INFINITY
      tip.getWorldPosition(projected)
      projected.project(camera)
      return new Vector2(projected.x, projected.y).distanceTo(mouseRef.current)
    }
    const leftScore = score(chains.leftHandTip)
    const rightScore = score(chains.rightHandTip)
    const winner = leftScore < rightScore ? "left" : "right"
    const chain = winner === "left" ? chains.left : chains.right
    const loser = winner === "left" ? chains.right : chains.left

    // Weight falloff from tip distance to target.
    const tip = winner === "left" ? chains.leftHandTip : chains.rightHandTip
    if (!tip || !chain) return
    tip.getWorldPosition(projected)
    const dist = projected.distanceTo(worldTarget)
    const radiusScaled = (r: number) => r * scale
    let targetWeight = 1
    if (dist > radiusScaled(R0)) {
      targetWeight = Math.max(
        0,
        1 - (dist - radiusScaled(R0)) / (radiusScaled(R1) - radiusScaled(R0))
      )
    }

    // MoveTowards：winner 迭向 targetWeight，loser 迭向 0。
    smoothed[winner] = moveTowards(smoothed[winner], targetWeight, delta)
    const loserSide = winner === "left" ? "right" : "left"
    smoothed[loserSide] = moveTowards(smoothed[loserSide], 0, delta)
    const weight = smoothed[winner]

    // Loser 按其当前平滑权重回落到 rest。
    if (loser) {
      const blend = 1 - smoothed[loserSide]
      for (const b of loser) {
        const r = rest.current.get(b)
        if (r) b.quaternion.slerp(r, Math.min(1, blend * delta * 4))
      }
    }

    if (weight <= 1e-3) {
      for (const b of chain) {
        const r = rest.current.get(b)
        if (r) b.quaternion.slerp(r, Math.min(1, delta * 4))
      }
      return
    }

    // CCD iterations
    const tmpTipPos = new Vector3()
    const tmpBonePos = new Vector3()
    const bonePos = new Vector3()
    for (let iter = 0; iter < ITERATIONS; iter++) {
      for (let i = chain.length - 2; i >= 0; i--) {
        const bone = chain[i]
        bone.updateWorldMatrix(true, false)
        tip.updateWorldMatrix(true, false)
        tip.getWorldPosition(tmpTipPos)
        bone.getWorldPosition(bonePos)
        tmpBonePos.copy(bonePos)

        const toTip = tmpTipPos.clone().sub(tmpBonePos).normalize()
        const toTarget = worldTarget.clone().sub(tmpBonePos).normalize()
        const axis = new Vector3().crossVectors(toTip, toTarget)
        const len = axis.length()
        if (len < 1e-5) continue
        axis.normalize()
        const angle = Math.atan2(len, toTip.dot(toTarget))

        const parentWorldQuat = new Quaternion()
        bone.parent?.getWorldQuaternion(parentWorldQuat)
        const localAxis = axis.clone().applyQuaternion(parentWorldQuat.invert())
        const dq = new Quaternion().setFromAxisAngle(localAxis, angle * 0.6 * weight)
        bone.quaternion.multiply(dq)
      }
    }

    // Blend toward rest by (1 - weight)
    for (const b of chain) {
      const r = rest.current.get(b)
      if (r) b.quaternion.slerp(r, (1 - weight) * 0.3)
    }
  })
}
