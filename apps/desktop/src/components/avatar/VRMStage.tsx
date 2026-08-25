import { Suspense, useMemo } from "react"
import { OrbitControls } from "@react-three/drei"
import { Canvas } from "@react-three/fiber"

import { useAvatarStore } from "@/stores/avatarStore"
import { useVRMLoader } from "@/hooks/avatar/useVRMLoader"

import { AutoCamera } from "./AutoCamera"
import { VRMAvatar } from "./VRMAvatar"

interface Props {
  mode?: "main" | "pet"
  allowOrbit?: boolean
  className?: string
}

export function VRMStage({ mode = "main", allowOrbit = true, className }: Props) {
  const modelUrl = useAvatarStore((s) => s.modelUrl)
  const paused = useAvatarStore((s) => s.paused)
  const dpr = useAvatarStore((s) => s.dpr)
  const background = useAvatarStore((s) => s.renderBackground)

  const gl = useMemo(
    () => ({
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance" as const,
    }),
    []
  )

  return (
    <div
      className={className ?? "h-full w-full"}
      style={{
        background:
          background === "transparent" ? "transparent" : background,
      }}
    >
      <Canvas
        gl={gl}
        dpr={dpr}
        frameloop={paused ? "never" : "always"}
        camera={{ fov: 40, near: 0.01, far: 100, position: [0, 1.3, 1.6] }}
        shadows={false}
      >
        <ambientLight intensity={0.6} color="#ffffff" />
        <directionalLight
          intensity={2.0}
          color="#fffbf5"
          position={[0, 1, -1]}
        />
        <hemisphereLight
          intensity={0.4}
          color={"#ffffff"}
          groundColor={"#222222"}
        />
        {allowOrbit && mode === "main" && (
          <OrbitControls
            enablePan={false}
            enableZoom
            minDistance={0.5}
            maxDistance={5}
            makeDefault
          />
        )}
        <Suspense fallback={null}>
          <StageModel url={modelUrl} />
        </Suspense>
      </Canvas>
    </div>
  )
}

function StageModel({ url }: { url: string }) {
  const { vrm } = useVRMLoader(url)
  return (
    <>
      <AutoCamera vrm={vrm} fov={40} />
      <VRMAvatar vrm={vrm} />
    </>
  )
}
