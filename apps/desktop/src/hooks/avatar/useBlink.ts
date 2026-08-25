import { useEffect, useRef } from "react"
import type { VRM } from "@pixiv/three-vrm"
import { useFrame } from "@react-three/fiber"

// Generates natural-looking blinks layered on top of whatever the expression
// manager is doing. Random interval 1–6s, sinusoidal close/open curve ~200ms.
export function useBlink(vrm: VRM | null) {
  const nextBlinkAtRef = useRef(0)
  const blinkStartRef = useRef<number | null>(null)

  useEffect(() => {
    nextBlinkAtRef.current = performance.now() + 1000 + Math.random() * 4000
    blinkStartRef.current = null
  }, [vrm])

  useFrame(() => {
    if (!vrm) return
    const expr = vrm.expressionManager
    if (!expr) return

    const now = performance.now()

    if (blinkStartRef.current == null && now >= nextBlinkAtRef.current) {
      blinkStartRef.current = now
    }

    const start = blinkStartRef.current
    if (start == null) return

    const duration = 200
    const t = (now - start) / duration
    if (t >= 1) {
      expr.setValue("blink", 0)
      blinkStartRef.current = null
      nextBlinkAtRef.current = now + 1000 + Math.random() * 5000
      return
    }
    // sin(pi*t) gives 0 → 1 → 0 shape.
    const value = Math.sin(Math.PI * t)
    expr.setValue("blink", value)
  })
}
