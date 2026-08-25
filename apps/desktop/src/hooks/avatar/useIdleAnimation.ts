import { useEffect, useMemo, useRef } from "react"
import type { VRM } from "@pixiv/three-vrm"
import {
  createVRMAnimationClip,
  type VRMAnimation,
} from "@pixiv/three-vrm-animation"
import { AnimationAction, AnimationMixer, LoopRepeat } from "three"
import { useFrame } from "@react-three/fiber"

import { getSharedGLTFLoader } from "./sharedLoader"

export interface IdleAnimationHandle {
  mixer: AnimationMixer | null
  idleAction: AnimationAction | null
  playDance: (clipUrl: string) => Promise<AnimationAction | null>
  stopDance: () => void
}

export function useIdleAnimation(
  vrm: VRM | null,
  idleUrl: string | null
): IdleAnimationHandle {
  const mixerRef = useRef<AnimationMixer | null>(null)
  const idleActionRef = useRef<AnimationAction | null>(null)
  const danceActionRef = useRef<AnimationAction | null>(null)

  useEffect(() => {
    if (!vrm) {
      mixerRef.current = null
      idleActionRef.current = null
      return
    }

    const mixer = new AnimationMixer(vrm.scene)
    mixerRef.current = mixer

    let cancelled = false

    if (idleUrl) {
      const loader = getSharedGLTFLoader()
      loader.load(
        idleUrl,
        (gltf) => {
          if (cancelled) return
          const anims = (gltf.userData.vrmAnimations ?? []) as VRMAnimation[]
          const anim = anims[0]
          if (!anim) return
          const clip = createVRMAnimationClip(anim, vrm)
          if (!clip) return
          const action = mixer.clipAction(clip)
          action.setLoop(LoopRepeat, Infinity)
          action.weight = 1
          action.play()
          idleActionRef.current = action
        },
        undefined,
        () => {
          /* Missing idle is non-fatal — the avatar remains in bind pose */
        }
      )
    }

    return () => {
      cancelled = true
      mixer.stopAllAction()
      mixer.uncacheRoot(vrm.scene)
      mixerRef.current = null
      idleActionRef.current = null
      danceActionRef.current = null
    }
  }, [vrm, idleUrl])

  useFrame((_, delta) => {
    mixerRef.current?.update(delta)
  })

  return useMemo<IdleAnimationHandle>(
    () => ({
      get mixer() {
        return mixerRef.current
      },
      get idleAction() {
        return idleActionRef.current
      },
      playDance: async (clipUrl: string) => {
        const vrmInstance = vrm
        const mixer = mixerRef.current
        if (!vrmInstance || !mixer) return null

        const loader = getSharedGLTFLoader()
        return new Promise<AnimationAction | null>((resolve) => {
          loader.load(
            clipUrl,
            (gltf) => {
              const anims = (gltf.userData.vrmAnimations ?? []) as VRMAnimation[]
              const anim = anims[0]
              if (!anim) return resolve(null)
              const clip = createVRMAnimationClip(anim, vrmInstance)
              if (!clip) return resolve(null)
              const action = mixer.clipAction(clip)
              action.setLoop(LoopRepeat, Infinity)

              const idle = idleActionRef.current
              action.reset()
              action.enabled = true
              action.setEffectiveWeight(0)
              action.play()
              const FADE = 0.8
              action.fadeIn(FADE)
              idle?.fadeOut(FADE)
              danceActionRef.current = action
              resolve(action)
            },
            undefined,
            () => resolve(null)
          )
        })
      },
      stopDance: () => {
        const action = danceActionRef.current
        if (!action) return
        const FADE = 0.6
        action.fadeOut(FADE)
        idleActionRef.current?.reset().fadeIn(FADE).play()
        setTimeout(() => {
          action.stop()
          danceActionRef.current = null
        }, FADE * 1000 + 50)
      },
    }),
    [vrm]
  )
}
