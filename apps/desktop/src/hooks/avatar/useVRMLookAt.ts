import { useEffect, useRef } from "react"
import type { VRM } from "@pixiv/three-vrm"
import { useFrame, useThree } from "@react-three/fiber"
import { Euler, Object3D, Quaternion, Vector2, Vector3 } from "three"

import { useAvatarStore } from "@/stores/avatarStore"

// Mate-Engine 对位：分层 Driver —— 头、上半身(脊柱)、眼睛各自维护一个独立
// 驱动器，局部 yaw/pitch 夹限 + Slerp，动画 mixer 完成后再叠加，以免与 idle
// clip 的旋转打架。
interface DriverState {
  head?: Object3D
  chest?: Object3D
  plane: Vector3
  target: Vector3
  tmp: Quaternion
}

const HEAD_YAW_DEG = 38
const HEAD_PITCH_DEG = 26
const CHEST_YAW_DEG = 18
const CHEST_PITCH_DEG = 8
const SLERP_SPEED = 6

function degToRad(d: number) {
  return (d * Math.PI) / 180
}

function clamp(v: number, min: number, max: number) {
  return Math.min(Math.max(v, min), max)
}

export function useVRMLookAt(vrm: VRM | null) {
  const { camera, scene } = useThree()
  const stateRef = useRef<DriverState>({
    plane: new Vector3(0, 0, -1),
    target: new Vector3(),
    tmp: new Quaternion(),
  })
  const mouseRef = useRef(new Vector2())
  const lookAtTargetRef = useRef<Object3D | null>(null)

  useEffect(() => {
    if (!vrm) return
    const humanoid = vrm.humanoid
    stateRef.current.head = humanoid?.getNormalizedBoneNode("head") ?? undefined
    stateRef.current.chest =
      humanoid?.getNormalizedBoneNode("upperChest") ??
      humanoid?.getNormalizedBoneNode("chest") ??
      humanoid?.getNormalizedBoneNode("spine") ??
      undefined
    return () => {
      const t = lookAtTargetRef.current
      if (t) {
        t.removeFromParent()
        lookAtTargetRef.current = null
      }
      if (vrm.lookAt) vrm.lookAt.target = null
    }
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
    if (!vrm) return
    const store = useAvatarStore.getState()
    if (store.isLocked("tracking")) return

    const state = stateRef.current
    const mode = store.trackingMode

    // Derive target world position.
    if (mode === "none") {
      return
    }
    if (mode === "camera") {
      state.target.copy(camera.position)
    } else {
      // mouse: project NDC onto a plane 2 units ahead of the camera.
      const pos = camera.position
      const dir = new Vector3(mouseRef.current.x, mouseRef.current.y, 0.5)
        .unproject(camera)
        .sub(pos)
        .normalize()
      state.target.copy(pos).add(dir.multiplyScalar(2.5))
    }

    // Apply to VRM's built-in lookAt so the eyes track (no clamp issues with
    // eye bones — three-vrm handles it). The target is parented to the R3F
    // scene root (world coordinates) so it is not affected by the 180° Y flip
    // that VRMAvatar applies to `vrm.scene` to face the camera.
    if (vrm.lookAt) {
      if (!lookAtTargetRef.current) {
        const t = new Object3D()
        scene.add(t)
        lookAtTargetRef.current = t
        vrm.lookAt.target = t
      } else if (vrm.lookAt.target !== lookAtTargetRef.current) {
        vrm.lookAt.target = lookAtTargetRef.current
      }
      lookAtTargetRef.current.position.lerp(state.target, 0.35)
      vrm.lookAt.update(delta)
    }

    // Head & chest bones: convert target to bone local space, compute yaw/pitch,
    // clamp, and slerp the bone quaternion toward the clamped rotation added
    // on top of the animation-driven pose.
    applyBoneLook(
      state.head,
      state.target,
      degToRad(HEAD_YAW_DEG),
      degToRad(HEAD_PITCH_DEG),
      delta
    )
    applyBoneLook(
      state.chest,
      state.target,
      degToRad(CHEST_YAW_DEG),
      degToRad(CHEST_PITCH_DEG),
      delta
    )
  })
}

function applyBoneLook(
  bone: Object3D | undefined,
  targetWorld: Vector3,
  yawMax: number,
  pitchMax: number,
  delta: number
) {
  if (!bone || !bone.parent) return
  // Target in parent's local space
  const local = targetWorld.clone()
  bone.parent.worldToLocal(local)
  local.sub(bone.position)

  const yaw = clamp(Math.atan2(local.x, -local.z), -yawMax, yawMax)
  const horiz = Math.hypot(local.x, local.z)
  const pitch = clamp(Math.atan2(local.y, horiz), -pitchMax, pitchMax)

  // Additive: compose with current bone rotation. Starting from the bone's
  // rest rotation would fight the idle animation; instead we treat the delta
  // as a "driver" on top of the animation pose via slerp toward a goal that
  // already has the clamp applied.
  const goal = new Quaternion().setFromEuler(new Euler(-pitch, yaw, 0, "YXZ"))
  const t = Math.min(1, delta * SLERP_SPEED)
  bone.quaternion.slerp(goal, t)
}
