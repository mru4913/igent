import { useEffect } from "react"
import type { VRM } from "@pixiv/three-vrm"
import { useThree } from "@react-three/fiber"
import { Box3, PerspectiveCamera, Vector3 } from "three"

// Mate-Engine / airi 对位：根据 AABB 自动计算相机位置；modelSize.y/5 上抬以
// 让视觉重心偏向面部。传入的 OrbitControls ref 不是必须；本组件只做一次性
// 重定位，随后由 R3F 的控件接管。
export function AutoCamera({
  vrm,
  fov = 40,
}: {
  vrm: VRM | null
  fov?: number
}) {
  const { camera } = useThree()

  useEffect(() => {
    if (!vrm) return
    const persp = camera as PerspectiveCamera
    persp.fov = fov
    persp.updateProjectionMatrix?.()

    // Compute bounding box, skip non-mesh (e.g. helper) objects.
    const box = new Box3()
    vrm.scene.updateWorldMatrix(true, true)
    box.setFromObject(vrm.scene)
    if (!isFinite(box.min.x) || !isFinite(box.max.x)) return

    const size = new Vector3()
    const center = new Vector3()
    box.getSize(size)
    box.getCenter(center)

    // Raise the focus point toward the upper torso / face.
    center.y += size.y / 5
    const cameraZ = size.y / 3 / Math.tan((fov * Math.PI) / 360)
    persp.position.set(
      center.x + size.x / 16,
      center.y + size.y / 8,
      center.z + cameraZ
    )
    persp.lookAt(center)
    persp.near = Math.max(0.01, cameraZ / 100)
    persp.far = cameraZ * 20
    persp.updateProjectionMatrix?.()
  }, [vrm, camera, fov])

  return null
}
