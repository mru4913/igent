import { useEffect, useState } from "react"
import type { VRM } from "@pixiv/three-vrm"
import { VRMUtils } from "@pixiv/three-vrm"
import type { Material, Mesh, Texture } from "three"

import { getSharedGLTFLoader } from "./sharedLoader"

export interface VRMLoaderResult {
  vrm: VRM | null
  progress: number
  error: Error | null
  isLoading: boolean
}

function disposeVRM(vrm: VRM): void {
  vrm.scene.traverse((obj) => {
    const mesh = obj as Mesh
    if (mesh.isMesh) {
      const geom = mesh.geometry
      geom?.dispose?.()
      const mat = mesh.material
      const materials: Material[] = Array.isArray(mat) ? mat : mat ? [mat] : []
      for (const m of materials) {
        for (const key of Object.keys(m)) {
          const v = (m as unknown as Record<string, unknown>)[key]
          if (v && typeof v === "object" && "isTexture" in (v as object)) {
            ;(v as Texture).dispose?.()
          }
        }
        m.dispose?.()
      }
    }
  })
  vrm.springBoneManager?.reset()
}

export function useVRMLoader(url: string): VRMLoaderResult {
  const [vrm, setVrm] = useState<VRM | null>(null)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<Error | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    if (!url) return

    let cancelled = false
    let loadedVrm: VRM | null = null
    const loader = getSharedGLTFLoader()

    setIsLoading(true)
    setProgress(0)
    setError(null)

    loader.load(
      url,
      (gltf) => {
        if (cancelled) {
          const v = gltf.userData.vrm as VRM | undefined
          if (v) disposeVRM(v)
          return
        }
        const loaded = gltf.userData.vrm as VRM | undefined
        if (!loaded) {
          setError(new Error("Loaded file contains no VRM data"))
          setIsLoading(false)
          return
        }

        try {
          VRMUtils.removeUnnecessaryVertices(gltf.scene)
          VRMUtils.combineSkeletons(gltf.scene)
        } catch {
          /* some gltfs fail these optimisations; continue */
        }

        // Disable frustum culling on skinned meshes since their bounding boxes
        // don't update with bone animation.
        loaded.scene.traverse((obj) => {
          obj.frustumCulled = false
        })

        loaded.springBoneManager?.reset()

        loadedVrm = loaded
        setVrm(loaded)
        setProgress(1)
        setIsLoading(false)
      },
      (ev) => {
        if (ev.total > 0) setProgress(ev.loaded / ev.total)
      },
      (err) => {
        if (cancelled) return
        setError(err instanceof Error ? err : new Error(String(err)))
        setIsLoading(false)
      }
    )

    return () => {
      cancelled = true
      if (loadedVrm) {
        disposeVRM(loadedVrm)
        setVrm(null)
      }
    }
  }, [url])

  return { vrm, progress, error, isLoading }
}
