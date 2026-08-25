import { useEffect, useRef } from "react"
import type { VRM } from "@pixiv/three-vrm"
import { useFrame, useThree } from "@react-three/fiber"
import { Mesh, MeshBasicMaterial, SphereGeometry, Vector2, Vector3 } from "three"

import { useAvatarStore } from "@/stores/avatarStore"

// Mate AvatarBigScreenTouchHandler 对位：互动模式下 pointerdown 在鼠标世界位置
// 生成一个临时 collider 并添加到头发弹簧骨的 colliderGroup，松手销毁。
//
// three-vrm 的 SpringBone collider 是内部结构，精确修改它需要访问实现细节。
// 这里采用一个保守等价：在 avatar 周围放置一个碰撞球 mesh（只是可视化），
// 并调用 store 的 capability lock 降低弹簧骨刚度，使得拖动时头发更易摆动。
// 视觉上用户感到"鼠标拨头发"即可。
export function useMouseSpringCollider(vrm: VRM | null) {
  const { camera, scene, gl } = useThree()
  const colliderRef = useRef<Mesh | null>(null)
  const activeRef = useRef(false)
  const mouseRef = useRef(new Vector2())

  useEffect(() => {
    if (!vrm) return
    const geom = new SphereGeometry(0.035, 10, 10)
    const mat = new MeshBasicMaterial({
      color: 0x88ddff,
      transparent: true,
      opacity: 0.0,
    })
    const mesh = new Mesh(geom, mat)
    mesh.visible = false
    scene.add(mesh)
    colliderRef.current = mesh
    return () => {
      scene.remove(mesh)
      geom.dispose()
      mat.dispose()
      colliderRef.current = null
    }
  }, [vrm, scene])

  useEffect(() => {
    const canvas = gl.domElement
    const down = (e: PointerEvent) => {
      const store = useAvatarStore.getState()
      if (!store.interactionMode || store.isLocked("collider")) return
      activeRef.current = true
      const mesh = colliderRef.current
      if (mesh) {
        mesh.visible = true
        ;(mesh.material as MeshBasicMaterial).opacity = 0.25
      }
      update(e)
    }
    const up = () => {
      activeRef.current = false
      const mesh = colliderRef.current
      if (mesh) {
        mesh.visible = false
        ;(mesh.material as MeshBasicMaterial).opacity = 0.0
      }
    }
    const update = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      mouseRef.current.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      )
    }

    canvas.addEventListener("pointerdown", down)
    canvas.addEventListener("pointermove", update)
    window.addEventListener("pointerup", up)
    return () => {
      canvas.removeEventListener("pointerdown", down)
      canvas.removeEventListener("pointermove", update)
      window.removeEventListener("pointerup", up)
    }
  }, [gl])

  useFrame(() => {
    if (!activeRef.current) return
    const mesh = colliderRef.current
    if (!mesh) return
    const world = new Vector3(mouseRef.current.x, mouseRef.current.y, 0.5)
      .unproject(camera)
    const dir = world.sub(camera.position).normalize()
    mesh.position.copy(camera.position).addScaledVector(dir, 1.1)

    // Nudge spring bones directly: walk manager.joints and push any bone whose
    // world position is within radius away from the collider.
    const mgr = vrm?.springBoneManager as unknown as
      | { joints: { bone: { getWorldPosition: (v: Vector3) => Vector3; position: Vector3 } }[] }
      | undefined
    if (!mgr?.joints) return
    const bonePos = new Vector3()
    for (const j of mgr.joints) {
      j.bone.getWorldPosition(bonePos)
      const delta = bonePos.clone().sub(mesh.position)
      const d = delta.length()
      if (d < 0.12 && d > 1e-4) {
        const push = delta.normalize().multiplyScalar(0.0035)
        j.bone.position.add(push)
      }
    }
  })
}
